/**
 * Real-time 3D sliding snow deformation field (isotropic 256x256 DataTexture over 64x64 m -> 0.25 m/texel).
 * - R channel (0..255, neutral 128): snow height delta (<128 carved groove down, >128 pushed berm lips up!).
 * - G channel (0..255): compressed groove shadow/wetness tint.
 * - B channel (0..255): luminous cyan frost trace left by the Ghost rival.
 * Zero anisotropy, zero GPU readback, <0.05 ms/frame CPU cost, recentered cleanly in 4 m quanta.
 */

import { DataTexture, LinearFilter, ClampToEdgeWrapping, RGBAFormat, UnsignedByteType, Vector2 } from 'three';

export const DEFORM_RES = 256;
export const DEFORM_WORLD_SIZE = 64.0; // 64x64 m isotropic window centered on rider
export const DEFORM_TEXEL_M = DEFORM_WORLD_SIZE / DEFORM_RES; // 0.25 m/texel
const SHIFT_STEP_M = 4.0; // recenter window every 4 m (16 texels)

export class SnowDeformField {
  readonly texture: DataTexture;
  readonly origin = new Vector2(0, 0); // world (x, z) center of sliding window
  private data: Uint8Array;
  private scratch: Uint8Array;
  private dirty = false;

  constructor() {
    this.data = new Uint8Array(DEFORM_RES * DEFORM_RES * 4);
    this.scratch = new Uint8Array(DEFORM_RES * DEFORM_RES * 4);
    this.clear(0, 0);

    this.texture = new DataTexture(this.data, DEFORM_RES, DEFORM_RES, RGBAFormat, UnsignedByteType);
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  clear(centerX: number, centerZ: number): void {
    this.origin.set(
      Math.round(centerX / SHIFT_STEP_M) * SHIFT_STEP_M,
      Math.round(centerZ / SHIFT_STEP_M) * SHIFT_STEP_M,
    );
    const d = this.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 128; // neutral height
      d[i + 1] = 0; // no compression darkening
      d[i + 2] = 0; // no ghost frost
      d[i + 3] = 255;
    }
    this.dirty = true;
  }

  /**
   * Shifts the 64x64 m sliding window whenever rider moves > SHIFT_STEP_M from origin.
   */
  recenter(worldX: number, worldZ: number): void {
    const dx = worldX - this.origin.x;
    const dz = worldZ - this.origin.y;
    const shiftX = Math.trunc(dx / SHIFT_STEP_M);
    const shiftZ = Math.trunc(dz / SHIFT_STEP_M);
    if (shiftX === 0 && shiftZ === 0) return;

    const pxShiftX = shiftX * Math.round(SHIFT_STEP_M / DEFORM_TEXEL_M);
    const pxShiftZ = shiftZ * Math.round(SHIFT_STEP_M / DEFORM_TEXEL_M);
    this.origin.x += shiftX * SHIFT_STEP_M;
    this.origin.y += shiftZ * SHIFT_STEP_M;

    if (Math.abs(pxShiftX) >= DEFORM_RES || Math.abs(pxShiftZ) >= DEFORM_RES) {
      this.clear(this.origin.x, this.origin.y);
      return;
    }

    const src = this.data;
    const dst = this.scratch;
    // Reset destination to neutral
    for (let i = 0; i < dst.length; i += 4) {
      dst[i] = 128;
      dst[i + 1] = 0;
      dst[i + 2] = 0;
      dst[i + 3] = 255;
    }

    // Copy overlapping region
    const yStart = Math.max(0, -pxShiftZ);
    const yEnd = Math.min(DEFORM_RES, DEFORM_RES - pxShiftZ);
    const xStart = Math.max(0, -pxShiftX);
    const xEnd = Math.min(DEFORM_RES, DEFORM_RES - pxShiftX);
    const rowBytes = (xEnd - xStart) * 4;

    if (rowBytes > 0) {
      for (let y = yStart; y < yEnd; y++) {
        const srcY = y + pxShiftZ;
        const srcOff = (srcY * DEFORM_RES + (xStart + pxShiftX)) * 4;
        const dstOff = (y * DEFORM_RES + xStart) * 4;
        dst.set(src.subarray(srcOff, srcOff + rowBytes), dstOff);
      }
    }

    this.data.set(dst);
    this.dirty = true;
  }

  /**
   * Stamps a realistic carved snow trench (depressed center + raised snow lips on outer edge).
   */
  stampBoard(
    worldX: number,
    worldZ: number,
    heading: number,
    bank: number,
    slipFactor: number,
    powderRatio: number,
    isGhost = false,
  ): void {
    const u = (worldX - this.origin.x) / DEFORM_WORLD_SIZE + 0.5;
    const v = (worldZ - this.origin.y) / DEFORM_WORLD_SIZE + 0.5;
    if (u < 0.03 || u > 0.97 || v < 0.03 || v > 0.97) return;

    const cx = u * DEFORM_RES;
    const cz = v * DEFORM_RES;

    // Razor-thin trench when pure carving, wider deep trench in powder / power-slide
    const radiusM = 0.42 + slipFactor * 0.42 + powderRatio * 0.55;
    const lipRadiusM = radiusM + 0.58;
    const radPx = Math.ceil(lipRadiusM / DEFORM_TEXEL_M);

    // Push snow outward toward the outside of the turn!
    const bankDir = bank >= 0 ? -1 : 1;
    const rightX = Math.cos(heading);
    const rightZ = Math.sin(heading);

    // Depth strength (0..118 below 128)
    const carveDepth = isGhost ? 26 : Math.round(52 + Math.abs(bank) * 32 + powderRatio * 36);
    const lipHeight = isGhost ? 10 : Math.round(28 + Math.abs(bank) * 38 + slipFactor * 26 + powderRatio * 20);

    const x0 = Math.max(0, Math.floor(cx - radPx));
    const x1 = Math.min(DEFORM_RES - 1, Math.ceil(cx + radPx));
    const z0 = Math.max(0, Math.floor(cz - radPx));
    const z1 = Math.min(DEFORM_RES - 1, Math.ceil(cz + radPx));

    for (let iz = z0; iz <= z1; iz++) {
      const dzM = (iz + 0.5 - cz) * DEFORM_TEXEL_M;
      for (let ix = x0; ix <= x1; ix++) {
        const dxM = (ix + 0.5 - cx) * DEFORM_TEXEL_M;
        const dist = Math.hypot(dxM, dzM);
        if (dist > lipRadiusM) continue;

        const idx = (iz * DEFORM_RES + ix) * 4;
        if (dist < radiusM) {
          const t = 1 - dist / radiusM;
          const smooth = t * t * (3 - 2 * t);
          const targetH = Math.max(8, 128 - Math.round(carveDepth * smooth));
          if (targetH < this.data[idx]) {
            this.data[idx] = targetH;
          }
          if (isGhost) {
            const gVal = Math.round(235 * smooth);
            if (gVal > this.data[idx + 2]) this.data[idx + 2] = gVal;
          } else {
            const comp = Math.round((165 + powderRatio * 75) * smooth);
            if (comp > this.data[idx + 1]) this.data[idx + 1] = comp;
          }
        } else {
          // Raised snow berm lip displaced mostly to the outside edge of the carved turn!
          const tLip = 1 - Math.abs(dist - (radiusM + 0.24)) / 0.34;
          if (tLip > 0) {
            const latDot = (dxM * rightX + dzM * rightZ) / Math.max(0.01, dist);
            const sideBias = 0.45 + 0.55 * Math.max(0, latDot * bankDir);
            const bump = Math.round(lipHeight * tLip * tLip * sideBias);
            const candidate = Math.min(248, 128 + bump);
            // Don't overwrite an already-carved deep trench (<118) with a berm
            if (this.data[idx] >= 118 && candidate > this.data[idx]) {
              this.data[idx] = candidate;
            }
          }
        }
      }
    }
    this.dirty = true;
  }

  flush(): void {
    if (this.dirty) {
      this.texture.needsUpdate = true;
      this.dirty = false;
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}
