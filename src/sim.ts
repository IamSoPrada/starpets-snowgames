/**
 * Pure deterministic physics engine (fixed dt = 1/120 s) shared between
 * browser runtime and headless Node exploit-scanner tests.
 *
 * Supports both:
 * - Audited 720 m Race mode (default options -> 100% deterministic parity with exploit-scan & URL ghosts)
 * - Freeride Kickers, Ollie, Air Tricks (Spins, Frontflip/Backflip, Indy Grab),
 *   On-Slope Obstacles (Fallen Logs, Trees, Boulders), and Infinite Endless mode!
 */

import {
  ENDLESS_WALL_HARD_X,
  TRACK_LENGTH,
  WALL_HARD_X,
  sampleKickers,
  sampleTerrain,
  type BoostPickupItem,
  type JumpCrystalItem,
  type KickerItem,
  type LogItem,
  type RockItem,
  type SeedParams,
  type TerrainSample,
  type TreeItem,
} from './terrain.ts';

export const FIXED_DT = 1 / 120;
export const GRAVITY = 12.2; // punchy alpine gravity feel (brisk visceral drop-in & speed!)
export const INITIAL_SPEED = 13.5; // m/s (~49 km/h drop-in)
export const MAX_SPEED = 44.0; // m/s (~158 km/h top carved speed)
export const MAX_BOOST_SPEED = 54.0; // m/s (~194 km/h blazing Shift Nitro top speed!)
export const MAX_BANK = 0.96; // rad (~55 deg smooth freeride edge angle)
export const MAX_HEADING = 1.0; // rad (~57 deg relative to downhill)
export const SIDECUT_RADIUS = 12.4; // m — fluid big-mountain freeride sidecut for clean sweeping carves
export const GRIP_PACKED = 2.08; // max lateral grip in g's on groomed couloir (holds S-bends cleanly)
export const GRIP_POWDER = 1.26; // max lateral grip in g's in soft deep powder
export const AERO_STAND = 0.00178;
export const AERO_CARVE = 0.00138;
export const PUMP_GAIN = 0.62; // strong honest compression pump on roller troughs in clean carve

export type InputDir = -1 | 0 | 1; // -1 = left (A), 0 = neutral, +1 = right (D)

export interface SimStepOptions {
  endless?: boolean;
  jumpsMode?: boolean;
  trackLength?: number;
  vehicle?: 'snowboard' | 'skis' | 'bobsled';
  kickers?: KickerItem[];
  logs?: LogItem[];
  obstacleRocks?: RockItem[];
  obstacleTrees?: TreeItem[];
  boostPickups?: BoostPickupItem[];
  crystals?: JumpCrystalItem[];
  /** Shift held: activates Nitro Boost when boostFuel > 0! */
  boostHeld?: boolean;
  /** Space held/pressed: Ollie on snow, Indy Grab in mid-air! */
  jumpHeld?: boolean;
  jumpJustPressed?: boolean;
  /** W (+1 frontflip) / S (-1 backflip) while airborne */
  flipInput?: -1 | 0 | 1;
}

export interface SimState {
  time: number;
  finished: boolean;
  finishTime: number;
  s: number;
  x: number;
  y: number;
  vy: number;
  speed: number;
  accel: number; // smoothed longitudinal acceleration (m/s^2) for camera lag & body tuck
  heading: number; // rad: - = left (-x), + = right (+x)
  headingVel: number; // rad/s smoothed yaw angular velocity (fluid turn inertia)
  bank: number; // rad (edge angle θ relative to snow)
  bankVel: number; // rad/s
  turnRadius: number; // physical R_turn = R_sc * cos(θ) (m, Infinity when flat)
  latG: number; // lateral centripetal load in g's
  slipFactor: number; // 0 = pure razor carve, 1 = controlled skid / washout
  slipAngle: number; // rad visual board kickout during washout
  carveEnergy: number; // stored flex energy in loaded carve -> released as slingshot on edge switch!
  edgeSwitchPop: number; // 0..1 snappy unweighting impulse when flipping edges A<->D
  tuckAmount: number; // 0..1 aerodynamic speed tuck when accelerating straight on packed snow
  airborne: boolean;
  airHeight: number;
  carveFlow: number; // 0..1 smooth indicator for spray
  chatter: number; // 0..1 roughness from deep powder / skid / rock graze / wall
  powderRatio: number; // current powder mask [0..1]
  mu: number; // current friction coeff
  powderTime: number;
  rockHits: number;
  rockCooldown: number;
  lastRockHitTime: number;
  groundY: number;
  groundSlopeX: number;
  groundSlopeS: number;

  // --- Kickers, Tricks & Scoring ---
  onKicker: boolean;
  kickerSlopeDs: number;
  ollieCooldown: number;
  airSpin: number; // current visual air yaw rad
  airFlip: number; // current visual air pitch rad (+ = frontflip, - = backflip)
  airSpinTotal: number; // cumulative signed spin rad in current jump
  airFlipTotal: number; // cumulative signed flip rad in current jump
  airTime: number;
  airPeakHeight: number;
  airGrabTime: number;
  grabAmount: number; // 0..1 smooth grab pose blend
  trickScore: number;
  comboCount: number;
  bestAirHeight: number;
  lastTrickId: number;
  lastTrickLabel: string;
  lastTrickPoints: number;
  lastTrickClean: boolean;
  lastPassedLogId: number;
  // --- Collectible Nitro Boost (Shift) ---
  boostFuel: number; // 0..100
  boostActive: boolean;
  boostVisual: number; // 0..1 smooth visual intensity for FOV / speed-lines / snow jet
  boostPickupCount: number; // increments whenever player collects a boost orb
  // --- Big-Air Jumps Mode (3 Kickers Flight Distance & Air Crystals) ---
  jumpActive: boolean;
  jumpStartS: number;
  currentJumpDist: number;
  lastJumpDist: number;
  bestJumpDist: number;
  totalJumpDist: number;
  jumpsLanded: number;
  lastJumpId: number;
  crystalsCollected: number;
  crystalScore: number;
  lastCrystalId: number;
  lastCrystalX: number;
  lastCrystalY: number;
  lastCrystalZ: number;
  lastCrystalTier: 0 | 1 | 2;
  lastCrystalPoints: number;

  _prevBankSign: number;
  _prevKickerSlope: number;
  _prevOnKicker: boolean;
  _sample: TerrainSample;
}

export function createSimState(params: SeedParams): SimState {
  const sample = sampleTerrain(params, 0, 0);
  return {
    time: 0,
    finished: false,
    finishTime: 0,
    s: 0,
    x: 0,
    y: sample.y,
    vy: 0,
    speed: INITIAL_SPEED,
    accel: 0,
    heading: 0,
    headingVel: 0,
    bank: 0,
    bankVel: 0,
    turnRadius: Infinity,
    latG: 0,
    slipFactor: 0,
    slipAngle: 0,
    carveEnergy: 0,
    edgeSwitchPop: 0,
    tuckAmount: 0,
    airborne: false,
    airHeight: 0,
    carveFlow: 0,
    chatter: 0,
    powderRatio: sample.powder,
    mu: sample.mu,
    powderTime: 0,
    rockHits: 0,
    rockCooldown: 0,
    lastRockHitTime: -10,
    groundY: sample.y,
    groundSlopeX: sample.dhdx,
    groundSlopeS: sample.dhds,
    onKicker: false,
    kickerSlopeDs: 0,
    ollieCooldown: 0,
    airSpin: 0,
    airFlip: 0,
    airSpinTotal: 0,
    airFlipTotal: 0,
    airTime: 0,
    airPeakHeight: 0,
    airGrabTime: 0,
    grabAmount: 0,
    trickScore: 0,
    comboCount: 0,
    bestAirHeight: 0,
    lastTrickId: 0,
    lastTrickLabel: '',
    lastTrickPoints: 0,
    lastTrickClean: true,
    lastPassedLogId: -1,
    boostFuel: 0,
    boostActive: false,
    boostVisual: 0,
    boostPickupCount: 0,
    jumpActive: false,
    jumpStartS: 0,
    currentJumpDist: 0,
    lastJumpDist: 0,
    bestJumpDist: 0,
    totalJumpDist: 0,
    jumpsLanded: 0,
    lastJumpId: 0,
    crystalsCollected: 0,
    crystalScore: 0,
    lastCrystalId: 0,
    lastCrystalX: 0,
    lastCrystalY: 0,
    lastCrystalZ: 0,
    lastCrystalTier: 0,
    lastCrystalPoints: 0,
    _prevBankSign: 0,
    _prevKickerSlope: 0,
    _prevOnKicker: false,
    _sample: sample,
  };
}

export function resetSimState(
  state: SimState,
  params: SeedParams,
  endless = false,
  jumpsMode = false,
  trackLen = TRACK_LENGTH,
): void {
  const sample = sampleTerrain(params, 0, 0, state._sample, endless, trackLen, jumpsMode);
  state.time = 0;
  state.finished = false;
  state.finishTime = 0;
  state.s = 0;
  state.x = 0;
  state.y = sample.y;
  state.vy = 0;
  state.speed = INITIAL_SPEED;
  state.accel = 0;
  state.heading = 0;
  state.headingVel = 0;
  state.bank = 0;
  state.bankVel = 0;
  state.turnRadius = Infinity;
  state.latG = 0;
  state.slipFactor = 0;
  state.slipAngle = 0;
  state.carveEnergy = 0;
  state.edgeSwitchPop = 0;
  state.tuckAmount = 0;
  state.airborne = false;
  state.airHeight = 0;
  state.carveFlow = 0;
  state.chatter = 0;
  state.powderRatio = sample.powder;
  state.mu = sample.mu;
  state.powderTime = 0;
  state.rockHits = 0;
  state.rockCooldown = 0;
  state.lastRockHitTime = -10;
  state.groundY = sample.y;
  state.groundSlopeX = sample.dhdx;
  state.groundSlopeS = sample.dhds;
  state.onKicker = false;
  state.kickerSlopeDs = 0;
  state.ollieCooldown = 0;
  state.airSpin = 0;
  state.airFlip = 0;
  state.airSpinTotal = 0;
  state.airFlipTotal = 0;
  state.airTime = 0;
  state.airPeakHeight = 0;
  state.airGrabTime = 0;
  state.grabAmount = 0;
  state.trickScore = 0;
  state.comboCount = 0;
  state.bestAirHeight = 0;
  state.lastTrickId = 0;
  state.lastTrickLabel = '';
  state.lastTrickPoints = 0;
  state.lastTrickClean = true;
  state.lastPassedLogId = -1;
  state.boostFuel = jumpsMode ? 75 : 0; // Jumps mode starts with Turbo READY for Ramp #1!
  state.boostActive = false;
  state.boostVisual = 0;
  state.boostPickupCount = 0;
  state.jumpActive = false;
  state.jumpStartS = 0;
  state.currentJumpDist = 0;
  state.lastJumpDist = 0;
  state.bestJumpDist = 0;
  state.totalJumpDist = 0;
  state.jumpsLanded = 0;
  state.lastJumpId = 0;
  state.crystalsCollected = 0;
  state.crystalScore = 0;
  state.lastCrystalId = 0;
  state.lastCrystalX = 0;
  state.lastCrystalY = 0;
  state.lastCrystalZ = 0;
  state.lastCrystalTier = 0;
  state.lastCrystalPoints = 0;
  state._prevBankSign = 0;
  state._prevKickerSlope = 0;
  state._prevOnKicker = false;
}

function wrapAngleRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function evaluateAirLanding(state: SimState): void {
  const spinDegRaw = Math.abs(state.airSpinTotal) * (180 / Math.PI);
  const flipCount = Math.round(Math.abs(state.airFlipTotal) / (Math.PI * 2));
  const spinHalfTurns = Math.round(spinDegRaw / 180);
  const spinDeg = spinHalfTurns * 180;
  const didGrab = state.airGrabTime >= 0.2;
  const bigAir = state.airPeakHeight >= 2.2;

  // Check how cleanly the rider aligned before touching down (allow switch 180° landings!)
  const spinMod180 = Math.abs(wrapAngleRad(state.airSpin * 2)) * 0.5; // 0..pi/2 distance from straight/switch
  const flipErr = Math.abs(wrapAngleRad(state.airFlip)); // 0..pi distance from upright

  const didAnyTrick = spinDeg >= 180 || flipCount >= 1 || didGrab || bigAir;
  if (didAnyTrick) {
    const clean = spinMod180 < 0.78 && flipErr < 0.88;
    if (clean) {
      const parts: string[] = [];
      let pts = 0;
      if (flipCount >= 1) {
        const flipName = state.airFlipTotal < 0 ? 'BACKFLIP' : 'FRONTFLIP';
        parts.push(flipCount > 1 ? `${flipCount}x ${flipName}` : flipName);
        pts += flipCount * 550;
      }
      if (spinDeg >= 180) {
        const dir = state.airSpinTotal >= 0 ? 'FS' : 'BS';
        parts.push(`${dir} ${spinDeg}°`);
        pts += spinHalfTurns * 175 + Math.max(0, spinHalfTurns - 1) * 90;
      }
      if (didGrab) {
        parts.push('INDY GRAB');
        pts += 220;
      }
      if (bigAir && parts.length === 0) {
        parts.push(`BIG AIR ${state.airPeakHeight.toFixed(1)}м`);
        pts += Math.round(state.airPeakHeight * 65);
      } else if (bigAir) {
        pts += Math.round(state.airPeakHeight * 35);
      }

      state.comboCount += 1;
      const mult = Math.min(4, 1 + (state.comboCount - 1) * 0.5);
      const totalPts = Math.round((pts * mult) / 10) * 10;
      state.trickScore += totalPts;
      state.bestAirHeight = Math.max(state.bestAirHeight, state.airPeakHeight);
      state.speed = Math.min(MAX_SPEED, state.speed + 2.1); // buttery stomp speed pop!
      const comboSuffix = state.comboCount > 1 ? ` ×${mult.toFixed(1)}` : '';
      state.lastTrickLabel = `${parts.join(' + ')}${comboSuffix}`;
      state.lastTrickPoints = totalPts;
      state.lastTrickClean = true;
      state.lastTrickId += 1;
    } else {
      // Sketchy landing: scrub speed + snow impact, reset combo (keeps flowing without harsh game-over)
      state.speed = Math.max(7.5, state.speed * 0.72);
      state.chatter = 1.0;
      state.comboCount = 0;
      state.lastTrickLabel = 'ГРЯЗНОЕ ПРИЗЕМЛЕНИЕ';
      state.lastTrickPoints = 0;
      state.lastTrickClean = false;
      state.lastTrickId += 1;
    }
  } else if (state.airPeakHeight > state.bestAirHeight) {
    state.bestAirHeight = state.airPeakHeight;
  }

  state.airSpin = 0;
  state.airFlip = 0;
  state.airSpinTotal = 0;
  state.airFlipTotal = 0;
  state.airTime = 0;
  state.airPeakHeight = 0;
  state.airGrabTime = 0;
}

/**
 * Advances simulation by one fixed step dt (default FIXED_DT = 1/120 s).
 */
export function stepSim(
  state: SimState,
  params: SeedParams,
  rocks: RockItem[],
  input: InputDir,
  dt: number = FIXED_DT,
  opts?: SimStepOptions,
): void {
  const endless = Boolean(opts?.endless);
  const jumpsMode = Boolean(opts?.jumpsMode);
  const trackLen = opts?.trackLength ?? TRACK_LENGTH;
  const vehicle = opts?.vehicle ?? 'snowboard';
  const isSkis = vehicle === 'skis';
  const isBobsled = vehicle === 'bobsled';
  const kickers = opts?.kickers;
  const logs = opts?.logs;
  const obstacleRocks = opts?.obstacleRocks;
  const obstacleTrees = opts?.obstacleTrees;
  const boostPickups = opts?.boostPickups;
  const crystals = opts?.crystals;
  const boostHeld = Boolean(opts?.boostHeld);
  const jumpHeld = Boolean(opts?.jumpHeld);
  const jumpJustPressed = Boolean(opts?.jumpJustPressed);
  const flipInput = opts?.flipInput ?? 0;

  if (state.finished) {
    // Smooth coasting past finish arch
    state.speed = Math.max(0, state.speed - 4.2 * dt);
    const sample = sampleTerrain(params, state.x, state.s, state._sample, endless, trackLen, jumpsMode);
    state.s += Math.cos(state.heading) * state.speed * dt;
    state.x += Math.sin(state.heading) * state.speed * dt;
    state.bank *= Math.exp(-5 * dt);
    state.headingVel *= Math.exp(-6 * dt);
    state.heading *= Math.exp(-2.5 * dt);
    state.y = sample.y;
    state.groundY = sample.y;
    state.groundSlopeX = sample.dhdx;
    state.groundSlopeS = sample.dhds;
    state.airborne = false;
    state.airHeight = 0;
    state.grabAmount *= Math.exp(-8 * dt);
    state.chatter *= Math.exp(-4 * dt);
    state.carveFlow *= Math.exp(-3 * dt);
    return;
  }

  const prevS = state.s;
  const prevTime = state.time;

  if (state.ollieCooldown > 0) {
    state.ollieCooldown = Math.max(0, state.ollieCooldown - dt);
  }

  // Smooth critically-damped 2nd-order bank controller (nimble skis, fluid snowboard, weighty aerodynamic bobsled!)
  const targetBank = input * MAX_BANK;
  const reversingEdge = input !== 0 && input * state.bank < -0.05;
  const vehOmegaMul = isSkis ? 1.16 : isBobsled ? 0.78 : 1.0;
  const omega = (input !== 0 ? (reversingEdge ? 11.4 : 9.8) : 7.4) * vehOmegaMul;
  const zeta = 1.0;
  const accBank = omega * omega * (targetBank - state.bank) - 2 * zeta * omega * state.bankVel;
  state.bankVel += accBank * dt;
  state.bank += state.bankVel * dt;
  if (state.bank > MAX_BANK) {
    state.bank = MAX_BANK;
    if (state.bankVel > 0) state.bankVel = 0;
  } else if (state.bank < -MAX_BANK) {
    state.bank = -MAX_BANK;
    if (state.bankVel < 0) state.bankVel = 0;
  }

  const sample = sampleTerrain(params, state.x, state.s, state._sample, endless, trackLen, jumpsMode);
  state.groundY = sample.y;
  state.groundSlopeX = sample.dhdx;
  state.groundSlopeS = sample.dhds;
  state.powderRatio = sample.powder;
  state.mu = sample.mu;

  if (sample.powder > 0.35 && !state.airborne) {
    state.powderTime += dt;
  }

  // Physical sidecut carving equation: R_turn = R_sc * cos(edgeAngle) with progressive edge engagement & yaw inertia
  const absBank = Math.abs(state.bank);
  const bankSign = state.bank >= 0 ? 1 : -1;
  const sinH_pre = Math.sin(state.heading);
  const cosH_pre = Math.cos(state.heading);
  const norm = Math.sqrt(1 + sample.dhdx * sample.dhdx + sample.dhds * sample.dhds);
  const normalCos = 1 / norm;

  if (!state.airborne) {
    // Progressive smooth ramp: extra gentle micro-adjustments at shallow tilt, full rail bite in deep carves
    const tEng = Math.max(0, Math.min(1, (absBank - 0.025) / 0.36));
    const smoothEng = tEng * tEng * (3 - 2 * tEng);
    const engage = Math.pow(smoothEng, 1.35);

    // Continuous fall-line self-centering blend (zero discontinuity when releasing A/D!)
    const fallLineWeight = input === 0 ? 1 - Math.min(1, absBank / 0.35) : 0;
    const fallLinePull = -0.3 * sinH_pre * fallLineWeight;

    let targetHeadingVel = fallLinePull;
    if (engage > 0.001) {
      const rBase = SIDECUT_RADIUS * (isBobsled ? 1.15 : isSkis ? 0.94 : 1.0);
      const rTurn = rBase * Math.max(0.42, Math.cos(absBank));
      state.turnRadius = rTurn / Math.max(0.14, engage);
      const omegaCarve = (state.speed / state.turnRadius) * bankSign;
      const aLatDemand = (state.speed * state.speed) / state.turnRadius;
      const gripMul = isSkis ? 1.08 : isBobsled ? 1.05 : 1.0;
      const gripG = (GRIP_PACKED + (GRIP_POWDER - GRIP_PACKED) * sample.powder) * gripMul;
      const aGrip = GRAVITY * gripG * normalCos;

      const ratio = aLatDemand / Math.max(0.1, aGrip);
      const slipTarget = ratio <= 1.0 ? 0 : Math.min(1, (ratio - 1.0) / 1.5);
      state.slipFactor += (slipTarget - state.slipFactor) * Math.min(1, 8.0 * dt);

      const omegaCap = (aGrip / Math.max(6.2, state.speed)) * bankSign;
      const omegaEff =
        Math.abs(omegaCarve) <= Math.abs(omegaCap)
          ? omegaCarve
          : omegaCap * (1 + 0.13 * state.slipFactor);
      const actualLat = Math.abs(omegaEff) * state.speed;
      state.latG = (actualLat / GRAVITY) * bankSign;

      const targetSlipAngle = bankSign * state.slipFactor * 0.22 * Math.min(1, state.speed / 22);
      state.slipAngle += (targetSlipAngle - state.slipAngle) * Math.min(1, 9.0 * dt);

      targetHeadingVel = omegaEff + fallLinePull;
    } else {
      state.turnRadius = Infinity;
      state.latG *= Math.exp(-8 * dt);
      state.slipFactor *= Math.exp(-7.5 * dt);
      state.slipAngle *= Math.exp(-9 * dt);
    }

    // Smooth yaw-rate inertia so arcs roll in and release organically without abrupt kinks or boat lag
    state.headingVel += (targetHeadingVel - state.headingVel) * Math.min(1, 15.5 * dt);
    state.heading += state.headingVel * dt;
    state.grabAmount *= Math.exp(-14 * dt);
  } else {
    state.turnRadius = Infinity;
    state.latG = 0;
    state.slipFactor *= Math.exp(-5 * dt);
    state.slipAngle *= Math.exp(-6 * dt);
    // In straight Jumps mode, spinning A/D tricks in mid-air won't twist your landing trajectory off the runway!
    const airYawTarget = jumpsMode ? -0.45 * state.heading : 0.22 * state.bank;
    state.headingVel += (airYawTarget - state.headingVel) * Math.min(1, 6.0 * dt);
    state.heading += state.headingVel * dt;

    // --- Airborne Tricks: Spins (A/D), Flips (W/S), Indy Grab (Space) ---
    state.airTime += dt;
    if (state.airHeight > state.airPeakHeight) state.airPeakHeight = state.airHeight;

    // Only activate full trick rotations when genuinely airborne (> 0.55 m or after kicker launch)
    const canTrick = state.airPeakHeight > 0.55 || state.airTime > 0.12;
    if (canTrick && input !== 0) {
      const spinRate = (jumpHeld ? 8.3 : 7.0) * -input; // tucked grab spins faster like real physics!
      state.airSpin += spinRate * dt;
      state.airSpinTotal += spinRate * dt;
    } else if (state.airHeight < 1.6 && state.vy < 0) {
      // Subtle magnetic landing alignment to nearest 180 deg when not actively spinning
      const targetSpin = Math.round(state.airSpin / Math.PI) * Math.PI;
      state.airSpin += (targetSpin - state.airSpin) * Math.min(1, 6.5 * dt);
    }

    if (canTrick && flipInput !== 0) {
      const flipRate = (jumpHeld ? 7.6 : 6.4) * flipInput;
      state.airFlip += flipRate * dt;
      state.airFlipTotal += flipRate * dt;
    } else if (state.airHeight < 1.8 && state.vy < 0) {
      const targetFlip = Math.round(state.airFlip / (Math.PI * 2)) * (Math.PI * 2);
      state.airFlip += (targetFlip - state.airFlip) * Math.min(1, 6.0 * dt);
    }

    const grabTarget = canTrick && jumpHeld ? 1.0 : 0.0;
    state.grabAmount += (grabTarget - state.grabAmount) * Math.min(1, 13.0 * dt);
    if (grabTarget > 0.5) {
      state.airGrabTime += dt;
    }
  }

  if (state.heading > MAX_HEADING) {
    state.heading = MAX_HEADING;
    if (state.headingVel > 0) state.headingVel = 0;
  } else if (state.heading < -MAX_HEADING) {
    state.heading = -MAX_HEADING;
    if (state.headingVel < 0) state.headingVel = 0;
  }

  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);

  // Compute slope acceleration along heading vector (bobsled has Olympic ice-runner speed & low aero drag!)
  const slopeAlong = (-sample.dhds * cosH - sample.dhdx * sinH) / norm;
  const vehAeroMul = isBobsled ? 0.72 : isSkis ? 0.93 : 1.0;
  const aeroK =
    (AERO_STAND + (AERO_CARVE - AERO_STAND) * Math.min(1, absBank / 0.55) * (1 - sample.powder)) * vehAeroMul;

  let accel = 0;
  if (!state.airborne) {
    if (absBank > 0.34 && sample.powder < 0.38 && state.slipFactor < 0.45) {
      state.carveEnergy = Math.min(1.0, state.carveEnergy + 0.95 * dt);
    } else {
      state.carveEnergy = Math.max(0, state.carveEnergy - 1.6 * dt);
    }

    const curSign = absBank > 0.22 ? bankSign : 0;
    let slingshotAccel = 0;
    if (state._prevBankSign !== 0 && curSign !== state._prevBankSign && state.carveEnergy > 0.32) {
      slingshotAccel = state.carveEnergy * 18.0;
      state.edgeSwitchPop = Math.min(1.0, 0.45 + state.carveEnergy * 0.55);
      state.carveEnergy = 0;
    }
    if (curSign !== 0) state._prevBankSign = curSign;
    state.edgeSwitchPop *= Math.exp(-7.5 * dt);

    const skidScrub = state.slipFactor * (0.012 + 0.02 * sample.powder);
    const effMu = sample.mu * (isBobsled ? 0.78 : isSkis ? 0.96 : 1.0);
    accel =
      GRAVITY * (slopeAlong - (effMu + skidScrub) * normalCos) -
      aeroK * state.speed * state.speed +
      slingshotAccel;

    if (sample.d2hds2 > 0.006 && sample.powder < 0.4 && absBank > 0.16) {
      accel += PUMP_GAIN * sample.d2hds2 * state.speed * Math.min(1, absBank / 0.55);
    }
  } else {
    state.edgeSwitchPop *= Math.exp(-5.0 * dt);
    accel = -aeroK * state.speed * state.speed * (jumpsMode ? 0.45 : 0.85);
  }
  void cosH_pre;

  const prevSpeed = state.speed;
  // Shift Nitro Afterburner thrust when player has collected boost fuel!
  const canBoost = boostHeld && state.boostFuel > 0.25;
  state.boostActive = canBoost;
  if (canBoost) {
    state.boostFuel = Math.max(0, state.boostFuel - (jumpsMode ? 20.0 : 24.0) * dt);
    accel += state.airborne ? (jumpsMode ? 8.5 : 6.5) : (jumpsMode ? 22.0 : 18.5);
  }
  state.boostVisual += ((canBoost ? 1 : 0) - state.boostVisual) * Math.min(1, 10.0 * dt);

  const vehTopAdd = isBobsled ? 6.8 : isSkis ? 2.2 : 0;
  const topSpeed = (jumpsMode ? MAX_SPEED + 4.5 : MAX_SPEED) + vehTopAdd;
  const topBoost = (jumpsMode ? MAX_BOOST_SPEED + 4.5 : MAX_BOOST_SPEED) + vehTopAdd * 0.75;
  const speedCap = canBoost || state.boostVisual > 0.15 ? topBoost : topSpeed;
  state.speed = Math.max(4.5, Math.min(speedCap, state.speed + accel * dt));
  // Smooth aerodynamic bleed back down to normal topSpeed after releasing Shift
  if (!canBoost && state.speed > topSpeed) {
    state.speed = Math.max(topSpeed, state.speed - (jumpsMode ? 5.5 : 9.5) * dt);
  }
  const instAccel = (state.speed - prevSpeed) / dt;
  state.accel += (instAccel - state.accel) * Math.min(1, 7.5 * dt);

  const tuckTarget =
    !state.airborne && sample.powder < 0.35 && absBank < 0.28
      ? Math.max(0, Math.min(1, (state.speed - 14) / 18))
      : 0;
  state.tuckAmount += (tuckTarget - state.tuckAmount) * Math.min(1, 5.5 * dt);

  // Integrate horizontal position (plus subtle mid-air crystal-line steering in Jumps mode!)
  const vx = sinH * state.speed + (jumpsMode && state.airborne ? state.bank * 4.8 : 0);
  const vs = cosH * state.speed;
  state.x += vx * dt;
  state.s += vs * dt;

  // Evaluate next snow surface + sculpted snow kickers!
  const next = sampleTerrain(params, state.x, state.s, state._sample, endless, trackLen, jumpsMode);
  const kick = kickers && kickers.length > 0 ? sampleKickers(kickers, state.x, state.s) : null;
  const surfY = next.y + (kick?.liftY ?? 0);
  const effDhds = next.dhds + (kick?.slopeDs ?? 0);
  const groundVy = vs * effDhds + vx * next.dhdx;

  if (!state.airborne) {
    // Check kicker lip departure -> MONUMENTAL SKI-FLYING LAUNCH!
    if (state._prevOnKicker && (!kick || !kick.onRamp)) {
      const popExtra = jumpHeld || jumpJustPressed ? (jumpsMode ? 3.2 : 2.85) : 0;
      const launchVy = jumpsMode
        ? Math.min(34.0, Math.max(10.0, vs * Math.max(0.32, state._prevKickerSlope) * 0.58 + 3.2 + popExtra))
        : Math.min(11.2, Math.max(5.6, vs * Math.max(0.24, state._prevKickerSlope) + 2.2 + popExtra));
      state.vy = vs * next.dhds + launchVy;
      state.airborne = true;
      state.airHeight = Math.max(0.18, state.y - next.y);
      state.onKicker = false;
      state.kickerSlopeDs = 0;
      state.edgeSwitchPop = 1.0;
      if (jumpsMode) {
        state.jumpActive = true;
        state.jumpStartS = state.s;
        state.currentJumpDist = 0;
      }
    } else if (jumpJustPressed && state.ollieCooldown <= 0) {
      // Crisp Rider Ollie (skis pop snappy, heavy bobsled hops slightly lower!)
      const extraKicker = kick?.onRamp ? 2.4 : 0;
      const bankPop = endless && Math.abs(next.u) > 9.5 ? Math.min(3.2, (Math.abs(next.u) - 9.5) * 0.28) : 0;
      const baseOllie = isBobsled ? 3.5 : isSkis ? 5.4 : 5.1;
      state.y = surfY + 0.08;
      state.vy = groundVy + baseOllie + extraKicker + bankPop;
      state.airborne = true;
      state.airHeight = 0.08;
      state.ollieCooldown = 0.36;
      state.edgeSwitchPop = 0.9;
    } else {
      state.y = surfY;
      state.vy = groundVy;
      state.onKicker = Boolean(kick?.onRamp);
      state.kickerSlopeDs = kick?.slopeDs ?? 0;

      // Launch naturally into short clean air over sharper convex roller crests at brisk speed
      if (!state.onKicker && !jumpsMode && next.d2hds2 < -0.055 && state.speed > 17.5 && next.powder < 0.55) {
        const crestLift = Math.min(3.1, (state.speed - 16.5) * 0.22 * (absBank > 0.12 ? 1.15 : 0.8));
        state.vy = groundVy + crestLift;
        state.airborne = true;
        state.airHeight = 0.04;
      }
    }
  } else {
    state.onKicker = false;
    state.kickerSlopeDs = 0;
    const airG = jumpsMode ? GRAVITY * 0.72 : GRAVITY * 1.15;
    state.vy -= airG * dt;
    state.y += state.vy * dt;
    if (state.jumpActive) {
      state.currentJumpDist = Math.max(0, state.s - state.jumpStartS);
    }
    if (state.y <= surfY) {
      state.y = surfY;
      state.vy = groundVy;
      state.airborne = false;
      state.airHeight = 0;
      if (state.jumpActive) {
        const dist = Math.max(0, state.s - state.jumpStartS);
        state.jumpActive = false;
        state.currentJumpDist = 0;
        if (dist >= 8) {
          state.lastJumpDist = dist;
          state.totalJumpDist += dist;
          state.bestJumpDist = Math.max(state.bestJumpDist, dist);
          state.jumpsLanded += 1;
          state.lastJumpId += 1;
          state.trickScore += Math.round(dist * 12);
        }
      }
      evaluateAirLanding(state);
    } else {
      state.airHeight = state.y - surfY;
    }
  }

  state._prevOnKicker = state.onKicker;
  state._prevKickerSlope = state.kickerSlopeDs;

  // Soft outer boundaries (wide open 52 m in Jumps, 27.5 m halfpipe in Endless, 18.8 m in Race)
  const uNow = state.x - next.cx;
  const wallLimit = jumpsMode ? 52.0 : endless ? ENDLESS_WALL_HARD_X : WALL_HARD_X;
  if (Math.abs(uNow) > wallLimit) {
    const sign = uNow > 0 ? 1 : -1;
    state.x = next.cx + sign * wallLimit;
    const wallHeading = Math.atan(next.dcx);
    if (sign * (state.heading - wallHeading) > 0) {
      state.heading = wallHeading - sign * (endless ? 0.14 : 0.06);
      state.headingVel *= 0.25;
    }
    state.speed = Math.max(6.2, state.speed * (1 - (endless ? 0.35 : 1.1) * dt));
    state.chatter = Math.min(1, state.chatter + (endless ? 1.5 : 4.5) * dt);
  }

  // Helper to apply obstacle collision knockback
  const applyObstacleHit = (pushSign: number, pushDist: number, speedKeep: number) => {
    state.speed = Math.max(6.0, state.speed * speedKeep);
    state.x += pushSign * pushDist;
    state.heading = Math.max(-MAX_HEADING, Math.min(MAX_HEADING, state.heading + pushSign * 0.3));
    state.chatter = 1.0;
    state.carveFlow *= 0.2;
    state.comboCount = 0;
    state.rockHits += 1;
    state.rockCooldown = 0.45;
    state.lastRockHitTime = state.time;
  };

  // Boulder / Tree / Fallen Log collision & LOG GAP bonus checks
  if (state.rockCooldown > 0) {
    state.rockCooldown = Math.max(0, state.rockCooldown - dt);
  } else {
    let hit = false;
    // 1) Base track rocks
    if (state.airHeight < 1.05) {
      for (let i = 0; i < rocks.length; i++) {
        const rock = rocks[i];
        const ds = rock.s - state.s;
        if (ds > 4 || ds < -4) continue;
        const dx = state.x - rock.x;
        const distSq = dx * dx + ds * ds;
        const hitR = rock.radius * 0.78 + 0.42;
        if (distSq < hitR * hitR) {
          applyObstacleHit(dx >= 0 ? 1 : -1, hitR - Math.sqrt(Math.max(0.001, distSq)) + 0.35, 0.64);
          hit = true;
          break;
        }
      }
    }

    // 2) On-slope obstacle boulders
    if (!hit && obstacleRocks && state.airHeight < 1.15) {
      for (let i = 0; i < obstacleRocks.length; i++) {
        const rock = obstacleRocks[i];
        const ds = rock.s - state.s;
        if (ds > 4 || ds < -4) continue;
        const dx = state.x - rock.x;
        const distSq = dx * dx + ds * ds;
        const hitR = rock.radius * 0.78 + 0.42;
        if (distSq < hitR * hitR) {
          applyObstacleHit(dx >= 0 ? 1 : -1, hitR - Math.sqrt(Math.max(0.001, distSq)) + 0.35, 0.6);
          hit = true;
          break;
        }
      }
    }

    // 3) On-slope snowy pine tree trunks (tall obstacle -> need to carve around!)
    if (!hit && obstacleTrees && state.airHeight < 4.0) {
      for (let i = 0; i < obstacleTrees.length; i++) {
        const tr = obstacleTrees[i];
        if (!tr.isObstacle) continue;
        const ds = tr.s - state.s;
        if (ds > 3.5 || ds < -3.5) continue;
        const dx = state.x - tr.x;
        const distSq = dx * dx + ds * ds;
        const hitR = 0.68 * tr.scale + 0.38;
        if (distSq < hitR * hitR) {
          applyObstacleHit(dx >= 0 ? 1 : -1, hitR - Math.sqrt(Math.max(0.001, distSq)) + 0.45, 0.56);
          hit = true;
          break;
        }
      }
    }

    // 4) Fallen alpine logs (carve around OR Ollie cleanly over for +150 LOG GAP bonus!)
    if (!hit && logs) {
      for (let i = 0; i < logs.length; i++) {
        const lg = logs[i];
        const ds = state.s - lg.s;
        if (ds > 2.2 || ds < -2.2) continue;
        const dx = state.x - lg.x;
        // Rotate into log local space (length along X, thickness along S)
        const cosY = Math.cos(lg.yaw);
        const sinY = Math.sin(lg.yaw);
        const along = dx * cosY - ds * sinY;
        const across = dx * sinY + ds * cosY;
        if (Math.abs(along) < lg.length * 0.5 + 0.25 && Math.abs(across) < lg.radius + 0.45) {
          if (state.airHeight >= lg.radius * 1.9 + 0.1) {
            if (state.lastPassedLogId !== lg.id) {
              state.lastPassedLogId = lg.id;
              state.comboCount += 1;
              const pts = 150;
              state.trickScore += pts;
              state.lastTrickLabel = 'LOG GAP!';
              state.lastTrickPoints = pts;
              state.lastTrickClean = true;
              state.lastTrickId += 1;
            }
          } else {
            applyObstacleHit(along >= 0 ? 1 : -1, 0.55, 0.66);
            // Tiny stumble hop over the log so rider never snags permanently
            state.vy = groundVy + 2.2;
            state.airborne = true;
            state.airHeight = 0.12;
          }
          break;
        }
      }
    }
  }

  // Collectible Nitro Boost pickup check (generous radius so grabbing at 140 km/h feels crisp!)
  if (boostPickups) {
    for (let i = 0; i < boostPickups.length; i++) {
      const bp = boostPickups[i];
      if (bp.collected) continue;
      const ds = bp.s - state.s;
      if (ds > 3.6 || ds < -3.6) continue;
      const dx = bp.x - state.x;
      const dy = bp.y - (state.y + 0.9);
      if (dx * dx + ds * ds < 3.0 * 3.0 && Math.abs(dy) < 3.2) {
        bp.collected = true;
        state.boostFuel = Math.min(100, state.boostFuel + 50);
        state.boostPickupCount += 1;
        break;
      }
    }
  }

  // Collectible floating 3D Air Crystals (Big-Air Jumps mode!)
  if (crystals) {
    const riderMidY = state.y + 1.0;
    for (let i = 0; i < crystals.length; i++) {
      const cr = crystals[i];
      if (cr.collected) continue;
      const ds = cr.s - state.s;
      if (ds > 4.2 || ds < -4.2) continue;
      const dx = cr.x - state.x;
      const dy = cr.y - riderMidY;
      if (dx * dx + ds * ds + dy * dy < 5.2 * 5.2) {
        cr.collected = true;
        state.crystalsCollected += 1;
        state.crystalScore += cr.points;
        state.lastCrystalId += 1;
        state.lastCrystalX = cr.x;
        state.lastCrystalY = cr.y;
        state.lastCrystalZ = -cr.s;
        state.lastCrystalTier = cr.tier;
        state.lastCrystalPoints = cr.points;
      }
    }
  }

  // Diegetic spray & chatter signals
  const cleanCarveTarget =
    !state.airborne && next.powder < 0.35
      ? Math.min(1, absBank / 0.52) * Math.min(1, state.speed / 16) * (1 - state.slipFactor * 0.35)
      : state.airborne
        ? 0.92
        : 0;
  state.carveFlow += (cleanCarveTarget - state.carveFlow) * Math.min(1, 7.5 * dt);

  const chatterTarget = !state.airborne
    ? Math.min(1, next.powder * Math.min(1, state.speed / 14) + state.slipFactor * 0.58)
    : 0;
  state.chatter += (chatterTarget - state.chatter) * Math.min(1, 6.5 * dt);

  state.groundY = surfY;
  state.groundSlopeX = next.dhdx;
  state.groundSlopeS = effDhds;
  state.powderRatio = next.powder;
  state.mu = next.mu;
  state.time += dt;

  // Interpolated finish line crossing (Race & Jumps modes!)
  if (!endless && state.s >= trackLen) {
    const frac = (trackLen - prevS) / Math.max(1e-6, state.s - prevS);
    state.finished = true;
    state.finishTime = prevTime + frac * dt;
    state.time = state.finishTime;
    // If still flying across the finish line, bank the flight distance!
    if (state.jumpActive) {
      const dist = Math.max(0, state.s - state.jumpStartS);
      state.jumpActive = false;
      state.currentJumpDist = 0;
      if (dist >= 8) {
        state.lastJumpDist = dist;
        state.totalJumpDist += dist;
        state.bestJumpDist = Math.max(state.bestJumpDist, dist);
        state.jumpsLanded += 1;
        state.lastJumpId += 1;
        state.trickScore += Math.round(dist * 12);
      }
    }
  }
}
