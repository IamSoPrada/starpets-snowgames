/**
 * Realistic sculpted directional freeride snowboard + ergonomic stance-aware bindings
 * (plus lightweight fallback articulated rig while GLB character loads).
 *
 * Key visual craftsmanship:
 * - True parametric 162 cm directional snowboard: 1.1 cm core tapering to 4.5 mm tips,
 *   real hourglass parabolic sidecut (31.2 cm nose / 26.0 cm waist / 29.6 cm tail),
 *   upturned nose/tail rocker + responsive center camber, and exact [0..1] UVs.
 * - Multi-material finish: glossy clearcoated 512x1024 freeride graphic topsheet,
 *   dark sintered P-Tex base with contrast tip graphic (visible during flips/grabs!),
 *   and brushed stainless steel wrap-around perimeter edge.
 * - Stance-aware low-profile bindings (Regular / Goofy) aligned cleanly to Vanguard & Michelle boots.
 */

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  BoxGeometry,
} from 'three';
import type { RiderSkin } from './skins.ts';

function createBoardTopsheetTexture(topHex: string, stripeHex: string, accentHex: string): CanvasTexture {
  const w = 512;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Rich satin base gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.55, topHex);
  grad.addColorStop(1, '#10151e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal carbon-fiber / woodcore grain
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  for (let y = -w; y < h + w; y += 10) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + w * 0.65);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.06;
  ctx.strokeStyle = '#000000';
  for (let x = 12; x < w; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();

  // Topographic alpine contour rings across mid-board
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2.2;
  for (let r = 0; r < 11; r++) {
    ctx.beginPath();
    for (let a = 0; a <= 48; a++) {
      const ang = (a / 48) * Math.PI * 2;
      const rad = 45 + r * 28 + Math.sin(ang * 3 + r * 0.6) * 18 + Math.cos(ang * 2) * 12;
      const px = w * 0.56 + Math.cos(ang) * rad * 0.82;
      const py = h * 0.42 + Math.sin(ang) * rad * 1.45;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();

  // Sharp modern freeride diagonal slash across nose
  ctx.fillStyle = stripeHex;
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(w, 34);
  ctx.lineTo(w, 168);
  ctx.lineTo(0, 265);
  ctx.closePath();
  ctx.fill();

  // Thin crisp accent pinstripe parallel to slash
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(0, 282);
  ctx.lineTo(w, 185);
  ctx.lineTo(w, 206);
  ctx.lineTo(0, 304);
  ctx.closePath();
  ctx.fill();

  // Center carbon stringer bar
  ctx.fillStyle = 'rgba(12, 16, 24, 0.34)';
  ctx.fillRect(w * 0.44, 0, w * 0.12, h);
  ctx.fillStyle = stripeHex;
  ctx.fillRect(w * 0.492, 230, w * 0.016, 560);

  // Tail directional chevron & spec markings
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(0, h - 190);
  ctx.lineTo(w * 0.5, h - 255);
  ctx.lineTo(w, h - 190);
  ctx.lineTo(w, h - 142);
  ctx.lineTo(w * 0.5, h - 208);
  ctx.lineTo(0, h - 142);
  ctx.closePath();
  ctx.fill();

  // Subtle stainless insert-pack screw dots near binding mounts
  ctx.fillStyle = 'rgba(220,230,242,0.55)';
  for (const by of [h * 0.36, h * 0.65]) {
    for (const dx of [-24, 24]) {
      for (const dy of [-32, 0, 32]) {
        ctx.beginPath();
        ctx.arc(w * 0.5 + dx, by + dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp subtle edge frame border
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBoardBaseTexture(baseHex: string, accentHex: string): CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Bold high-contrast sintered base slash (pops during flips & grabs!)
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(w, 60);
  ctx.lineTo(w, 160);
  ctx.lineTo(0, 220);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(w * 0.45, 220, w * 0.1, 220);

  // Subtle stone-grind vertical structure
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < w; x += 4) {
    ctx.fillRect(x, 0, 1, h);
  }

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Evaluates authentic 162 cm directional freeride snowboard outline & camber/rocker profile.
 * t = 0 -> nose (-0.84 m), t = 1 -> tail (+0.78 m).
 */
function sampleBoardCrossSection(t: number): { z: number; halfW: number; baseY: number; thick: number } {
  const zMin = -0.84;
  const zMax = 0.78;
  const z = zMin + t * (zMax - zMin);

  // Parabolic hourglass sidecut (nose 15.6 cm, waist 13.0 cm, tail 14.8 cm half-width)
  const noseBlend = 0.16;
  const tailBlend = 0.86;
  let halfW: number;
  if (t < noseBlend) {
    const u = (noseBlend - t) / noseBlend;
    halfW = 0.156 * Math.pow(Math.max(0, 1 - Math.pow(u, 2.35)), 0.48);
  } else if (t > tailBlend) {
    const u = (t - tailBlend) / (1 - tailBlend);
    halfW = 0.148 * Math.pow(Math.max(0, 1 - Math.pow(u, 2.35)), 0.48);
  } else {
    const mid = (t - 0.52) / 0.36;
    const taper = (0.5 - t) * 0.009; // subtle directional wider nose
    halfW = 0.130 + 0.023 * mid * mid + taper;
  }

  // Smooth freeride nose/tail rocker + responsive center camber
  let lift = 0;
  if (z < -0.46) {
    const u = (-z - 0.46) / 0.38;
    lift = 0.105 * u * u;
  } else if (z > 0.44) {
    const u = (z - 0.44) / 0.34;
    lift = 0.068 * u * u;
  } else {
    lift = 0.008 * Math.cos((z / 0.46) * Math.PI * 0.5);
  }

  // Realistic thin snowboard thickness: 11.5 mm core tapering smoothly to 4.8 mm at tips!
  const tipProx = Math.min(1, Math.min(t / 0.2, (1 - t) / 0.2));
  const thick = 0.0048 + 0.0067 * (tipProx * tipProx * (3 - 2 * tipProx));

  return { z, halfW: Math.max(0.006, halfW), baseY: 0.008 + lift, thick };
}

/**
 * Builds a single closed, multi-group parametric 3D snowboard geometry:
 * Group 0: Glossy Topsheet (exact 0..1 UVs)
 * Group 1: Sintered P-Tex Base (exact 0..1 UVs)
 * Group 2: Angled Sidewalls + Brushed Stainless Steel Edge
 */
export function createSculptedSnowboardGeometry(): BufferGeometry {
  const segsZ = 44;
  const segsX = 10;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const topIdx: number[] = [];
  const botIdx: number[] = [];
  const sideIdx: number[] = [];

  const sections = [];
  for (let iz = 0; iz <= segsZ; iz++) {
    sections.push(sampleBoardCrossSection(iz / segsZ));
  }

  // 1) Top surface grid (crowned gently near edges for crisp specular wrap)
  const topOffset = 0;
  for (let iz = 0; iz <= segsZ; iz++) {
    const v = iz / segsZ;
    const sec = sections[iz];
    const secPrev = sections[Math.max(0, iz - 1)];
    const secNext = sections[Math.min(segsZ, iz + 1)];
    const slopeZ = (secNext.baseY - secPrev.baseY) / Math.max(1e-4, secNext.z - secPrev.z);

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const sx = u * 2 - 1; // -1..+1
      const x = sx * sec.halfW;
      // Subtle 3D deck cap bevel at outer 15% edges
      const edgeBevel = 1.0 - 0.28 * Math.pow(Math.abs(sx), 4);
      const y = sec.baseY + sec.thick * edgeBevel;
      positions.push(x, y, sec.z);

      const nx = sx * 0.12 * Math.pow(Math.abs(sx), 2);
      const ny = 1.0;
      const nz = -slopeZ;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      normals.push(nx * inv, ny * inv, nz * inv);
      uvs.push(u, v);
    }
  }
  const rowStride = segsX + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = topOffset + iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      // Upward-facing winding (+Y)
      topIdx.push(a, c, b, b, c, d);
    }
  }

  // 2) Bottom sintered base grid
  const botOffset = positions.length / 3;
  for (let iz = 0; iz <= segsZ; iz++) {
    const v = iz / segsZ;
    const sec = sections[iz];
    const secPrev = sections[Math.max(0, iz - 1)];
    const secNext = sections[Math.min(segsZ, iz + 1)];
    const slopeZ = (secNext.baseY - secPrev.baseY) / Math.max(1e-4, secNext.z - secPrev.z);

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const sx = u * 2 - 1;
      const x = sx * sec.halfW;
      const y = sec.baseY;
      positions.push(x, y, sec.z);

      const ny = -1.0;
      const nz = slopeZ;
      const inv = 1 / Math.sqrt(ny * ny + nz * nz);
      normals.push(0, ny * inv, nz * inv);
      uvs.push(u, v);
    }
  }
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = botOffset + iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      // Downward-facing winding (-Y)
      botIdx.push(a, b, c, b, d, c);
    }
  }

  // 3) Sidewall + wrap-around steel edge perimeter (left & right rails)
  for (const side of [-1, 1]) {
    const railStart = positions.length / 3;
    for (let iz = 0; iz <= segsZ; iz++) {
      const v = iz / segsZ;
      const sec = sections[iz];
      const xTop = side * sec.halfW * 0.992;
      const xBot = side * (sec.halfW + 0.0025); // crisp steel edge slight flare
      const yTop = sec.baseY + sec.thick * 0.74;
      const yBot = sec.baseY;

      positions.push(xTop, yTop, sec.z);
      normals.push(side, 0.15, 0);
      uvs.push(0, v);

      positions.push(xBot, yBot, sec.z);
      normals.push(side, -0.15, 0);
      uvs.push(1, v);
    }
    for (let iz = 0; iz < segsZ; iz++) {
      const a = railStart + iz * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (side === 1) {
        sideIdx.push(a, c, b, b, c, d);
      } else {
        sideIdx.push(a, b, c, b, d, c);
      }
    }
  }

  const allIdx = [...topIdx, ...botIdx, ...sideIdx];
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(allIdx);
  geo.addGroup(0, topIdx.length, 0);
  geo.addGroup(topIdx.length, botIdx.length, 1);
  geo.addGroup(topIdx.length + botIdx.length, sideIdx.length, 2);
  geo.computeBoundingSphere();
  return geo;
}

export type VehicleType = 'snowboard' | 'skis' | 'bobsled';

/**
 * Parametric 176 cm directional twin-tip freeride ski geometry (exact 0..1 UVs, multi-material).
 */
function createSculptedSkiGeometry(): BufferGeometry {
  const segsZ = 40;
  const segsX = 6;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const topIdx: number[] = [];
  const botIdx: number[] = [];
  const sideIdx: number[] = [];

  const sections = [];
  for (let iz = 0; iz <= segsZ; iz++) {
    const t = iz / segsZ;
    const zMin = -0.92;
    const zMax = 0.84;
    const z = zMin + t * (zMax - zMin);

    let halfW: number;
    if (t < 0.14) {
      const u = (0.14 - t) / 0.14;
      halfW = 0.064 * Math.pow(Math.max(0, 1 - Math.pow(u, 2.2)), 0.5);
    } else if (t > 0.88) {
      const u = (t - 0.88) / 0.12;
      halfW = 0.058 * Math.pow(Math.max(0, 1 - Math.pow(u, 2.2)), 0.5);
    } else {
      const mid = (t - 0.52) / 0.36;
      halfW = 0.048 + 0.014 * mid * mid + (0.5 - t) * 0.004;
    }

    let lift = 0;
    if (z < -0.58) {
      const u = (-z - 0.58) / 0.34;
      lift = 0.125 * u * u;
    } else if (z > 0.55) {
      const u = (z - 0.55) / 0.29;
      lift = 0.062 * u * u;
    } else {
      lift = 0.009 * Math.cos((z / 0.58) * Math.PI * 0.5);
    }

    const tipProx = Math.min(1, Math.min(t / 0.2, (1 - t) / 0.2));
    const thick = 0.005 + 0.009 * (tipProx * tipProx * (3 - 2 * tipProx));
    sections.push({ z, halfW: Math.max(0.005, halfW), baseY: 0.007 + lift, thick });
  }

  const rowStride = segsX + 1;
  // Top deck
  for (let iz = 0; iz <= segsZ; iz++) {
    const v = iz / segsZ;
    const sec = sections[iz];
    const secP = sections[Math.max(0, iz - 1)];
    const secN = sections[Math.min(segsZ, iz + 1)];
    const slopeZ = (secN.baseY - secP.baseY) / Math.max(1e-4, secN.z - secP.z);
    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const sx = u * 2 - 1;
      positions.push(sx * sec.halfW, sec.baseY + sec.thick * (1 - 0.24 * Math.pow(Math.abs(sx), 4)), sec.z);
      const inv = 1 / Math.sqrt(1 + slopeZ * slopeZ);
      normals.push(0, inv, -slopeZ * inv);
      uvs.push(u, v);
    }
  }
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iz * rowStride + ix;
      topIdx.push(a, a + rowStride, a + 1, a + 1, a + rowStride, a + rowStride + 1);
    }
  }

  // Bottom base
  const botOff = positions.length / 3;
  for (let iz = 0; iz <= segsZ; iz++) {
    const v = iz / segsZ;
    const sec = sections[iz];
    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const sx = u * 2 - 1;
      positions.push(sx * sec.halfW, sec.baseY, sec.z);
      normals.push(0, -1, 0);
      uvs.push(u, v);
    }
  }
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = botOff + iz * rowStride + ix;
      botIdx.push(a, a + 1, a + rowStride, a + 1, a + rowStride + 1, a + rowStride);
    }
  }

  // Steel edges
  for (const side of [-1, 1]) {
    const railStart = positions.length / 3;
    for (let iz = 0; iz <= segsZ; iz++) {
      const v = iz / segsZ;
      const sec = sections[iz];
      positions.push(side * sec.halfW, sec.baseY + sec.thick * 0.78, sec.z);
      normals.push(side, 0.15, 0);
      uvs.push(0, v);
      positions.push(side * (sec.halfW + 0.002), sec.baseY, sec.z);
      normals.push(side, -0.15, 0);
      uvs.push(1, v);
    }
    for (let iz = 0; iz < segsZ; iz++) {
      const a = railStart + iz * 2;
      if (side === 1) sideIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else sideIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex([...topIdx, ...botIdx, ...sideIdx]);
  geo.addGroup(0, topIdx.length, 0);
  geo.addGroup(topIdx.length, botIdx.length, 1);
  geo.addGroup(topIdx.length + botIdx.length, sideIdx.length, 2);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Dedicated 1024x512 Olympic Monobob racing livery (pearl-white + electric cobalt + carbon weave skirt + STARPETS 01).
 * UV convention on the lofted fuselage: u = longitudinal [0=nose .. 1=tail], v = circumferential [0=bottom .. 0.5=top .. 1=bottom].
 */
function createBobsledLiveryTexture(accentHex: string): CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // 1) Crisp Olympic pearl-white aerodynamic shell base
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0, '#f4f8ff');
  baseGrad.addColorStop(0.45, '#e8f1fb');
  baseGrad.addColorStop(1, '#d7e6f7');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // 2) Lower carbon-fiber aero skirt along bottom belly (v near 0 and 1)
  const drawCarbonBand = (y0: number, bh: number) => {
    ctx.fillStyle = '#141b26';
    ctx.fillRect(0, y0, w, bh);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = y0; y < y0 + bh; y += 6) {
      for (let x = ((y / 6) % 2) * 6; x < w; x += 12) {
        ctx.fillRect(x, y, 5, 3);
      }
    }
  };
  drawCarbonBand(0, 88);
  drawCarbonBand(h - 88, 88);

  // 3) Sweeping royal-blue & electric-cyan World Tour racing flanks (mirrored left & right sides)
  const drawFlank = (yCenter: number, flip: number) => {
    // Deep cobalt speed wedge
    ctx.fillStyle = '#0e48c8';
    ctx.beginPath();
    ctx.moveTo(90, yCenter - flip * 10);
    ctx.lineTo(w, yCenter - flip * 46);
    ctx.lineTo(w, yCenter + flip * 34);
    ctx.lineTo(130, yCenter + flip * 24);
    ctx.closePath();
    ctx.fill();

    // Bright cyan/gold accent speed pinstripe
    ctx.fillStyle = '#00d8ff';
    ctx.beginPath();
    ctx.moveTo(60, yCenter - flip * 18);
    ctx.lineTo(w, yCenter - flip * 58);
    ctx.lineTo(w, yCenter - flip * 46);
    ctx.lineTo(90, yCenter - flip * 10);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = accentHex;
    ctx.fillRect(210, yCenter + flip * 28, w - 210, flip * 10);

    // Bold STARPETS flank typography (verified against flipY=true UV winding on both flanks!)
    // flip === +1 -> yCenter = 146 (v ~ 0.72, LEFT flank: +u is left-to-right, +y_canvas is UP -> scale(1, -1))
    // flip === -1 -> yCenter = 366 (v ~ 0.28, RIGHT flank: -u is left-to-right, -y_canvas is UP -> scale(-1, 1))
    ctx.save();
    ctx.translate(540, yCenter + flip * 2);
    if (flip > 0) ctx.scale(1, -1);
    else ctx.scale(-1, 1);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 34px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STARPETS', 0, 0);
    ctx.restore();
  };
  drawFlank(146, 1);
  drawFlank(h - 146, -1);

  // 4) Center top racing stripe + Olympic "01" roundel on the nose cowling (v = 0.5, u = 0.08..0.34)
  ctx.fillStyle = '#0e48c8';
  ctx.fillRect(0, h * 0.5 - 24, w, 48);
  ctx.fillStyle = '#ffcc29';
  ctx.fillRect(0, h * 0.5 - 28, w, 5);
  ctx.fillRect(0, h * 0.5 + 23, w, 5);

  // Crisp nose racing number badge ("01", upright from chase camera & driver view)
  ctx.save();
  ctx.translate(215, h * 0.5);
  ctx.rotate(Math.PI * 0.5);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(0, 0, 36, 52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0e48c8';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#0b1830';
  ctx.font = '900 38px "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('01', 0, 2);
  ctx.restore();

  // Dark matte interior cockpit recess zone (u in 0.38..0.74, v around 0.5)
  ctx.fillStyle = '#111622';
  ctx.fillRect(w * 0.37, h * 0.5 - 56, w * 0.36, 112);

  // Subtle aero panel seam lines
  ctx.strokeStyle = 'rgba(15, 25, 45, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.34, 0);
  ctx.lineTo(w * 0.34, h);
  ctx.moveTo(w * 0.74, 0);
  ctx.lineTo(w * 0.74, h);
  ctx.stroke();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a single seamless, lofted parametric Olympic Monobob fuselage with a REAL hollow
 * recessed U-shaped cockpit, smooth tapered F1 bullet nose, rolled side coamings, and fastback headrest!
 */
function createSculptedBobsledHullGeometry(): BufferGeometry {
  const segsZ = 48;
  const segsRing = 36;
  const zMin = -1.26;
  const zMax = 1.08;

  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segsZ; iz++) {
    const u = iz / segsZ;
    const z = zMin + u * (zMax - zMin);

    // 1) Sleek teardrop planform half-width
    let halfW: number;
    if (z < -0.34) {
      const t = (z - zMin) / (-0.34 - zMin); // 0 at tip -> 1 at cockpit front
      halfW = 0.03 + 0.345 * Math.pow(Math.max(0, t), 0.54);
    } else if (z <= 0.44) {
      const t = (z + 0.34) / 0.78;
      halfW = 0.375 - 0.025 * Math.pow((t - 0.38) * 1.4, 2);
    } else {
      const t = (z - 0.44) / (zMax - 0.44); // 0 -> 1 at Kamm-tail
      halfW = 0.358 * (1 - 0.56 * Math.pow(t, 1.35));
    }

    // 2) Lower ground-effect belly height (upturned nose chin + flat floor + rear diffuser)
    const noseChin = 0.11 * Math.pow(1 - smoothstep(zMin, -0.86, z), 1.8);
    const rearDiffuser = 0.11 * Math.pow(smoothstep(0.68, zMax, z), 1.4);
    const yBot = 0.115 + noseChin + rearDiffuser;

    // 3) Upper aero deck & sculpted F1 headrest fairing
    let yTop: number;
    if (z < -0.34) {
      const t = (z - zMin) / (-0.34 - zMin);
      yTop = 0.23 + 0.37 * Math.pow(Math.max(0, t), 0.58);
    } else if (z <= 0.44) {
      const t = (z + 0.34) / 0.78;
      // Sleek sculpted dip along cockpit waist, rising smoothly toward headrest
      yTop = 0.60 - 0.045 * Math.sin(t * Math.PI) + 0.04 * t;
    } else {
      const t = (z - 0.44) / (zMax - 0.44);
      // Aerodynamic headrest hump peaking behind pilot shoulders, tapering into Kamm-tail
      const hump = 0.13 * Math.sin(Math.min(1, t * 1.35) * Math.PI) * (1 - 0.45 * t);
      yTop = 0.64 * (1 - 0.24 * Math.pow(t, 1.3)) + hump;
    }

    // 4) Smooth hollow cockpit recess mask (open between z = -0.34 and z = +0.44)
    const cockpitOpen =
      smoothstep(-0.36, -0.22, z) * (1 - smoothstep(0.36, 0.48, z));

    const yMid = (yBot + yTop) * 0.5;
    const halfH = Math.max(0.03, (yTop - yBot) * 0.5);

    for (let ir = 0; ir <= segsRing; ir++) {
      const v = ir / segsRing; // 0 = bottom center -> 0.25 = right flank -> 0.5 = top center -> 0.75 = left flank -> 1 = bottom center
      const ang = v * Math.PI * 2;
      const sinA = Math.sin(ang); // +1 right, -1 left
      const cosA = -Math.cos(ang); // -1 bottom, +1 top

      // Superellipse cross-section: flat wide bottom pan + muscular rounded shoulders + clean crown
      const pX = cosA < 0 ? 0.78 : 0.86;
      const sx = Math.sign(sinA) * Math.pow(Math.abs(sinA), pX);
      const sy = Math.sign(cosA) * Math.pow(Math.abs(cosA), 0.82);

      let x = sx * halfW;
      let y = yMid + sy * halfH;

      // Carve deep U-shaped hollow cockpit tub cleanly into the upper center (keeping thick rolled fiberglass rims!)
      if (cockpitOpen > 0.001 && cosA > 0.15) {
        const rimX = Math.abs(sinA); // 0 at top center, 1 at side edge
        // Rolled cockpit lip at rimX ~ 0.65..0.85, deep recessed tub for rimX < 0.62
        const tubMask = 1 - smoothstep(0.46, 0.72, rimX);
        const drop = tubMask * cockpitOpen;
        const floorY = 0.175;
        y = y * (1 - drop) + floorY * drop;
        // Pull inner cockpit walls slightly inward to create real shell thickness
        if (rimX > 0.42 && rimX < 0.72) {
          const lipCurve = Math.sin(((rimX - 0.42) / 0.30) * Math.PI);
          y += 0.022 * lipCurve * cockpitOpen;
        }
        x *= 1 - 0.08 * drop;
      }

      // Close nose tip cleanly to a rounded point
      if (iz === 0) {
        x = 0;
        y = yMid + 0.01;
      }

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const stride = segsRing + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ir = 0; ir < segsRing; ir++) {
      const a = iz * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Outward-facing CCW winding: (b - a) x (c - a) points outward (+X on right flank, +Y on top!)
      indices.push(a, b, c, b, d, c);
    }
  }

  // Cap the flat Kamm-tail rear transom cleanly (+Z outward normal)
  const rearCenterIdx = positions.length / 3;
  positions.push(0, 0.36, zMax);
  uvs.push(1, 0.5);
  const lastRingStart = segsZ * stride;
  for (let ir = 0; ir < segsRing; ir++) {
    indices.push(lastRingStart + ir, lastRingStart + ir + 1, rearCenterIdx);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Sleek seamless Olympic Monobob / Bobsled:
 * - Single parametric lofted carbon-fiberglass aerodynamic fuselage with carved hollow cockpit
 * - Dedicated 1024x512 pearl-white/cobalt STARPETS #01 Olympic racing livery
 * - Curved smoked F1 polycarbonate windscreen, chrome front bumper bar, twin push handles
 * - Exposed suspension A-arms & 4 razor-sharp brushed-steel ice runners flush with the snow
 * - Internal carbon seatback, dashboard glow strip & twin steering D-rings matched to Michelle's palms
 */
function buildBobsledGroup(
  bodyMat: MeshPhysicalMaterial,
  trimMat: MeshStandardMaterial,
  steelMat: MeshStandardMaterial,
): Group {
  const grp = new Group();
  const darkCarbonMat = new MeshStandardMaterial({ color: 0x131924, roughness: 0.46, metalness: 0.45 });
  const padMat = new MeshStandardMaterial({ color: 0x1b2230, roughness: 0.88, metalness: 0.05 });
  const glassMat = new MeshPhysicalMaterial({
    color: 0x091d38,
    roughness: 0.06,
    metalness: 0.28,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.72,
    side: DoubleSide,
  });
  const glowTailMat = new MeshStandardMaterial({
    color: 0xff3b52,
    emissive: 0xff1e38,
    emissiveIntensity: 1.85,
    roughness: 0.18,
  });
  const dashGlowMat = new MeshStandardMaterial({
    color: 0x45f2ff,
    emissive: 0x00d4ff,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });

  // 1) Seamless lofted aerodynamic monobob hull
  const hullGeo = createSculptedBobsledHullGeometry();
  const hull = new Mesh(hullGeo, bodyMat);
  grp.add(hull);

  // 2) Ergonomic padded racing seatback + carbon cockpit floor mat
  const seatBack = new Mesh(new BoxGeometry(0.42, 0.36, 0.07), padMat);
  seatBack.position.set(0, 0.39, 0.40);
  seatBack.rotation.x = -0.22;
  const headRestPad = new Mesh(new BoxGeometry(0.24, 0.14, 0.06), padMat);
  headRestPad.position.set(0, 0.61, 0.45);
  headRestPad.rotation.x = -0.14;
  grp.add(seatBack, headRestPad);

  // 3) Curved flush smoked polycarbonate F1 windscreen molded onto the front cockpit cowling
  const visor = new Mesh(
    new CylinderGeometry(0.31, 0.34, 0.16, 20, 1, true, Math.PI * 0.66, Math.PI * 0.68),
    glassMat,
  );
  visor.position.set(0, 0.635, -0.26);
  visor.rotation.x = -0.42;
  grp.add(visor);

  // Cockpit dash telemetry strip right behind the windscreen
  const dashStrip = new Mesh(new BoxGeometry(0.26, 0.022, 0.04), dashGlowMat);
  dashStrip.position.set(0, 0.565, -0.35);
  grp.add(dashStrip);

  // 4) Iconic Olympic curved brushed-steel front bumper guard wrapping the bullet nose!
  const bumperCurve = new CatmullRomCurve3([
    new Vector3(-0.34, 0.26, -0.82),
    new Vector3(-0.27, 0.24, -1.16),
    new Vector3(0.0, 0.25, -1.30),
    new Vector3(0.27, 0.24, -1.16),
    new Vector3(0.34, 0.26, -0.82),
  ]);
  const frontBumper = new Mesh(new TubeGeometry(bumperCurve, 22, 0.017, 8, false), steelMat);
  grp.add(frontBumper);

  // 5) Twin rear fold-out Olympic steel push bars + internal steering D-ring grips & cables
  for (const side of [-1, 1]) {
    const pushBar = new Mesh(new CylinderGeometry(0.014, 0.014, 0.36, 8), steelMat);
    pushBar.rotation.x = Math.PI * 0.5;
    pushBar.position.set(side * 0.355, 0.46, 0.66);
    grp.add(pushBar);

    const steerGrip = new Mesh(new TorusGeometry(0.036, 0.01, 6, 12), steelMat);
    steerGrip.position.set(side * 0.168, 0.485, -0.215);
    steerGrip.rotation.y = Math.PI * 0.5;
    const steerCable = new Mesh(new CylinderGeometry(0.007, 0.007, 0.26, 6), darkCarbonMat);
    steerCable.rotation.x = Math.PI * 0.5 - 0.15;
    steerCable.position.set(side * 0.172, 0.465, -0.34);
    grp.add(steerGrip, steerCable);
  }

  // 6) Flush rear F1 LED brake light bar + dark carbon diffuser
  const tailLight = new Mesh(new BoxGeometry(0.28, 0.048, 0.035), glowTailMat);
  tailLight.position.set(0, 0.44, 1.07);
  const diffuser = new Mesh(new BoxGeometry(0.34, 0.11, 0.08), darkCarbonMat);
  diffuser.position.set(0, 0.28, 1.04);
  grp.add(tailLight, diffuser);

  // 7) Exposed front & rear steel cross-axles + 4 razor-sharp brushed-steel Olympic ice runners!
  for (const zOff of [-0.66, 0.64]) {
    const axle = new Mesh(new CylinderGeometry(0.018, 0.018, 0.68, 8), trimMat);
    axle.rotation.z = Math.PI * 0.5;
    axle.position.set(0, 0.105, zOff);
    grp.add(axle);

    for (const side of [-1, 1]) {
      // Narrow gleaming Olympic steel ice runner sitting flush at y = 0.003..0.063 m!
      const blade = new Mesh(new BoxGeometry(0.022, 0.058, 0.68), steelMat);
      blade.position.set(side * 0.34, 0.032, zOff);
      const bladeTip = new Mesh(new BoxGeometry(0.022, 0.046, 0.15), steelMat);
      bladeTip.position.set(side * 0.34, 0.056, zOff - 0.38);
      bladeTip.rotation.x = 0.44;
      const carrier = new Mesh(new BoxGeometry(0.042, 0.068, 0.14), darkCarbonMat);
      carrier.position.set(side * 0.34, 0.09, zOff);
      grp.add(blade, bladeTip, carrier);
    }
  }

  grp.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return grp;
}

export interface FabricMaps {
  map?: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

export class RiderRig {
  readonly root = new Group();
  readonly boardPivot = new Group();
  readonly bodyPivot = new Group();
  readonly torsoPivot = new Group();
  readonly headPivot = new Group();
  readonly frontArm = new Group();
  readonly backArm = new Group();
  readonly frontLeg = new Group();
  readonly backLeg = new Group();

  private snowboardGroup = new Group();
  private skisGroup = new Group();
  private bobsledGroup = new Group();
  private skiLeft = new Group();
  private skiRight = new Group();
  private vehicle: VehicleType = 'snowboard';

  private frontBinding = new Group();
  private backBinding = new Group();

  private jacketMat: MeshStandardMaterial;
  private shoulderMat: MeshStandardMaterial;
  private accentMat: MeshStandardMaterial;
  private pantsMat: MeshStandardMaterial;
  private bootsMat: MeshStandardMaterial;
  private glovesMat: MeshStandardMaterial;
  private helmetMat: MeshPhysicalMaterial;
  private gogglesMat: MeshPhysicalMaterial;
  private gogglesFrameMat: MeshStandardMaterial;
  private packMat: MeshStandardMaterial;
  private packStrapMat: MeshStandardMaterial;

  private boardTopMat: MeshPhysicalMaterial;
  private boardBaseMat: MeshStandardMaterial;
  private boardEdgeMat: MeshStandardMaterial;
  private bobsledBodyMat: MeshPhysicalMaterial;

  private boardTopTex: CanvasTexture | null = null;
  private boardBaseTex: CanvasTexture | null = null;
  private bobsledLiveryTex: CanvasTexture | null = null;
  private currentSkin: RiderSkin;

  setBodyVisible(visible: boolean): void {
    this.bodyPivot.visible = visible;
  }

  constructor(initialSkin: RiderSkin) {
    this.currentSkin = initialSkin;

    this.jacketMat = new MeshStandardMaterial({ roughness: 0.78, metalness: 0.04 });
    this.shoulderMat = new MeshStandardMaterial({ roughness: 0.76, metalness: 0.04 });
    this.accentMat = new MeshStandardMaterial({ roughness: 0.65, metalness: 0.06 });
    this.pantsMat = new MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
    this.bootsMat = new MeshStandardMaterial({ roughness: 0.58, metalness: 0.1 });
    this.glovesMat = new MeshStandardMaterial({ roughness: 0.56, metalness: 0.08 });
    this.helmetMat = new MeshPhysicalMaterial({
      roughness: 0.28,
      metalness: 0.12,
      clearcoat: 0.75,
      clearcoatRoughness: 0.22,
    });
    this.gogglesMat = new MeshPhysicalMaterial({
      roughness: 0.06,
      metalness: 0.94,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.9,
    });
    this.gogglesFrameMat = new MeshStandardMaterial({ roughness: 0.45, metalness: 0.18 });
    this.packMat = new MeshStandardMaterial({ roughness: 0.8, metalness: 0.04 });
    this.packStrapMat = new MeshStandardMaterial({ roughness: 0.6, metalness: 0.08 });

    // Multi-material realistic freeride snowboard finish
    this.boardTopMat = new MeshPhysicalMaterial({
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.35,
    });
    this.boardBaseMat = new MeshStandardMaterial({
      roughness: 0.26,
      metalness: 0.12,
      envMapIntensity: 0.9,
    });
    this.boardEdgeMat = new MeshStandardMaterial({
      color: 0xd8e0ea,
      roughness: 0.22,
      metalness: 0.92,
      envMapIntensity: 1.8,
    });
    this.bobsledBodyMat = new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.55,
      side: DoubleSide,
    });

    // --- 1) Parametric Sculpted 162 cm Directional Freeride Snowboard ---
    const deckGeo = createSculptedSnowboardGeometry();
    const deck = new Mesh(deckGeo, [this.boardTopMat, this.boardBaseMat, this.boardEdgeMat]);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.snowboardGroup.add(deck);

    // --- Realistic Low-Profile Sculpted Freestyle/Freeride Bindings ---
    const chassisMat = new MeshStandardMaterial({ color: 0x151922, roughness: 0.38, metalness: 0.45 });
    const padMat = new MeshStandardMaterial({ color: 0x202630, roughness: 0.85, metalness: 0.05 });
    const strapMat = new MeshStandardMaterial({ color: 0x1e2430, roughness: 0.55, metalness: 0.15 });
    const ratchetMat = new MeshStandardMaterial({ color: 0xcbd5e2, roughness: 0.25, metalness: 0.88 });

    const populateBinding = (grp: Group) => {
      // Sleek beveled baseplate + EVA cushioned footbed
      const base = new Mesh(new BoxGeometry(0.24, 0.014, 0.135), chassisMat);
      base.position.y = 0.007;
      const eva = new Mesh(new BoxGeometry(0.225, 0.008, 0.122), padMat);
      eva.position.y = 0.017;

      // Brushed aluminum curved heelcup arch (sits behind heel at -X in binding local space!)
      const heelCup = new Mesh(new TorusGeometry(0.068, 0.011, 7, 14, Math.PI), ratchetMat);
      heelCup.rotation.x = Math.PI * 0.5;
      heelCup.rotation.z = Math.PI * 0.5;
      heelCup.position.set(-0.072, 0.044, 0);

      // Curved ergonomic thin highback (hugging back of boot calf, leaning gently forward)
      const highback = new Mesh(
        new CylinderGeometry(0.072, 0.078, 0.17, 12, 1, true, Math.PI * 1.18, Math.PI * 0.64),
        chassisMat,
      );
      highback.position.set(-0.065, 0.115, 0);
      highback.rotation.z = -0.14;

      // Sculpted padded ankle strap + metallic ratchet buckle
      const ankleStrap = new Mesh(new TorusGeometry(0.076, 0.016, 6, 14, Math.PI * 0.92), strapMat);
      ankleStrap.rotation.y = Math.PI * 0.5;
      ankleStrap.rotation.x = -0.25;
      ankleStrap.position.set(0.012, 0.062, 0);
      const ankleRatchet = new Mesh(new BoxGeometry(0.022, 0.016, 0.032), ratchetMat);
      ankleRatchet.position.set(0.016, 0.074, 0.072);

      // Low-profile toe-cap strap
      const toeStrap = new Mesh(new TorusGeometry(0.066, 0.012, 6, 12, Math.PI * 0.85), strapMat);
      toeStrap.rotation.y = Math.PI * 0.5;
      toeStrap.rotation.x = 0.42;
      toeStrap.position.set(0.082, 0.034, 0);

      grp.add(base, eva, heelCup, highback, ankleStrap, ankleRatchet, toeStrap);
    };

    populateBinding(this.frontBinding);
    populateBinding(this.backBinding);
    this.frontBinding.position.set(0, 0.021, -0.25);
    this.backBinding.position.set(0, 0.021, 0.25);
    this.setStance('regular');
    this.snowboardGroup.add(this.frontBinding, this.backBinding);

    // --- 2) Sculpted 176 cm Twin-Tip Freeride Skis + Step-in Bindings ---
    const skiGeo = createSculptedSkiGeometry();
    const buildSingleSki = (host: Group) => {
      const plank = new Mesh(skiGeo, [this.boardTopMat, this.boardBaseMat, this.boardEdgeMat]);
      plank.castShadow = true;
      plank.receiveShadow = true;
      const toePiece = new Mesh(new BoxGeometry(0.068, 0.036, 0.11), chassisMat);
      toePiece.position.set(0, 0.03, -0.17);
      const heelPiece = new Mesh(new BoxGeometry(0.068, 0.048, 0.13), chassisMat);
      heelPiece.position.set(0, 0.036, 0.16);
      const railPlate = new Mesh(new BoxGeometry(0.056, 0.014, 0.36), ratchetMat);
      railPlate.position.set(0, 0.02, 0);
      host.add(plank, toePiece, heelPiece, railPlate);
    };
    buildSingleSki(this.skiLeft);
    buildSingleSki(this.skiRight);
    this.skiLeft.position.set(-0.135, 0, 0);
    this.skiRight.position.set(0.135, 0, 0);
    this.skisGroup.add(this.skiLeft, this.skiRight);
    this.skisGroup.visible = false;

    // --- 3) Sculpted Olympic Aerodynamic Monobob Bobsled ---
    this.bobsledGroup = buildBobsledGroup(this.bobsledBodyMat, chassisMat, this.boardEdgeMat);
    this.bobsledGroup.visible = false;

    this.boardPivot.add(this.snowboardGroup, this.skisGroup, this.bobsledGroup);
    this.root.add(this.boardPivot);

    // --- Fallback Articulated Body (only visible briefly before GLB mounts) ---
    this.buildLeg(this.frontLeg, -0.25, 0.26);
    this.buildLeg(this.backLeg, 0.25, -0.16);
    this.bodyPivot.add(this.frontLeg, this.backLeg);

    const pelvis = new Mesh(new CapsuleGeometry(0.17, 0.32, 6, 12), this.pantsMat);
    pelvis.rotation.x = Math.PI * 0.5;
    pelvis.position.set(0, 0.81, 0.0);
    pelvis.rotation.y = -0.35;
    this.bodyPivot.add(pelvis);

    this.torsoPivot.position.set(0, 0.88, 0.0);
    this.torsoPivot.rotation.y = -0.5;
    const chest = new Mesh(new CapsuleGeometry(0.21, 0.42, 6, 14), this.jacketMat);
    chest.scale.set(1.22, 1.0, 0.78);
    chest.position.set(0, 0.35, 0);
    const yoke = new Mesh(new CapsuleGeometry(0.155, 0.38, 6, 12), this.shoulderMat);
    yoke.rotation.z = Math.PI * 0.5;
    yoke.scale.set(0.82, 1.0, 1.05);
    yoke.position.set(0, 0.58, 0);
    this.torsoPivot.add(chest, yoke);

    this.buildArm(this.frontArm, -0.32, 0.56);
    this.buildArm(this.backArm, 0.32, 0.56);
    this.torsoPivot.add(this.frontArm, this.backArm);

    this.headPivot.position.set(0, 0.77, -0.02);
    this.headPivot.rotation.y = 0.46;
    const helmet = new Mesh(new SphereGeometry(0.205, 16, 12), this.helmetMat);
    helmet.scale.set(0.95, 1.02, 1.1);
    helmet.position.set(0, 0.16, 0.01);
    const visor = new Mesh(
      new CylinderGeometry(0.204, 0.202, 0.092, 14, 1, false, Math.PI * 0.71, Math.PI * 0.58),
      this.gogglesMat,
    );
    visor.position.set(0, 0.135, -0.01);
    this.headPivot.add(helmet, visor);
    this.torsoPivot.add(this.headPivot);
    this.bodyPivot.add(this.torsoPivot);
    this.root.add(this.bodyPivot);

    this.applySkin(initialSkin);
  }

  setVehicle(v: VehicleType): void {
    this.vehicle = v;
    this.snowboardGroup.visible = v === 'snowboard';
    this.skisGroup.visible = v === 'skis';
    this.bobsledGroup.visible = v === 'bobsled';
  }

  /**
   * Aligns both snowboard bindings cleanly to Regular (+15°/-9°, toes +X) or Goofy (-15°/+9°, toes -X).
   */
  setStance(stance: 'regular' | 'goofy'): void {
    if (stance === 'regular') {
      this.frontBinding.rotation.y = 0.26; // +15° toward nose
      this.backBinding.rotation.y = -0.16; // -9° duck stance
    } else {
      this.frontBinding.rotation.y = Math.PI - 0.26;
      this.backBinding.rotation.y = Math.PI + 0.16;
    }
  }

  private buildLeg(group: Group, zPos: number, footAngle: number): void {
    group.position.set(0, 0.04, zPos);
    const boot = new Mesh(new CapsuleGeometry(0.07, 0.15, 5, 10), this.bootsMat);
    boot.rotation.z = Math.PI * 0.5;
    boot.position.set(0.03, 0.075, 0);
    boot.rotation.y = footAngle;
    const calf = new Mesh(new CapsuleGeometry(0.088, 0.24, 5, 10), this.pantsMat);
    calf.position.set(0.04, 0.31, 0);
    calf.rotation.z = -0.22;
    const thigh = new Mesh(new CapsuleGeometry(0.11, 0.24, 5, 10), this.pantsMat);
    thigh.position.set(0.035, 0.58, 0);
    thigh.rotation.z = 0.22;
    group.add(boot, calf, thigh);
  }

  private buildArm(group: Group, xPos: number, yPos: number): void {
    const sign = xPos > 0 ? 1 : -1;
    group.position.set(xPos, yPos, 0);
    const upper = new Mesh(new CapsuleGeometry(0.072, 0.22, 5, 10), this.shoulderMat);
    upper.position.set(sign * 0.09, -0.11, -0.02);
    upper.rotation.z = sign * 0.52;
    const forearm = new Mesh(new CapsuleGeometry(0.06, 0.22, 5, 10), this.jacketMat);
    forearm.position.set(sign * 0.22, -0.22, -0.13);
    forearm.rotation.x = 0.72;
    forearm.rotation.z = sign * 0.28;
    group.add(upper, forearm);
  }

  applyFabricMaps(maps: FabricMaps): void {
    const texList = maps.map ? [maps.map, maps.normalMap, maps.roughnessMap] : [maps.normalMap, maps.roughnessMap];
    for (const tex of texList) {
      tex.wrapS = RepeatWrapping;
      tex.wrapT = RepeatWrapping;
      tex.repeat.set(3, 3);
      tex.needsUpdate = true;
    }
    const mats = [this.jacketMat, this.shoulderMat, this.pantsMat, this.packMat];
    for (const m of mats) {
      m.normalMap = maps.normalMap;
      m.normalScale.set(0.6, 0.6);
      m.roughnessMap = maps.roughnessMap;
      if (maps.map) m.map = maps.map;
      m.needsUpdate = true;
    }
  }

  applySkin(skin: RiderSkin): void {
    this.currentSkin = skin;
    this.boardTopTex?.dispose();
    this.boardBaseTex?.dispose();
    this.bobsledLiveryTex?.dispose();
    this.boardTopTex = createBoardTopsheetTexture(skin.boardTop, skin.boardStripe, skin.jacketAccent);
    this.boardBaseTex = createBoardBaseTexture(skin.boardBase, skin.boardStripe);
    this.bobsledLiveryTex = createBobsledLiveryTexture(skin.jacketAccent);

    this.jacketMat.color.set(skin.jacket);
    this.jacketMat.roughness = skin.jacketRoughness;
    this.shoulderMat.color.set(skin.shoulders);
    this.shoulderMat.roughness = skin.jacketRoughness;
    this.accentMat.color.set(skin.jacketAccent);
    this.pantsMat.color.set(skin.pants);
    this.bootsMat.color.set(skin.boots);
    this.glovesMat.color.set(skin.gloves);
    this.helmetMat.color.set(skin.helmet);
    this.helmetMat.roughness = skin.helmetRoughness;
    this.gogglesMat.color.set(skin.goggles);
    this.gogglesFrameMat.color.set(skin.gogglesFrame);
    this.packMat.color.set(skin.pack);
    this.packStrapMat.color.set(skin.packStrap);

    this.boardTopMat.map = this.boardTopTex;
    this.boardTopMat.color.set('#ffffff');
    this.boardTopMat.needsUpdate = true;

    this.boardBaseMat.map = this.boardBaseTex;
    this.boardBaseMat.color.set('#ffffff');
    this.boardBaseMat.needsUpdate = true;

    this.bobsledBodyMat.map = this.bobsledLiveryTex;
    this.bobsledBodyMat.needsUpdate = true;
  }

  updatePose(
    heading: number,
    bank: number,
    slipAngle: number,
    speed: number,
    latG: number,
    airborne: boolean,
    slopePitch: number,
    slopeRoll: number,
    time: number,
    airSpin = 0,
    airFlip = 0,
    grabAmount = 0,
    airTime = 0,
    vy = 0,
  ): void {
    this.root.rotation.set(0, -heading - slipAngle * 0.85, 0);
    // Snappy Ollie nose-up snap during takeoff ascent + board pulls up cleanly with tucked knees!
    const olliePopPitch = airborne && Math.abs(airFlip) < 0.25 && airTime < 0.45 && vy > 0
      ? Math.sin(Math.min(1, airTime / 0.35) * Math.PI) * (this.vehicle === 'bobsled' ? 0.2 : 0.36)
      : 0;
    const airBoardLift = airborne ? (this.vehicle === 'bobsled' ? 0.04 : 0.16 + grabAmount * 0.24) : 0;
    this.boardPivot.position.y = airBoardLift;

    // Align vehicle pitch FLUSH with the downhill snow slope (+slopePitch < 0 points -Z nose downhill;
    // +slopePitch > 0 on kickers pitches nose UP the ramp!) + crisp airborne trick spin & flips!
    const pitch = airborne ? slopePitch * 0.22 + airFlip + olliePopPitch : slopePitch * Math.cos(heading);
    const yaw = airborne ? airSpin : 0;
    const rollMul = this.vehicle === 'bobsled' ? 0.36 : this.vehicle === 'skis' ? 0.62 : 0.72;
    const roll = airborne ? -bank * 0.22 + grabAmount * (this.vehicle === 'bobsled' ? 0.05 : 0.22) : slopeRoll * 0.55 - bank * rollMul;
    this.boardPivot.rotation.order = 'YXZ';
    this.boardPivot.rotation.set(pitch, yaw, roll);

    // Parallel ski edging & airborne X-cross style on twin-tip skis!
    if (this.vehicle === 'skis') {
      const skiRoll = airborne ? grabAmount * 0.25 : -bank * 0.22;
      const airCross = airborne ? grabAmount * 0.36 : 0;
      this.skiLeft.rotation.set(airborne ? -0.14 * grabAmount : 0, -airCross, skiRoll);
      this.skiRight.rotation.set(airborne ? -0.14 * grabAmount : 0, airCross, skiRoll);
    }

    const gCompress = Math.min(0.24, Math.abs(latG) * 0.085);
    const speedTuck = Math.min(0.08, Math.max(0, speed - 12) * 0.004);
    const crouchY = airborne ? 0.88 - grabAmount * 0.14 : 1.0 - gCompress - speedTuck;
    this.bodyPivot.scale.set(1, crouchY, 1);

    this.bodyPivot.rotation.set(0, 0, -bank * 0.44);
    this.torsoPivot.rotation.x = -0.14 - speed * 0.005 - (airborne ? 0.1 + grabAmount * 0.3 : 0);
    this.torsoPivot.rotation.z = bank * 0.14;
    this.torsoPivot.rotation.y = -0.5 - bank * 0.22;
    this.headPivot.rotation.y = 0.46 + bank * 0.18;
    this.headPivot.rotation.x = airborne ? -0.1 : 0.08;

    const wave = airborne ? Math.sin(time * 8) * 0.14 : Math.sin(time * 4.5) * 0.03;
    const armLift = Math.min(0.65, Math.abs(bank) * 0.45 + (airborne ? 0.48 : 0));
    this.frontArm.rotation.z = -armLift * 0.9 - bank * 0.28 + wave;
    this.backArm.rotation.z = armLift * 0.95 - bank * 0.28 - wave;
    this.frontArm.rotation.x = -0.15 - (airborne ? 0.25 : 0);
    this.backArm.rotation.x = 0.2 + bank * 0.2;
  }

  getScarfColors(): { edge: Color; core: Color; tip: Color } {
    return {
      edge: new Color(this.currentSkin.scarfEdge),
      core: new Color(this.currentSkin.scarfCore),
      tip: new Color(this.currentSkin.scarfTip),
    };
  }
}
