/**
 * Shared analytical terrain definition for B1 ("Честный альпийский кулуар")
 * + Infinite Endless Freeride mode, sculpted snow kickers/ramps, fallen timber logs,
 * and on-slope freeride obstacles.
 *
 * When `endless === false` (default), every formula is 100% identical to the audited
 * 720 m Race couloir so exploit-scan & URL ghost determinism remain exact.
 */

export const TRACK_LENGTH = 720; // meters along downhill +s axis (-worldZ)
export const JUMPS_TRACK_LENGTH = 1380; // meters for straight open-world 3 Mega-Ramp Jumps mode!
export const JUMPS_PACKED_INNER = 16.0; // wide groomed ski-flying runway
export const JUMPS_PACKED_OUTER = 24.0;
export const START_BUFFER = -24; // meters rendered behind start
export const END_BUFFER = 90; // runout rendered past finish arch
export const HALF_MESH_WIDTH = 44; // full canyon width including rising rock ridges
export const ENDLESS_CHUNK_LEN = 180; // meters per streamed endless chunk

export const MU_PACKED = 0.042; // groomed/packed couloir track
export const MU_POWDER = 0.148; // deep untouched powder borders (honest drag in Race!)
export const PACKED_INNER = 5.4; // |u| <= 5.4 m -> pure packed line (Race)
export const PACKED_OUTER = 7.9; // |u| >= 7.9 m -> pure deep powder (Race)
export const WALL_HARD_X = 18.8; // soft-clamped outer rock boundary |u| (Race)

// Endless Free-Ride mode: wide superpipe canyon where BOTH curved side walls are fast groomed snow!
export const ENDLESS_PACKED_INNER = 22.5;
export const ENDLESS_PACKED_OUTER = 29.0;
export const ENDLESS_WALL_HARD_X = 27.5;

export type SlopeTreeMode = 'alpine' | 'desert' | 'volcanic' | 'arctic' | 'sakura';

export interface SlopeTheme {
  skyHor: number;
  skyMid: number;
  skyZen: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  rimColor: number;
  groundTint: number;
  powderTint: number;
  rockTint: number;
  edgeGuideColor: number;
  aurora: number; // 0..1 northern lights curtains in sky
  lavaGlow: number; // 0..1 molten magma fissures in volcanic rock cliffs
  useHdriSky: boolean;
  treeMode: SlopeTreeMode;
}

export interface SeedParams {
  seed: number;
  label: string;
  // 4 harmonic terms for centerline X(s) = ramp(s) * sum(a_i * sin(w_i * s + p_i))
  amps: [number, number, number, number];
  freqs: [number, number, number, number];
  phases: [number, number, number, number];
  // Roller elevation waves
  slopeGrade: number; // average tan(theta)
  rollerAmp1: number;
  rollerFreq1: number;
  rollerPhase1: number;
  rollerAmp2: number;
  rollerFreq2: number;
  rollerPhase2: number;
  // Distinct cross-section & world architecture per slope
  bowlK: number; // couloir floor curvature (0.011 wide glacier .. 0.024 deep halfpipe)
  wallScale: number; // canyon wall steepness multiplier (0.68 open ridge .. 1.55 deep canyon)
  ridgeAmp: number; // side-wall rock sculpting roughness
  massifHeight: number; // surrounding mountain massif peak scale
  treeDensity: number; // 0 = treeless glacier .. 1.55 = dense sakura forest
  /** Wide-open panoramic mountain plateau (zero canyon walls, distant horizon peaks!) */
  openWorld?: boolean;
  theme: SlopeTheme;
  // Deterministic rock & tree placement salt
  rockSalt: number;
}

export const SEED_PRESETS: SeedParams[] = [
  {
    seed: 1,
    label: '🏔 Шамони',
    amps: [16.5, 6.2, 2.2, 0.8],
    freqs: [0.0195, 0.034, 0.049, 0.0105],
    phases: [0.15, 1.3, -0.6, 0.3],
    slopeGrade: 0.258,
    rollerAmp1: 1.75,
    rollerFreq1: 0.058,
    rollerPhase1: 0.4,
    rollerAmp2: 0.82,
    rollerFreq2: 0.098,
    rollerPhase2: 1.7,
    bowlK: 0.017,
    wallScale: 1.0,
    ridgeAmp: 2.2,
    massifHeight: 410,
    treeDensity: 1.0,
    theme: {
      skyHor: 0xd6e3f0,
      skyMid: 0x75abe0,
      skyZen: 0x2e61ad,
      fogColor: 0xc2d5e8,
      fogDensity: 0.0023,
      sunColor: 0xfff1d6,
      sunDir: [0.84, 0.36, 0.4],
      hemiSky: 0xdcebf9,
      hemiGround: 0x4f6787,
      rimColor: 0x9bc4ec,
      groundTint: 0xffffff,
      powderTint: 0xd8e8fa,
      rockTint: 0x6f7c8f,
      edgeGuideColor: 0x38c8ff,
      aurora: 0,
      lavaGlow: 0,
      useHdriSky: true,
      treeMode: 'alpine',
    },
    rockSalt: 101,
  },
  {
    seed: 2,
    label: '🌅 Ред-Рок',
    amps: [21.5, 5.4, 2.4, 1.2],
    freqs: [0.0185, 0.034, 0.051, 0.0105],
    phases: [2.1, -0.4, 1.0, -0.8],
    slopeGrade: 0.282,
    rollerAmp1: 2.35,
    rollerFreq1: 0.062,
    rollerPhase1: 2.1,
    rollerAmp2: 1.05,
    rollerFreq2: 0.105,
    rollerPhase2: 0.2,
    bowlK: 0.024,
    wallScale: 1.55,
    ridgeAmp: 2.9,
    massifHeight: 500,
    treeDensity: 0.35,
    theme: {
      skyHor: 0xff9254,
      skyMid: 0xd94b76,
      skyZen: 0x281b56,
      fogColor: 0xe3947a,
      fogDensity: 0.0022,
      sunColor: 0xffbc78,
      sunDir: [-0.88, 0.22, -0.42],
      hemiSky: 0xffb794,
      hemiGround: 0x7a382c,
      rimColor: 0xff7c54,
      groundTint: 0xffe8d6,
      powderTint: 0xf2bda6,
      rockTint: 0xd95e36,
      edgeGuideColor: 0xffa042,
      aurora: 0,
      lavaGlow: 0,
      useHdriSky: false,
      treeMode: 'desert',
    },
    rockSalt: 211,
  },
  {
    seed: 3,
    label: '🌋 Вулкан',
    amps: [15.8, 7.0, 2.4, 0.9],
    freqs: [0.0225, 0.039, 0.056, 0.011],
    phases: [-1.1, 0.8, 2.2, 1.4],
    slopeGrade: 0.296,
    rollerAmp1: 2.7,
    rollerFreq1: 0.056,
    rollerPhase1: 0.95,
    rollerAmp2: 1.15,
    rollerFreq2: 0.095,
    rollerPhase2: -1.1,
    bowlK: 0.019,
    wallScale: 1.35,
    ridgeAmp: 3.5,
    massifHeight: 560,
    treeDensity: 0.22,
    theme: {
      skyHor: 0xf06b34,
      skyMid: 0x4b3b66,
      skyZen: 0x131528,
      fogColor: 0x6b4e5c,
      fogDensity: 0.0028,
      sunColor: 0xff9454,
      sunDir: [0.55, 0.26, -0.79],
      hemiSky: 0x826d96,
      hemiGround: 0x2b1d20,
      rimColor: 0xff5a26,
      groundTint: 0xd4dce6,
      powderTint: 0x8994a6,
      rockTint: 0x232630,
      edgeGuideColor: 0xff551c,
      aurora: 0,
      lavaGlow: 1.0,
      useHdriSky: false,
      treeMode: 'volcanic',
    },
    rockSalt: 307,
  },
  {
    seed: 4,
    label: '🌌 Арктика',
    amps: [20.2, 5.2, 2.3, 1.3],
    freqs: [0.0178, 0.0325, 0.049, 0.010],
    phases: [0.9, 2.4, -1.3, -0.2],
    slopeGrade: 0.256,
    rollerAmp1: 1.35,
    rollerFreq1: 0.052,
    rollerPhase1: -0.6,
    rollerAmp2: 0.65,
    rollerFreq2: 0.092,
    rollerPhase2: 2.4,
    bowlK: 0.011,
    wallScale: 0.85,
    ridgeAmp: 1.6,
    massifHeight: 460,
    treeDensity: 0.0,
    theme: {
      skyHor: 0x267594,
      skyMid: 0x0d2b57,
      skyZen: 0x050d24,
      fogColor: 0x2c688c,
      fogDensity: 0.0024,
      sunColor: 0xbaf4ff,
      sunDir: [-0.45, 0.34, -0.82],
      hemiSky: 0x5cd8d2,
      hemiGround: 0x183c5c,
      rimColor: 0x42ffb8,
      groundTint: 0xdcf7ff,
      powderTint: 0x8ad6f0,
      rockTint: 0x45a3d4,
      edgeGuideColor: 0x3effbe,
      aurora: 1.0,
      lavaGlow: 0,
      useHdriSky: false,
      treeMode: 'arctic',
    },
    rockSalt: 419,
  },
  {
    seed: 5,
    label: '🌸 Фудзи',
    amps: [16.8, 7.2, 2.7, 1.1],
    freqs: [0.023, 0.041, 0.056, 0.012],
    phases: [2.9, -1.2, 0.45, 2.0],
    slopeGrade: 0.276,
    rollerAmp1: 2.15,
    rollerFreq1: 0.06,
    rollerPhase1: 1.35,
    rollerAmp2: 1.0,
    rollerFreq2: 0.108,
    rollerPhase2: -0.8,
    bowlK: 0.015,
    wallScale: 0.68,
    ridgeAmp: 1.45,
    massifHeight: 520,
    treeDensity: 1.55,
    theme: {
      skyHor: 0xffd1e3,
      skyMid: 0x84b8f5,
      skyZen: 0x2852a6,
      fogColor: 0xeaccd9,
      fogDensity: 0.002,
      sunColor: 0xfff0e6,
      sunDir: [0.76, 0.45, 0.46],
      hemiSky: 0xffdbe9,
      hemiGround: 0x6b566e,
      rimColor: 0xffb3d1,
      groundTint: 0xfff5fa,
      powderTint: 0xf2d4e4,
      rockTint: 0x5c4f63,
      edgeGuideColor: 0xff75b5,
      aurora: 0,
      lavaGlow: 0,
      useHdriSky: false,
      treeMode: 'sakura',
    },
    rockSalt: 523,
  },
  {
    seed: 6,
    label: '☁️ Панорама',
    amps: [22.0, 7.8, 3.0, 1.5],
    freqs: [0.0205, 0.0365, 0.0525, 0.0112],
    phases: [0.55, -1.6, 1.15, -0.45],
    slopeGrade: 0.272,
    rollerAmp1: 1.55,
    rollerFreq1: 0.052,
    rollerPhase1: 0.6,
    rollerAmp2: 0.68,
    rollerFreq2: 0.09,
    rollerPhase2: 1.9,
    bowlK: 0.0014,
    wallScale: 0.0,
    ridgeAmp: 0.0,
    massifHeight: 440,
    treeDensity: 0.45,
    openWorld: true,
    theme: {
      skyHor: 0xe6f4ff,
      skyMid: 0x56b2ff,
      skyZen: 0x134bc4,
      fogColor: 0xd4ecff,
      fogDensity: 0.0018,
      sunColor: 0xfff8e6,
      sunDir: [0.72, 0.56, 0.41],
      hemiSky: 0xd9f0ff,
      hemiGround: 0x5c80a8,
      rimColor: 0x9ce2ff,
      groundTint: 0xffffff,
      powderTint: 0xc2e0fa,
      rockTint: 0x6f849c,
      edgeGuideColor: 0x26e2ff,
      aurora: 0,
      lavaGlow: 0,
      useHdriSky: false,
      treeMode: 'alpine',
    },
    rockSalt: 641,
  },
];

export function getSeedParams(seed: number): SeedParams {
  const idx = ((Math.floor(seed) - 1) % SEED_PRESETS.length + SEED_PRESETS.length) % SEED_PRESETS.length;
  return SEED_PRESETS[idx];
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function rampFactor(s: number, endless = false, trackLen = TRACK_LENGTH): { r: number; dr: number } {
  // Smooth 0 -> 1 over s in [10, 62] and taper back gently after finish (Race/Jumps mode only!)
  const e0 = 10;
  const e1 = 62;
  const rStart = smoothstep(e0, e1, s);
  let drStart = 0;
  if (s > e0 && s < e1) {
    const t = (s - e0) / (e1 - e0);
    drStart = (6 * t * (1 - t)) / (e1 - e0);
  }
  if (endless) {
    return { r: rStart, dr: drStart };
  }
  const f0 = trackLen - 15;
  const f1 = trackLen + 55;
  const rEnd = 1 - smoothstep(f0, f1, s) * 0.7;
  let drEnd = 0;
  if (s > f0 && s < f1) {
    const t = (s - f0) / (f1 - f0);
    drEnd = (-0.7 * 6 * t * (1 - t)) / (f1 - f0);
  }
  return { r: rStart * rEnd, dr: drStart * rEnd + rStart * drEnd };
}

export function centerAt(
  p: SeedParams,
  s: number,
  endless = false,
  trackLen = TRACK_LENGTH,
  straight = false,
): { x: number; dx: number; ddx: number } {
  if (straight) {
    return { x: 0, dx: 0, ddx: 0 };
  }
  const { r, dr } = rampFactor(s, endless, trackLen);
  let raw = 0;
  let dRaw = 0;
  let ddRaw = 0;
  for (let i = 0; i < 4; i++) {
    const a = p.amps[i];
    const w = p.freqs[i];
    const ph = p.phases[i];
    const ang = w * s + ph;
    const sn = Math.sin(ang);
    const cs = Math.cos(ang);
    raw += a * sn;
    dRaw += a * w * cs;
    ddRaw += -a * w * w * sn;
  }
  return {
    x: raw * r,
    dx: dRaw * r + raw * dr,
    ddx: ddRaw * r + 2 * dRaw * dr,
  };
}

export function centerX(
  p: SeedParams,
  s: number,
  endless = false,
  trackLen = TRACK_LENGTH,
  straight = false,
): number {
  return centerAt(p, s, endless, trackLen, straight).x;
}

/**
 * Exact shared powder mask [0 = groomed couloir, 1 = deep powder].
 * Visual shader computes this exact same expression pixel-by-pixel.
 */
export function powderMaskFromU(u: number): number {
  return smoothstep(PACKED_INNER, PACKED_OUTER, Math.abs(u));
}

export function frictionMu(powderMask: number): number {
  return MU_PACKED + (MU_POWDER - MU_PACKED) * powderMask;
}

export interface TerrainSample {
  y: number;
  dhdx: number;
  dhds: number;
  d2hds2: number; // positive in concave troughs (good for pumping), negative over convex crests
  cx: number;
  dcx: number;
  u: number;
  powder: number;
  mu: number;
  wallBlend: number;
}

export function sampleTerrain(
  p: SeedParams,
  x: number,
  s: number,
  out?: TerrainSample,
  endless = false,
  trackLen = TRACK_LENGTH,
  straight = false,
): TerrainSample {
  const res = out ?? {
    y: 0,
    dhdx: 0,
    dhds: 0,
    d2hds2: 0,
    cx: 0,
    dcx: 0,
    u: 0,
    powder: 0,
    mu: MU_PACKED,
    wallBlend: 0,
  };

  if (straight) {
    // Wide-open panoramic mountain face (zero canyon walls, dead-straight ski-flying runway!)
    const u = x;
    const absU = Math.abs(u);
    const grade = Math.max(0.285, p.slopeGrade);
    const finFlatten = 1 - 0.45 * smoothstep(trackLen, trackLen + 110, s);
    const baseSlope = -grade * s * finFlatten;
    const dBaseDs = -grade * finFlatten;

    // Gentle wide rolling snowfield swells so the horizon feels vast & organic (never blocks sightlines!)
    const swell = Math.sin(0.012 * s + 0.5) * 0.9 + Math.cos(0.021 * x) * 0.45 * smoothstep(18, 55, absU);
    const dSwellDs = Math.cos(0.012 * s + 0.5) * 0.9 * 0.012;
    const dSwellDx = -Math.sin(0.021 * x) * 0.45 * 0.021 * smoothstep(18, 55, absU);

    // Subtle open-world bowl curvature (barely rises so you see the full open sky & distant peaks!)
    const openBowlK = 0.00055;
    const bowlY = openBowlK * u * u;
    const dBowlDu = 2 * openBowlK * u;

    const powder = smoothstep(JUMPS_PACKED_INNER, JUMPS_PACKED_OUTER, absU);
    res.y = baseSlope + swell + bowlY;
    res.dhdx = dBowlDu + dSwellDx;
    res.dhds = dBaseDs + dSwellDs;
    res.d2hds2 = -Math.sin(0.012 * s + 0.5) * 0.9 * 0.012 * 0.012;
    res.cx = 0;
    res.dcx = 0;
    res.u = u;
    res.powder = powder;
    res.mu = frictionMu(powder);
    res.wallBlend = 0;
    return res;
  }

  const c = centerAt(p, s, endless, trackLen);
  const u = x - c.x;
  const absU = Math.abs(u);
  const signU = u >= 0 ? 1 : -1;

  // Longitudinal slope + undulating rollers (fade gently past finish; continue forever in Endless!)
  const runFade = endless ? 1.0 : 1 - smoothstep(trackLen - 30, trackLen + 45, s) * 0.72;
  const finFlatten = endless ? 1.0 : 1 - 0.52 * smoothstep(trackLen, trackLen + 80, s);
  const baseSlope = -p.slopeGrade * s * finFlatten;
  const dBaseDs = -p.slopeGrade * finFlatten;

  const r1Ang = p.rollerFreq1 * s + p.rollerPhase1;
  const r2Ang = p.rollerFreq2 * s + p.rollerPhase2;
  const rollers = (p.rollerAmp1 * Math.sin(r1Ang) + p.rollerAmp2 * Math.sin(r2Ang)) * runFade;
  const dRollersDs =
    (p.rollerAmp1 * p.rollerFreq1 * Math.cos(r1Ang) + p.rollerAmp2 * p.rollerFreq2 * Math.cos(r2Ang)) * runFade;
  const ddRollersDs2 =
    -(
      p.rollerAmp1 * p.rollerFreq1 * p.rollerFreq1 * Math.sin(r1Ang) +
      p.rollerAmp2 * p.rollerFreq2 * p.rollerFreq2 * Math.sin(r2Ang)
    ) * runFade;

  // Slope-specific couloir bowl curvature (flat wide glacier vs deep banked red-rock halfpipe!)
  const bowlK = p.bowlK;
  const bowlY = bowlK * u * u;
  const dBowlDu = 2 * bowlK * u;

  // Rising side walls tailored per slope (0 on openWorld sky-plateau; steep canyon walls elsewhere!)
  const wallStart = endless ? 10.5 : 9.2;
  const ws = p.wallScale;
  let wallY = 0;
  let dWallDu = 0;
  if (ws > 0.001 && absU > wallStart) {
    const w = absU - wallStart;
    if (endless) {
      wallY = (0.034 * w * w + 0.00045 * w * w * w) * (0.65 + 0.35 * ws);
      dWallDu = signU * (0.068 * w + 0.00135 * w * w) * (0.65 + 0.35 * ws);
    } else {
      wallY = (0.055 * w * w + 0.0011 * w * w * w) * ws;
      dWallDu = signU * (0.11 * w + 0.0033 * w * w) * ws;
    }
  }

  // Outer banking tilt synced to curvature
  const bankTilt = p.openWorld ? 0 : Math.max(-0.08, Math.min(0.08, c.ddx * 1.15));
  const bankY = bankTilt * u * Math.exp(-(u * u) / 260);
  const dBankDu = bankTilt * (1 - (2 * u * u) / 260) * Math.exp(-(u * u) / 260);

  // Slope-specific sculpted side-ridge undulation (disabled on openWorld sky-plateau!)
  let ridgeY = 0;
  let dRidgeDu = 0;
  let dRidgeDs = 0;
  const ridgeIn = endless ? 25.5 : 13.0;
  const ridgeOut = endless ? 38.0 : 26.0;
  const wallMask = p.openWorld || p.ridgeAmp <= 0.001 ? 0 : smoothstep(ridgeIn, ridgeOut, absU);
  if (wallMask > 0) {
    const ra = p.ridgeAmp;
    const ra2 = ra * 0.5;
    const rw = Math.sin(0.085 * s + (signU > 0 ? 0.5 : 2.1)) * ra + Math.cos(0.145 * s + absU * 0.08) * ra2;
    const drwDs =
      Math.cos(0.085 * s + (signU > 0 ? 0.5 : 2.1)) * ra * 0.085 -
      Math.sin(0.145 * s + absU * 0.08) * ra2 * 0.145;
    const span = ridgeOut - ridgeIn;
    const tW = Math.max(0, Math.min(1, (absU - ridgeIn) / span));
    const dMaskDu = absU < ridgeOut ? signU * (6 * tW * (1 - tW)) / span : 0;
    ridgeY = wallMask * rw;
    dRidgeDu = dMaskDu * rw + wallMask * (-Math.sin(0.145 * s + absU * 0.08) * ra2 * 0.08 * signU);
    dRidgeDs = wallMask * drwDs;
  }

  const dLatDu = dBowlDu + dWallDu + dBankDu + dRidgeDu;
  const dhdx = dLatDu;
  const dhds = dBaseDs + dRollersDs + dRidgeDs - dLatDu * c.dx;

  // In Endless mode, side walls are fast groomed snow all the way up the mountain flanks!
  const powder = endless
    ? smoothstep(ENDLESS_PACKED_INNER, ENDLESS_PACKED_OUTER, absU)
    : powderMaskFromU(u);
  res.y = baseSlope + rollers + bowlY + wallY + bankY + ridgeY;
  res.dhdx = dhdx;
  res.dhds = dhds;
  res.d2hds2 = ddRollersDs2;
  res.cx = c.x;
  res.dcx = c.dx;
  res.u = u;
  res.powder = powder;
  res.mu = frictionMu(powder);
  res.wallBlend = wallMask;
  return res;
}

export interface RockItem {
  x: number;
  s: number;
  y: number;
  radius: number;
  height: number;
  rotY: number;
  side: number;
}

export interface TreeItem {
  x: number;
  s: number;
  y: number;
  scale: number;
  rotY: number;
  tint: number;
  /** True when tree stands close enough to the run to act as a real obstacle! */
  isObstacle?: boolean;
}

export interface StakeItem {
  x: number;
  s: number;
  y: number;
  tiltX: number;
  side: number;
  isInnerApex: boolean;
}

export interface KickerItem {
  id: number;
  x: number; // x at takeoff lip
  xStart?: number; // optional entry x so long Big-Air kickers track the couloir cleanly!
  sStart: number; // downhill entry point
  length: number; // ramp run-up length (~10..26 m)
  width: number; // full width (~5.8..12.0 m)
  height: number; // lip height above base snow (~1.8..8.6 m)
  yBase: number; // terrain y at lip
  heading: number; // local couloir tangent
}

export interface LogItem {
  id: number;
  x: number;
  s: number;
  y: number;
  length: number; // ~4.2..5.8 m fallen pine trunk
  radius: number; // ~0.34..0.44 m
  yaw: number; // orientation across partial chute
}

export interface BoostPickupItem {
  id: number;
  x: number;
  s: number;
  y: number;
  collected?: boolean;
}

export interface JumpCrystalItem {
  id: number;
  kickerIdx: number; // 0 = small, 1 = big, 2 = mega
  x: number;
  s: number;
  y: number;
  tier: 0 | 1 | 2; // 0 = cyan (+150), 1 = magenta (+250), 2 = peak gold (+400)
  points: number;
  collected?: boolean;
}

export interface KickerSample {
  onRamp: boolean;
  liftY: number; // vertical elevation above base terrain
  slopeDs: number; // extra dy/ds launch slope on ramp
  tLong: number; // 0 (entry) .. 1 (lip)
  kickerId: number;
}

/**
 * Evaluates smooth parabolic snow kicker elevation at (x, s).
 * Clean convex entry -> curved upward lip -> crisp drop-off at tLong = 1!
 */
export function sampleKickers(kickers: KickerItem[], x: number, s: number): KickerSample {
  for (let i = 0; i < kickers.length; i++) {
    const k = kickers[i];
    if (s < k.sStart || s > k.sStart + k.length) continue;
    const t = (s - k.sStart) / k.length; // 0..1
    const kxAtS = k.xStart !== undefined ? k.xStart + (k.x - k.xStart) * t : k.x;
    const dx = Math.abs(x - kxAtS);
    const halfW = k.width * 0.5;
    if (dx > halfW + 0.55) continue;

    // Soft lateral shoulder bevel over outer 0.85 m so riding off the side feels smooth
    const latMask = 1 - smoothstep(halfW - 0.55, halfW + 0.55, dx);
    if (latMask <= 0.001) continue;

    // Smooth parabolic launch transition: h(t) = height * t^1.85
    const curve = Math.pow(t, 1.85);
    const dCurveDt = 1.85 * Math.pow(Math.max(0.02, t), 0.85);
    return {
      onRamp: true,
      liftY: k.height * curve * latMask,
      slopeDs: (k.height * dCurveDt * latMask) / k.length,
      tLong: t,
      kickerId: k.id,
    };
  }
  return { onRamp: false, liftY: 0, slopeDs: 0, tLong: 0, kickerId: -1 };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TrackProps {
  rocks: RockItem[];
  trees: TreeItem[];
  stakes: StakeItem[];
  kickers: KickerItem[];
  logs: LogItem[];
  /** On-slope boulder obstacles (separate from Race exploit-scan rocks so Race tests stay intact!) */
  obstacleRocks: RockItem[];
  /** Collectible Nitro Boost pickups (Endless, Bot Chase & Jumps modes) */
  boostPickups: BoostPickupItem[];
  /** Mid-air floating crystal arcs for Big-Air Jumps mode */
  crystals?: JumpCrystalItem[];
}

/**
 * Generates clean, sterile Race props for the 720 m Couloir Time-Trial:
 * pure unobstructed S-trajectory marked by guide stakes + distant ridge pines
 * (no kickers, logs, on-slope trees, or trackside rocks).
 */
export function generateTrackProps(p: SeedParams): TrackProps {
  const rng = mulberry32(p.rockSalt * 7919 + p.seed * 131);
  const rocks: RockItem[] = [];
  const trees: TreeItem[] = [];
  const stakes: StakeItem[] = [];
  const kickers: KickerItem[] = [];
  const logs: LogItem[] = [];
  const obstacleRocks: RockItem[] = [];

  // 1) Paired route guide stakes every 14 m marking the clean S-couloir trajectory
  for (let s = 14; s < TRACK_LENGTH - 10; s += 14) {
    const c = centerAt(p, s);
    const isApex = Math.abs(c.ddx) > 0.008;
    const innerSide = c.ddx > 0 ? 1 : -1;
    for (const side of [-1, 1]) {
      const u = side * (PACKED_INNER + 1.05);
      const x = c.x + u;
      const sample = sampleTerrain(p, x, s);
      stakes.push({
        x,
        s,
        y: sample.y,
        tiltX: side * -0.1,
        side,
        isInnerApex: isApex && side === innerSide,
      });
    }
  }

  // 2) Distant canyon ridge forest tailored to biome density (treeless Arctic glacier -> lush Sakura Fuji!)
  if (p.treeDensity > 0.01) {
    const stepBase = 11 / Math.max(0.25, p.treeDensity);
    const keepProb = Math.min(0.95, 0.8 * Math.min(1.15, p.treeDensity));
    for (let s = START_BUFFER + 6; s < TRACK_LENGTH + END_BUFFER - 10; s += stepBase + rng() * (stepBase * 0.75)) {
      const c = centerAt(p, s);
      for (const side of [-1, 1]) {
        if (rng() > keepProb) continue;
        const u = p.openWorld ? side * (36.0 + rng() * 78.0) : side * (13.8 + rng() * 20.5);
        const x = c.x + u;
        const sample = sampleTerrain(p, x, s);
        trees.push({
          x,
          s,
          y: sample.y,
          scale: 0.72 + rng() * 0.95,
          rotY: rng() * Math.PI * 2,
          tint: rng(),
        });
      }
    }
  }

  return { rocks, trees, stakes, kickers, logs, obstacleRocks, boostPickups: [], crystals: [] };
}

/**
 * Generates the dedicated Straight Open-World Big-Air "Трамплины" course (1240 m):
 * - Dead-straight wide panoramic mountain runway with ZERO canyon walls blocking the horizon
 *   so all 3 gigantic ramps are visible stretching into the distance right from the start!
 * - 3 monumental escalating ramps (Big 5.2m -> Giant 9.5m -> Mega 16.5m) for 100–320+ m flights!
 * - 30 floating 3D glowing crystals arranged along the exact Newtonian flight parabolas!
 * - Turbo Boost orbs on EVERY run-up (plus player starts with 70% Turbo already loaded!)
 */
export function generateJumpsProps(p: SeedParams): TrackProps {
  const rng = mulberry32(p.rockSalt * 7919 + p.seed * 131 + 77);
  const rocks: RockItem[] = [];
  const trees: TreeItem[] = [];
  const stakes: StakeItem[] = [];
  const kickers: KickerItem[] = [];
  const logs: LogItem[] = [];
  const obstacleRocks: RockItem[] = [];
  const boostPickups: BoostPickupItem[] = [];
  const crystals: JumpCrystalItem[] = [];

  // 1) Wide-spaced STARPETS competition flags framing the straight ski-flying runway (u = ±15.5 m)
  for (let s = 22; s < JUMPS_TRACK_LENGTH - 18; s += 26) {
    for (const side of [-1, 1]) {
      const x = side * 15.5;
      const sample = sampleTerrain(p, x, s, undefined, false, JUMPS_TRACK_LENGTH, true);
      stakes.push({
        x,
        s,
        y: sample.y,
        tiltX: side * -0.06,
        side,
        isInnerApex: false,
      });
    }
  }

  // 2) Sparse scenic far-flank trees pushed wide out (u = ±42..125 m) so open world sightlines stay unobstructed!
  if (p.treeDensity > 0.01) {
    const stepBase = 24 / Math.max(0.3, p.treeDensity);
    const keepProb = Math.min(0.85, 0.55 * p.treeDensity);
    for (let s = START_BUFFER + 12; s < JUMPS_TRACK_LENGTH + END_BUFFER; s += stepBase + rng() * 14) {
      for (const side of [-1, 1]) {
        if (rng() > keepProb) continue;
        const x = side * (42 + rng() * 82);
        const sample = sampleTerrain(p, x, s, undefined, false, JUMPS_TRACK_LENGTH, true);
        trees.push({
          x,
          s,
          y: sample.y,
          scale: 0.9 + rng() * 1.15,
          rotY: rng() * Math.PI * 2,
          tint: rng(),
        });
      }
    }
  }

  // 3) Three MONUMENTAL straight-line mega-ramps with generous landing + turbo run-up between every ramp!
  const rampSpecs = [
    { sStart: 125, length: 18, width: 16.0, height: 3.8, crystalCount: 8, nomSpeed: 46 },
    { sStart: 420, length: 26, width: 18.0, height: 8.4, crystalCount: 10, nomSpeed: 50 },
    { sStart: 825, length: 38, width: 22.0, height: 16.5, crystalCount: 12, nomSpeed: 53 },
  ];

  let crystalId = 1;
  const gAir = 12.2 * 0.72; // soaring ski-flying gravity matching sim.ts!

  for (let idx = 0; idx < rampSpecs.length; idx++) {
    const spec = rampSpecs[idx];
    const sLip = spec.sStart + spec.length;
    const lipSample = sampleTerrain(p, 0, sLip, undefined, false, JUMPS_TRACK_LENGTH, true);

    kickers.push({
      id: idx + 1,
      x: 0,
      xStart: 0,
      sStart: spec.sStart,
      length: spec.length,
      width: spec.width,
      height: spec.height,
      yBase: lipSample.y,
      heading: 0,
    });

    // Pair of blazing orange/gold STARPETS Apex flags right beside each mega-ramp takeoff lip!
    for (const side of [-1, 1]) {
      const fx = side * (spec.width * 0.5 + 1.8);
      const fs = sampleTerrain(p, fx, sLip, undefined, false, JUMPS_TRACK_LENGTH, true);
      stakes.push({
        x: fx,
        s: sLip,
        y: fs.y,
        tiltX: side * -0.12,
        side,
        isInnerApex: true,
      });
    }

    // Exact Newtonian 3D parabolic crystal ribbon matching sim.ts launchVy & Turbo speed!
    const slopeDs = (1.85 * spec.height) / spec.length;
    const vsNom = spec.nomSpeed;
    const launchVyNom = Math.min(34.0, Math.max(10.0, vsNom * Math.max(0.32, slopeDs) * 0.58 + 5.2));
    const yLipWorld = lipSample.y + spec.height;
    const vyLipWorld = vsNom * lipSample.dhds + launchVyNom;
    const tFlightNom = (launchVyNom + Math.sqrt(launchVyNom * launchVyNom + 2 * gAir * spec.height)) / gAir;

    for (let j = 0; j < spec.crystalCount; j++) {
      const frac = 0.14 + (j / Math.max(1, spec.crystalCount - 1)) * 0.72;
      const t = frac * tFlightNom;
      const sC = sLip + vsNom * t;
      // Subtle horizontal wave (±1.4 m) so steering in mid-air feels fun & rewarding!
      const xC = Math.sin(frac * Math.PI * 2 + idx * 1.4) * (idx === 0 ? 0.6 : 1.4);
      const surf = sampleTerrain(p, xC, sC, undefined, false, JUMPS_TRACK_LENGTH, true);
      const yParabolic = yLipWorld + vyLipWorld * t - 0.5 * gAir * t * t;
      const yC = Math.max(surf.y + 2.5, yParabolic);

      const isPeak = frac >= 0.34 && frac <= 0.62;
      const isMid = frac >= 0.22 && frac <= 0.74;
      const tier: 0 | 1 | 2 = isPeak ? 2 : isMid ? 1 : 0;
      const points = tier === 2 ? 400 : tier === 1 ? 250 : 150;

      crystals.push({
        id: crystalId++,
        kickerIdx: idx,
        x: xC,
        s: sC,
        y: yC,
        tier,
        points,
        collected: false,
      });
    }
  }

  // 4) Run-up Nitro Boost orbs before EVERY SINGLE RAMP (#1, #2, #3) — plus player starts with 75% Turbo loaded!
  const boostPositions = [70, 355, 745];
  for (let b = 0; b < boostPositions.length; b++) {
    const bs = boostPositions[b];
    const smp = sampleTerrain(p, 0, bs, undefined, false, JUMPS_TRACK_LENGTH, true);
    boostPickups.push({
      id: 900 + b + 1,
      x: 0,
      s: bs,
      y: smp.y + 1.1,
      collected: false,
    });
  }

  return { rocks, trees, stakes, kickers, logs, obstacleRocks, boostPickups, crystals };
}

/**
 * Generates one deterministic 180 m chunk of Endless Freeride terrain props
 * (kickers, fallen timber logs, on-slope trees & boulders, ridge forests, stakes).
 * Difficulty scales smoothly with chunkIdx while always preserving a clean carving line!
 */
export function generateEndlessChunk(p: SeedParams, chunkIdx: number): TrackProps {
  const sMin = chunkIdx * ENDLESS_CHUNK_LEN;
  const sMax = sMin + ENDLESS_CHUNK_LEN;
  const rng = mulberry32((p.rockSalt * 7919 + p.seed * 131 + chunkIdx * 104729) >>> 0);

  const rocks: RockItem[] = [];
  const trees: TreeItem[] = [];
  const stakes: StakeItem[] = [];
  const kickers: KickerItem[] = [];
  const logs: LogItem[] = [];
  const obstacleRocks: RockItem[] = [];
  const boostPickups: BoostPickupItem[] = [];

  const difficulty = Math.min(1, chunkIdx / 12);

  // 1) Wide boundary stakes lining the outer playable canyon edge in Endless free-ride
  const stakeStart = Math.max(15, Math.ceil(sMin / 15) * 15);
  for (let s = stakeStart; s < sMax; s += 18) {
    const c = centerAt(p, s, true);
    const isApex = Math.abs(c.ddx) > 0.008;
    const innerSide = c.ddx > 0 ? 1 : -1;
    for (const side of [-1, 1]) {
      const u = side * 21.5;
      const x = c.x + u;
      const smp = sampleTerrain(p, x, s, undefined, true);
      stakes.push({
        x,
        s,
        y: smp.y,
        tiltX: side * -0.1,
        side,
        isInnerApex: isApex && side === innerSide,
      });
    }
  }

  // 2) Ridge forest kept cleanly outside rideable side-banks (respects biome treeDensity!)
  if (p.treeDensity > 0.01) {
    const stepBase = 11 / Math.max(0.25, p.treeDensity);
    const keepProb = Math.min(0.95, 0.82 * Math.min(1.15, p.treeDensity));
    for (let s = Math.max(START_BUFFER + 6, sMin); s < sMax; s += stepBase + rng() * (stepBase * 0.7)) {
      const c = centerAt(p, s, true);
      for (const side of [-1, 1]) {
        if (rng() > keepProb) continue;
        const u = side * (24.5 + rng() * 16.5);
        const x = c.x + u;
        const smp = sampleTerrain(p, x, s, undefined, true);
        trees.push({
          x,
          s,
          y: smp.y,
          scale: 0.74 + rng() * 0.95,
          rotY: rng() * Math.PI * 2,
          tint: rng(),
        });
      }
    }
  }

  // 3) Far-outer canyon framing boulders (kept outside rideable banks so walls stay fast & clean!)
  for (let s = Math.max(46, sMin + 10); s < sMax; s += 26 + rng() * 14) {
    const c = centerAt(p, s, true);
    const side = rng() < 0.5 ? -1 : 1;
    const uOut = side * (23.0 + rng() * 11.0);
    const xOut = c.x + uOut;
    const smp = sampleTerrain(p, xOut, s, undefined, true);
    rocks.push({
      x: xOut,
      s,
      y: smp.y,
      radius: 1.15 + rng() * 1.1,
      height: 1.0 + rng() * 1.5,
      rotY: rng() * Math.PI * 2,
      side,
    });
  }

  // 4) Three freeride snow kickers per 180 m chunk: 2 main-line + 1 side-bank hip kicker on the mountain flank!
  const kickerDefs: Array<{ s: number; uOff: number; side: number; hBonus: number }> = [
    { s: sMin + 46 + rng() * 16, uOff: 0.8 + rng() * 3.0, side: chunkIdx % 2 === 0 ? -1 : 1, hBonus: 0 },
    { s: sMin + 104 + rng() * 16, uOff: 9.5 + rng() * 4.5, side: chunkIdx % 2 === 0 ? 1 : -1, hBonus: 0.35 }, // Side-wall hip kicker!
    { s: sMin + 150 + rng() * 14, uOff: 1.0 + rng() * 3.2, side: chunkIdx % 2 === 0 ? 1 : -1, hBonus: 0.15 },
  ];
  let kLocal = 0;
  for (const kd of kickerDefs) {
    if (kd.s < 52) continue;
    const c = centerAt(p, kd.s + 6, true);
    const kx = c.x + kd.side * kd.uOff;
    const len = 10.5 + rng() * 3.5;
    const width = 5.8 + rng() * 1.6;
    const height = 2.0 + rng() * 0.8 + difficulty * 0.3 + kd.hBonus;
    const lipSample = sampleTerrain(p, kx, kd.s + len, undefined, true);
    kickers.push({
      id: chunkIdx * 10 + kLocal + 1,
      x: kx,
      sStart: kd.s,
      length: len,
      width,
      height,
      yBase: lipSample.y,
      heading: Math.atan(c.dx),
    });
    kLocal++;
  }

  // 5) On-slope freeride obstacles (trees, boulders, fallen logs — always keeping >= 5.5 m clean passage!)
  const obsSpacing = 44 - difficulty * 12; // 44 m -> 32 m as you go deeper
  let obsIdx = 0;
  for (let s = Math.max(48, sMin + 24); s < sMax - 12; s += obsSpacing + rng() * 14) {
    // Keep landing zones right after kickers clear (sStart - 6 .. sStart + length + 24)
    const nearKicker = kickers.some((k) => s > k.sStart - 8 && s < k.sStart + k.length + 26);
    if (nearKicker) continue;

    const c = centerAt(p, s, true);
    const side = obsIdx % 2 === 0 ? 1 : -1;
    const roll = rng();
    if (roll < 0.38) {
      // Fallen timber log (jump over with Space or carve around!)
      const lx = c.x + side * (1.2 + rng() * 2.6);
      const smp = sampleTerrain(p, lx, s, undefined, true);
      logs.push({
        id: chunkIdx * 100 + obsIdx + 1,
        x: lx,
        s,
        y: smp.y,
        length: 4.0 + rng() * 1.4,
        radius: 0.36 + rng() * 0.07,
        yaw: (rng() - 0.5) * 0.45,
      });
    } else if (roll < 0.72 && p.treeDensity > 0.05) {
      // Lone biome tree in the couloir (swaps to glacier boulder on treeless Arctic icefield!)
      const tx = c.x + side * (2.2 + rng() * 3.0);
      const smp = sampleTerrain(p, tx, s, undefined, true);
      trees.push({
        x: tx,
        s,
        y: smp.y,
        scale: 0.82 + rng() * 0.38,
        rotY: rng() * Math.PI * 2,
        tint: rng(),
        isObstacle: true,
      });
    } else {
      // On-slope boulder hazard
      const rx = c.x + side * (1.8 + rng() * 3.2);
      const smp = sampleTerrain(p, rx, s, undefined, true);
      obstacleRocks.push({
        x: rx,
        s,
        y: smp.y,
        radius: 1.0 + rng() * 0.48,
        height: 0.95 + rng() * 0.65,
        rotY: rng() * Math.PI * 2,
        side,
      });
    }
    obsIdx++;
  }

  // 6) Collectible Nitro Boost orbs (3 per 180 m chunk; early pickup at 26 m!)
  const boostOffsets = chunkIdx === 0 ? [26, 84, 146] : [32 + rng() * 18, 92 + rng() * 18, 150 + rng() * 16];
  for (let b = 0; b < boostOffsets.length; b++) {
    const bs = sMin + boostOffsets[b];
    const bc = centerAt(p, bs, true);
    const bu = (rng() * 2 - 1) * 12.5;
    const bx = bc.x + bu;
    const bsmp = sampleTerrain(p, bx, bs, undefined, true);
    boostPickups.push({
      id: chunkIdx * 10 + b + 1,
      x: bx,
      s: bs,
      y: bsmp.y + 1.05,
      collected: false,
    });
  }

  return { rocks, trees, stakes, kickers, logs, obstacleRocks, boostPickups };
}
