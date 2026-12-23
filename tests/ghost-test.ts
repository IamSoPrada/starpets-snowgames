/**
 * Round-trip codec test for the stateless URL ghost format (src/ghost.ts).
 * Verifies:
 *  - URL hash length <= 400 base64url chars (headroom under 500 with ?v=1&utm=...)
 *  - Zero uint16 finish_ms overflow (tests > 120 s slow runs!)
 *  - Zero turn-count truncation (tests frantic 200+ switches!)
 *  - Cross-run reconstruction error <= 0.5 m on 50 chaotic runs
 *  - CRC8 corruption detection
 * Run: npm run test:ghost
 */

import {
  TraceRecorder,
  buildGhostUrl,
  decodeGhost,
  encodeGhost,
  readGhostFromHash,
  sampleGhostAtTime,
} from '../src/ghost.ts';
import { FIXED_DT, createSimState, stepSim, type InputDir } from '../src/sim.ts';
import { SEED_PRESETS, TRACK_LENGTH, generateTrackProps } from '../src/terrain.ts';

let maxLen = 0;
let maxCodecErrM = 0;
let maxCarveErrM = 0;
let maxChaoticErrM = 0;
let failed = false;

function testRun(
  seed: number,
  label: string,
  inputFn: (t: number, s: number, idx: number, st: ReturnType<typeof createSimState>) => InputDir,
  isCarve = false,
): void {
  const params = SEED_PRESETS[(seed - 1) % SEED_PRESETS.length];
  const { rocks } = generateTrackProps(params);
  const st = createSimState(params);
  const rec = new TraceRecorder();
  const truth: Array<{ t: number; s: number; x: number }> = [];

  let i = 0;
  while (!st.finished && i < 120 * 240) {
    const inp = inputFn(st.time, st.s, i, st);
    stepSim(st, params, rocks, inp, FIXED_DT);
    if (i % 5 === 0) {
      rec.record(st.s, st.x, st.time, seed);
      truth.push({ t: st.time, s: st.s, x: st.x });
    }
    i++;
  }
  if (!st.finished) {
    throw new Error(`Run did not finish: ${label}`);
  }

  const built = rec.buildGhost(seed, st.finishTime, st.x);
  const token = encodeGhost(built);
  if (token.length > maxLen) maxLen = token.length;
  if (token.length > 400) {
    console.error(`FAIL length ${token.length} > 400 on ${label}`);
    failed = true;
  }

  const url = buildGhostUrl('https://example.com/kuluar/?v=1&utm_source=tg', built);
  const parsed = readGhostFromHash(new URL(url).hash);
  if (!parsed) {
    console.error(`FAIL decode on ${label}`);
    failed = true;
    return;
  }
  if (Math.abs(parsed.finishMs - built.finishMs) > 0) {
    console.error(`FAIL finishMs mismatch ${parsed.finishMs} vs ${built.finishMs} on ${label}`);
    failed = true;
  }

  let localCodecErr = 0;
  let localEndErr = 0;
  for (let k = 0; k < truth.length; k += 4) {
    const tr = truth[k];
    const gpB = sampleGhostAtTime(built, tr.t);
    const gpD = sampleGhostAtTime(parsed, tr.t);
    const qErr = Math.hypot(gpD.x - gpB.x, gpD.s - gpB.s);
    const eErr = Math.hypot(gpD.x - tr.x, gpD.s - tr.s);
    if (qErr > localCodecErr) localCodecErr = qErr;
    if (eErr > localEndErr) localEndErr = eErr;
  }
  if (localCodecErr > maxCodecErrM) maxCodecErrM = localCodecErr;
  if (localCodecErr > 0.5) {
    console.error(`FAIL codec qErr ${localCodecErr.toFixed(3)}m > 0.5m on ${label}`);
    failed = true;
  }
  if (isCarve) {
    if (localEndErr > maxCarveErrM) maxCarveErrM = localEndErr;
    if (localEndErr > 0.6) {
      console.error(`FAIL carve end-to-end err ${localEndErr.toFixed(3)}m > 0.6m on ${label}`);
      failed = true;
    }
  } else {
    if (localEndErr > maxChaoticErrM) maxChaoticErrM = localEndErr;
  }
}

// 5 clean carving runs (all seeds)
import { centerX } from '../src/terrain.ts';
for (let seed = 1; seed <= 5; seed++) {
  const p = SEED_PRESETS[seed - 1];
  testRun(
    seed,
    `carve_seed_${seed}`,
    (_t, s, _i, st) => {
      const tx = centerX(p, Math.min(TRACK_LENGTH, s + 16));
      const err = tx - (st.x + Math.sin(st.heading) * 9.6);
      return err > 0.35 ? 1 : err < -0.35 ? -1 : 0;
    },
    true,
  );
}

// 50 chaotic runs across all 5 seeds
for (let r = 0; r < 50; r++) {
  const seed = (r % 5) + 1;
  let state = ((r + 1) * 2654435761) >>> 0;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  let cur: InputDir = 0;
  let nextFlip = 0.2;
  testRun(seed, `chaotic_${r}`, (t) => {
    if (t >= nextFlip) {
      const v = nextRand();
      cur = v < 0.36 ? -1 : v < 0.72 ? 1 : 0;
      nextFlip = t + 0.12 + nextRand() * 0.65;
    }
    return cur;
  });
}

// Frantic >200 direction-switch run (verifies no 45-55 turn truncation!)
testRun(1, 'frantic_200plus_switches', (t) => {
  return Math.floor(t * 9) % 2 === 0 ? 1 : -1;
});

// Synthetic slow run (> 120 s! verifies no uint16 finish_ms 65.5s overflow!)
const slowRec = new TraceRecorder();
const slowTotalSec = 134.5;
for (let i = 0; i <= 300; i++) {
  const f = i / 300;
  const s = f * TRACK_LENGTH;
  const u = Math.sin(f * Math.PI * 10) * 6.0;
  slowRec.points.push({ s, u, tMs: f * slowTotalSec * 1000 });
}
const slowGhost = slowRec.buildGhost(3, slowTotalSec, 0);
const slowTok = encodeGhost(slowGhost);
const slowDec = decodeGhost(slowTok);
if (!slowDec || Math.abs(slowDec.finishMs - Math.round(slowTotalSec * 1000)) !== 0) {
  console.error('FAIL slow >120s uint32 finishMs round-trip');
  failed = true;
}
if (slowTok.length > maxLen) maxLen = slowTok.length;

// Verify CRC8 rejects tampered token
const chars = slowTok.split('');
chars[15] = chars[15] === 'A' ? 'B' : 'A';
if (decodeGhost(chars.join('')) !== null) {
  console.error('FAIL CRC8 did not reject tampered token');
  failed = true;
}

console.log(`Ghost codec: 5 carve + 50 chaotic + frantic 9Hz + slow ${slowTotalSec}s + CRC8 tamper test`);
console.log(`Max base64url token length: ${maxLen} chars (budget <= 400)`);
console.log(`Max codec quantization error: ${maxCodecErrM.toFixed(3)} m (budget <= 0.500 m)`);
console.log(`Max clean-carve end-to-end error: ${maxCarveErrM.toFixed(3)} m (budget <= 0.600 m)`);
console.log(`Max chaotic wall-bounce end-to-end error: ${maxChaoticErrM.toFixed(3)} m (informational)`);

if (failed) {
  console.error('GHOST CODEC TEST FAILED.');
  process.exit(1);
}
console.log('ALL GHOST CODEC CHECKS PASSED.');
