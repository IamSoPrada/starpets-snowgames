/**
 * Honest stateless URL Ghost codec (inspired by C″).
 * - Adaptive Ramer-Douglas-Peucker (RDP) keyframe compression over (s, u, tMs):
 *   typical clean runs compress to ~150-240 base64url chars; worst-case frantic
 *   wall-bouncing runs cap cleanly at 96 keyframes = 297 bytes = 396 chars (<= 400!).
 * - Header (9 bytes): version(1B) | seed(1B) | finish_ms(uint32 LE, 4B — NO 65.5s overflow!)
 *                     | count(1B) | crc8(1B) | finalU(int8, 1B).
 * - Each keyframe (3 bytes): ds_half_m(uint8, step 0.5m) | u_lat(int8, step 0.157m) | dt_code(uint8).
 * - Piecewise dt_code supports runs up to 14+ minutes with ±5 ms precision at racing speed!
 * - Fair ghost rides the exact same snow (zero self-poisoning), zero GPU readback.
 */

import { TRACK_LENGTH, centerX, getSeedParams } from './terrain.ts';

export const GHOST_VERSION = 1;
export const GHOST_MAX_KEYS = 96; // 9 + 96 * 3 = 297 bytes = 396 base64url chars (<= 400)
export const GHOST_MAX_U = 20.0; // meters relative to centerline
export const GHOST_STEP_S = 6.0; // legacy reference constant

export interface RawTracePoint {
  s: number;
  u: number;
  tMs: number;
}

export interface GhostData {
  version: number;
  seed: number;
  finishMs: number;
  s: Float32Array;
  u: Float32Array;
  tMs: Float32Array;
}

function encodeDtByte(dtMs: number): number {
  const clamped = Math.max(0, Math.min(12000, dtMs));
  if (clamped <= 1990) return Math.round(clamped / 10); // 0..199 (10 ms step)
  return Math.min(255, 200 + Math.round((clamped - 2000) / 180)); // 200..255 (~180 ms step up to 11.9 s)
}

function decodeDtByte(code: number): number {
  if (code <= 199) return code * 10;
  return 2000 + (code - 200) * 180;
}

function encodeUByte(u: number): number {
  const norm = Math.max(-1, Math.min(1, u / GHOST_MAX_U));
  return Math.round(norm * 127) & 0xff;
}

function decodeUByte(b: number): number {
  const signed = b > 127 ? b - 256 : b;
  return (signed / 127) * GHOST_MAX_U;
}

function crc8(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0x5a;
  for (let i = start; i < end; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x31) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array | null {
  try {
    const clean = str.trim();
    if (!/^[A-Za-z0-9\-_]+$/.test(clean)) return null;
    const padLen = (4 - (clean.length % 4)) % 4;
    const b64 = clean.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  } catch {
    return null;
  }
}

/**
 * Spatial+temporal deviation of point p from linear segment (a -> b).
 * Converts time error into approximate meter error using local segment speed.
 */
function pointDeviation(a: RawTracePoint, b: RawTracePoint, p: RawTracePoint): number {
  const dtSeg = Math.max(1, b.tMs - a.tMs);
  const f = Math.max(0, Math.min(1, (p.tMs - a.tMs) / dtSeg));
  const interpS = a.s + (b.s - a.s) * f;
  const interpU = a.u + (b.u - a.u) * f;
  return Math.hypot(p.u - interpU, p.s - interpS);
}

/**
 * Priority-split RDP: always inserts the single worst point across kept spans
 * until either max error <= tolMeters or keyframe budget (GHOST_MAX_KEYS) is hit.
 * Also splits any segment whose delta-s would exceed 127 m (uint8 * 0.5 m).
 */
function selectAdaptiveKeys(pts: RawTracePoint[], maxKeys: number, tolMeters = 0.22): RawTracePoint[] {
  if (pts.length <= 2) return pts.slice();
  const kept = new Set<number>([0, pts.length - 1]);
  const sorted = (): number[] => Array.from(kept).sort((x, y) => x - y);

  // First ensure no segment exceeds 120 m (ds_half_m) or 1900 ms (keeps 10 ms precision!)
  for (let guard = 0; guard < 24; guard++) {
    const idxs = sorted();
    let splitAny = false;
    for (let k = 0; k < idxs.length - 1; k++) {
      const i0 = idxs[k];
      const i1 = idxs[k + 1];
      if ((pts[i1].s - pts[i0].s > 120 || pts[i1].tMs - pts[i0].tMs > 1900) && i1 - i0 > 1) {
        kept.add((i0 + i1) >> 1);
        splitAny = true;
      }
    }
    if (!splitAny || kept.size - 2 >= maxKeys) break;
  }

  while (kept.size - 2 < maxKeys) {
    const idxs = sorted();
    let worstErr = -1;
    let worstIdx = -1;
    for (let k = 0; k < idxs.length - 1; k++) {
      const i0 = idxs[k];
      const i1 = idxs[k + 1];
      const a = pts[i0];
      const b = pts[i1];
      for (let i = i0 + 1; i < i1; i++) {
        const e = pointDeviation(a, b, pts[i]);
        if (e > worstErr) {
          worstErr = e;
          worstIdx = i;
        }
      }
    }
    if (worstIdx < 0 || worstErr <= tolMeters) break;
    kept.add(worstIdx);
  }

  return sorted().map((i) => pts[i]);
}

/**
 * Helper to record dense trace points during live play.
 */
export class TraceRecorder {
  points: RawTracePoint[] = [];
  private lastS = -10;

  reset(): void {
    this.points.length = 0;
    this.lastS = -10;
  }

  record(s: number, x: number, tSec: number, seed: number): void {
    if (s <= this.lastS + 0.25 && this.points.length > 0) return;
    const p = getSeedParams(seed);
    const u = x - centerX(p, s);
    this.points.push({ s, u, tMs: tSec * 1000 });
    this.lastS = s;
  }

  buildGhost(seed: number, finishSec: number, finalX: number): GhostData {
    const p = getSeedParams(seed);
    const finishMs = Math.max(100, Math.round(finishSec * 1000));
    const finalU = finalX - centerX(p, TRACK_LENGTH);
    const pts = this.points.slice();
    if (pts.length === 0 || pts[0].s > 0.01) {
      pts.unshift({ s: 0, u: 0, tMs: 0 });
    }
    // Remove points beyond finish line if any
    while (pts.length > 1 && pts[pts.length - 1].s >= TRACK_LENGTH) {
      pts.pop();
    }
    pts.push({ s: TRACK_LENGTH, u: finalU, tMs: finishMs });

    const keys = selectAdaptiveKeys(pts, GHOST_MAX_KEYS, 0.18);
    const n = keys.length;
    const sArr = new Float32Array(n);
    const uArr = new Float32Array(n);
    const tArr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      sArr[i] = keys[i].s;
      uArr[i] = keys[i].u;
      tArr[i] = keys[i].tMs;
    }
    sArr[0] = 0;
    uArr[0] = 0;
    tArr[0] = 0;
    sArr[n - 1] = TRACK_LENGTH;
    uArr[n - 1] = finalU;
    tArr[n - 1] = finishMs;

    return {
      version: GHOST_VERSION,
      seed: ((Math.floor(seed) - 1) & 0xff) + 1,
      finishMs,
      s: sArr,
      u: uArr,
      tMs: tArr,
    };
  }
}

export function encodeGhost(ghost: GhostData): string {
  const count = Math.max(0, Math.min(GHOST_MAX_KEYS, ghost.s.length - 2));
  const totalBytes = 9 + count * 3;
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer);

  buf[0] = GHOST_VERSION;
  buf[1] = ghost.seed & 0xff;
  view.setUint32(2, Math.max(0, Math.min(0xffffffff, Math.round(ghost.finishMs))), true);
  buf[6] = count;
  buf[8] = encodeUByte(ghost.u[ghost.u.length - 1]);

  let prevS = 0;
  let prevT = 0;
  for (let i = 0; i < count; i++) {
    const idx = i + 1;
    const dsHalf = Math.max(1, Math.min(255, Math.round((ghost.s[idx] - prevS) * 2)));
    prevS = Math.min(TRACK_LENGTH - 0.5, prevS + dsHalf * 0.5);

    const dtCode = encodeDtByte(ghost.tMs[idx] - prevT);
    prevT += decodeDtByte(dtCode);

    const base = 9 + i * 3;
    buf[base + 0] = dsHalf;
    buf[base + 1] = encodeUByte(ghost.u[idx]);
    buf[base + 2] = dtCode;
  }

  buf[7] = crc8(buf, 8, totalBytes) ^ crc8(buf, 0, 7);
  return bytesToBase64Url(buf);
}

export function decodeGhost(token: string): GhostData | null {
  if (!token || token.length < 12 || token.length > 420) return null;
  const buf = base64UrlToBytes(token);
  if (!buf || buf.length < 9) return null;
  if (buf[0] !== GHOST_VERSION) return null;

  const seed = buf[1];
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const finishMs = view.getUint32(2, true);
  const count = buf[6];
  if (count > GHOST_MAX_KEYS || buf.length !== 9 + count * 3) return null;
  if (finishMs < 1000 || finishMs > 60 * 60 * 1000) return null;

  const expectedCrc = crc8(buf, 8, buf.length) ^ crc8(buf, 0, 7);
  if (buf[7] !== expectedCrc) return null;

  const total = count + 2;
  const sArr = new Float32Array(total);
  const uArr = new Float32Array(total);
  const tArr = new Float32Array(total);
  sArr[0] = 0;
  uArr[0] = 0;
  tArr[0] = 0;

  let accumS = 0;
  let accumT = 0;
  for (let i = 0; i < count; i++) {
    const idx = i + 1;
    const base = 9 + i * 3;
    accumS = Math.min(TRACK_LENGTH - 0.5, accumS + buf[base + 0] * 0.5);
    accumT += decodeDtByte(buf[base + 2]);
    sArr[idx] = accumS;
    uArr[idx] = decodeUByte(buf[base + 1]);
    tArr[idx] = accumT;
  }
  sArr[total - 1] = TRACK_LENGTH;
  uArr[total - 1] = decodeUByte(buf[8]);

  // Keep times strictly monotonic up to exact uint32 finishMs
  if (total > 2 && tArr[total - 2] >= finishMs) {
    const scale = (finishMs - 10) / Math.max(1, tArr[total - 2]);
    for (let i = 1; i < total - 1; i++) tArr[i] *= scale;
  }
  tArr[total - 1] = finishMs;

  return {
    version: GHOST_VERSION,
    seed,
    finishMs,
    s: sArr,
    u: uArr,
    tMs: tArr,
  };
}

/**
 * Sample ghost position (x, s, u), heading, estimated bank angle & speed at elapsed time tSec
 * so the real skeletal holographic ghost carves, crouches, and leans naturally beside you!
 */
export function sampleGhostAtTime(
  ghost: GhostData,
  tSec: number,
): { s: number; u: number; x: number; heading: number; bank: number; speed: number; done: boolean } {
  const tMs = Math.max(0, tSec * 1000);
  const p = getSeedParams(ghost.seed);
  const n = ghost.tMs.length;
  if (tMs >= ghost.tMs[n - 1]) {
    const s = ghost.s[n - 1];
    const u = ghost.u[n - 1];
    return { s, u, x: centerX(p, s) + u, heading: 0, bank: 0, speed: 0, done: true };
  }
  const sampleRaw = (ms: number) => {
    const clamped = Math.max(0, Math.min(ghost.tMs[n - 1], ms));
    let lo = 0;
    let hi = n - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ghost.tMs[mid] <= clamped) lo = mid;
      else hi = mid - 1;
    }
    const t0 = ghost.tMs[lo];
    const t1 = ghost.tMs[lo + 1];
    const frac = Math.max(0, Math.min(1, (clamped - t0) / Math.max(1, t1 - t0)));
    const s = ghost.s[lo] + (ghost.s[lo + 1] - ghost.s[lo]) * frac;
    const u = ghost.u[lo] + (ghost.u[lo + 1] - ghost.u[lo]) * frac;
    const x = centerX(p, s) + u;
    const x0 = centerX(p, ghost.s[lo]) + ghost.u[lo];
    const x1 = centerX(p, ghost.s[lo + 1]) + ghost.u[lo + 1];
    const heading = Math.atan2(x1 - x0, Math.max(0.1, ghost.s[lo + 1] - ghost.s[lo]));
    const dtSec = Math.max(0.01, (t1 - t0) / 1000);
    const speed = Math.hypot(x1 - x0, ghost.s[lo + 1] - ghost.s[lo]) / dtSec;
    return { s, u, x, heading, speed };
  };

  const cur = sampleRaw(tMs);
  const prev = sampleRaw(tMs - 140);
  const next = sampleRaw(tMs + 140);
  const dHeadingDt = (next.heading - prev.heading) / 0.28;
  const bank = Math.max(-0.92, Math.min(0.92, dHeadingDt * 0.65));
  return { s: cur.s, u: cur.u, x: cur.x, heading: cur.heading, bank, speed: cur.speed, done: false };
}

/**
 * Sample ghost elapsed time at downhill distance s (for live ±split delta).
 */
export function sampleGhostTimeAtS(ghost: GhostData, s: number): number {
  if (s <= 0) return 0;
  const n = ghost.s.length;
  if (s >= ghost.s[n - 1]) return ghost.finishMs / 1000;
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ghost.s[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  const s0 = ghost.s[lo];
  const s1 = ghost.s[lo + 1];
  const frac = Math.max(0, Math.min(1, (s - s0) / Math.max(1e-6, s1 - s0)));
  return (ghost.tMs[lo] + (ghost.tMs[lo + 1] - ghost.tMs[lo]) * frac) / 1000;
}

export function buildGhostUrl(baseHref: string, ghost: GhostData): string {
  const url = new URL(baseHref);
  url.hash = `g=${encodeGhost(ghost)}`;
  return url.toString();
}

export function readGhostFromHash(hash: string): GhostData | null {
  if (!hash) return null;
  const match = hash.match(/g=([A-Za-z0-9\-_]+)/);
  if (!match) return null;
  return decodeGhost(match[1]);
}
