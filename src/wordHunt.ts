/**
 * STARPETS SNOWGAMES — Subway-Surfers-style 3D Word Hunt Mission for Free-Ride (Endless) mode!
 *
 * - Spawns genuine 3D extruded bevelled glowing rotating letters ("STARPETS SNOWGAMES")
 *   both along carving lines/halfpipe banks AND high in mid-air over kicker jump arcs!
 * - Includes an orbiting neon halo ring, dynamic local glow light, and a vertical jump beacon
 *   under mid-air letters so players can spot them 140 m ahead and launch off ramps to snag them.
 */

import {
  AdditiveBlending,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PointLight,
  Shape,
  TorusGeometry,
} from 'three';
import type { SimState } from './sim.ts';
import { centerAt, sampleTerrain, type KickerItem, type SeedParams } from './terrain.ts';

export const WORD_HUNT_WORDS = ['STARPETS', 'SNOWGAMES'] as const;
export const WORD_HUNT_LETTERS = (WORD_HUNT_WORDS[0] + WORD_HUNT_WORDS[1]).split('');
export const WORD_HUNT_TOTAL = WORD_HUNT_LETTERS.length; // 17 letters
export const FIRST_WORD_LEN = WORD_HUNT_WORDS[0].length; // 8 (STARPETS = Gold, SNOWGAMES = Ice Cyan!)

export interface ActiveLetterItem {
  uid: number;
  index: number; // 0..16 in STARPETSSNOWGAMES
  char: string;
  wordIdx: 0 | 1; // 0 = STARPETS (gold), 1 = SNOWGAMES (cyan)
  x: number;
  s: number;
  y: number;
  groundY: number;
  isAir: boolean; // true when floating high over a kicker or Ollie arc
}

export interface WordHuntState {
  active: boolean;
  collectedMask: boolean[]; // length 17
  collectedCount: number;
  completedRounds: number;
  nextIndex: number; // next target letter index 0..16
  spawned: ActiveLetterItem | null;
  spawnCounter: number;
  bonusScore: number;
}

export interface WordHuntStepEvent {
  collectedChar: string | null;
  collectedIndex: number;
  isAirGrab: boolean;
  pointsAwarded: number;
  missionCompleted: boolean;
  completedRoundNum: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}

export function createWordHuntState(): WordHuntState {
  return {
    active: false,
    collectedMask: new Array<boolean>(WORD_HUNT_TOTAL).fill(false),
    collectedCount: 0,
    completedRounds: 0,
    nextIndex: 0,
    spawned: null,
    spawnCounter: 0,
    bonusScore: 0,
  };
}

export function resetWordHuntState(st: WordHuntState, active: boolean): void {
  st.active = active;
  for (let i = 0; i < WORD_HUNT_TOTAL; i++) st.collectedMask[i] = false;
  st.collectedCount = 0;
  st.completedRounds = 0;
  st.nextIndex = 0;
  st.spawned = null;
  st.spawnCounter = 0;
  st.bonusScore = 0;
}

function spawnNextLetter(
  st: WordHuntState,
  sim: SimState,
  params: SeedParams,
  kickers: KickerItem[],
): void {
  const idx = st.nextIndex % WORD_HUNT_TOTAL;
  const char = WORD_HUNT_LETTERS[idx];
  const wordIdx: 0 | 1 = idx < FIRST_WORD_LEN ? 0 : 1;
  st.spawnCounter += 1;

  // Alternate exciting placements: ~55% high in the air over upcoming kickers,
  // ~25% crisp Ollie-height jump letters, ~20% sweeping carving / halfpipe wall letters!
  const wantKickerAir = st.spawnCounter % 2 === 0 || st.spawnCounter % 5 === 1;
  let chosenKicker: KickerItem | null = null;
  if (wantKickerAir && kickers.length > 0) {
    let bestDist = Infinity;
    for (let i = 0; i < kickers.length; i++) {
      const k = kickers[i];
      const lipS = k.sStart + k.length;
      const ahead = lipS - sim.s;
      if (ahead >= 44 && ahead <= 175 && ahead < bestDist) {
        bestDist = ahead;
        chosenKicker = k;
      }
    }
  }

  let x = 0;
  let s = 0;
  let y = 0;
  let groundY = 0;
  let isAir = false;

  if (chosenKicker) {
    // Float right in the sweet spot of the kicker's parabolic mid-air jump trajectory!
    const airCarry = 7.5 + (st.spawnCounter % 3) * 1.4;
    s = chosenKicker.sStart + chosenKicker.length + airCarry;
    x = chosenKicker.x + Math.sin(chosenKicker.heading) * (airCarry * 0.45);
    const smp = sampleTerrain(params, x, s, undefined, true);
    groundY = smp.y;
    y = groundY + chosenKicker.height + 2.35 + (st.spawnCounter % 2) * 0.55;
    isAir = true;
  } else {
    // Place 72..102 m ahead along a sweeping carving line or side-bank!
    const ahead = st.spawnCounter === 1 ? 58 : 74 + ((st.spawnCounter * 19) % 28);
    s = sim.s + ahead;
    const c = centerAt(params, s, true);
    const side = st.spawnCounter % 2 === 0 ? 1 : -1;
    const onBank = st.spawnCounter % 3 === 0;
    const uOff = onBank ? side * (9.5 + (st.spawnCounter % 4) * 1.6) : side * (1.5 + (st.spawnCounter % 4) * 1.8);
    x = c.x + uOff;
    const smp = sampleTerrain(params, x, s, undefined, true);
    groundY = smp.y;
    // Half of ground-line letters float at crisp Ollie height (2.2 m) so you can pop Space to grab!
    const isOllieAir = st.spawnCounter % 3 === 2;
    y = groundY + (isOllieAir ? 2.25 : 1.35);
    isAir = isOllieAir;
  }

  st.spawned = {
    uid: st.spawnCounter,
    index: idx,
    char,
    wordIdx,
    x,
    s,
    y,
    groundY,
    isAir,
  };
}

export function stepWordHunt(
  st: WordHuntState,
  sim: SimState,
  params: SeedParams,
  kickers: KickerItem[],
): WordHuntStepEvent | null {
  if (!st.active) return null;

  // Ensure the next needed letter is always spawned ahead (re-spawn further ahead if missed!)
  if (!st.spawned || sim.s > st.spawned.s + 16) {
    spawnNextLetter(st, sim, params, kickers);
  }

  const item = st.spawned;
  if (!item) return null;

  const ds = item.s - sim.s;
  if (ds > 4.2 || ds < -4.2) return null;

  const dx = item.x - sim.x;
  const riderCenterY = sim.y + 1.05;
  const dy = item.y - riderCenterY;

  // Generous 3D magnetic hitbox so grabbing mid-air during a backflip/360 feels joyful & crisp!
  const hitR = item.isAir ? 3.8 : 3.2;
  const hitY = item.isAir ? 3.5 : 2.6;
  if (dx * dx + ds * ds > hitR * hitR || Math.abs(dy) > hitY) {
    return null;
  }

  // COLLECTED!
  const collectedChar = item.char;
  const collectedIndex = item.index;
  const isAirGrab = item.isAir || sim.airborne;
  const worldX = item.x;
  const worldY = item.y;
  const worldZ = -item.s;

  st.collectedMask[collectedIndex] = true;
  st.collectedCount += 1;
  st.nextIndex += 1;
  st.spawned = null;

  let pointsAwarded = isAirGrab ? 600 : 350;
  let missionCompleted = false;

  // Reward Nitro Boost juice on every letter grabbed!
  sim.boostFuel = Math.min(100, sim.boostFuel + 24);

  if (st.collectedCount >= WORD_HUNT_TOTAL) {
    missionCompleted = true;
    st.completedRounds += 1;
    pointsAwarded += 5000;
    sim.boostFuel = 100;
    // Start a fresh prestige loop so endless players can keep hunting!
    for (let i = 0; i < WORD_HUNT_TOTAL; i++) st.collectedMask[i] = false;
    st.collectedCount = 0;
    st.nextIndex = 0;
  }

  st.bonusScore += pointsAwarded;
  // Spawn the next letter immediately so the player sees it ahead on the slope
  spawnNextLetter(st, sim, params, kickers);

  return {
    collectedChar,
    collectedIndex,
    isAirGrab,
    pointsAwarded,
    missionCompleted,
    completedRoundNum: st.completedRounds,
    worldX,
    worldY,
    worldZ,
  };
}

// ============================================================================
// TRUE 3D EXTRUDED BEVELLED GLOWING LETTER GEOMETRIES (ALL 11 UNIQUE CHARS)
// ============================================================================

type Pt = [number, number];

interface GlyphDef {
  width: number;
  outer: Pt[];
  hole?: Pt[];
}

const GLYPHS: Record<string, GlyphDef> = {
  S: {
    width: 10,
    outer: [
      [0, 2.0], [1.8, 0], [8.2, 0], [10, 2.0], [10, 6.2], [8.2, 8.1],
      [2.7, 8.1], [2.7, 11.4], [7.5, 11.4], [7.5, 10.0], [10, 10.0],
      [10, 12.1], [8.2, 14], [1.8, 14], [0, 12.1], [0, 7.8], [1.8, 5.9],
      [7.3, 5.9], [7.3, 2.5], [2.5, 2.5], [2.5, 4.0], [0, 4.0],
    ],
  },
  T: {
    width: 10,
    outer: [
      [0, 14], [10, 14], [10, 11.3], [6.3, 11.3], [6.3, 0], [3.7, 0], [3.7, 11.3], [0, 11.3],
    ],
  },
  A: {
    width: 10,
    outer: [
      [0, 0], [2.6, 0], [3.4, 3.0], [6.6, 3.0], [7.4, 0], [10, 0], [6.5, 14], [3.5, 14],
    ],
    hole: [
      [4.0, 5.3], [6.0, 5.3], [5.0, 10.6],
    ],
  },
  R: {
    width: 10.2,
    outer: [
      [0, 0], [2.6, 0], [2.6, 5.6], [5.2, 5.6], [7.4, 0], [10.2, 0],
      [7.7, 6.0], [10, 7.7], [10, 12.1], [7.8, 14], [0, 14],
    ],
    hole: [
      [2.6, 8.0], [7.0, 8.0], [7.5, 8.7], [7.5, 10.9], [7.0, 11.6], [2.6, 11.6],
    ],
  },
  P: {
    width: 10,
    outer: [
      [0, 0], [2.6, 0], [2.6, 5.6], [7.8, 5.6], [10, 7.5], [10, 12.1], [7.8, 14], [0, 14],
    ],
    hole: [
      [2.6, 8.0], [7.0, 8.0], [7.5, 8.7], [7.5, 10.9], [7.0, 11.6], [2.6, 11.6],
    ],
  },
  E: {
    width: 10,
    outer: [
      [0, 0], [10, 0], [10, 2.5], [2.6, 2.5], [2.6, 5.8], [8.6, 5.8],
      [8.6, 8.2], [2.6, 8.2], [2.6, 11.5], [10, 11.5], [10, 14], [0, 14],
    ],
  },
  N: {
    width: 10,
    outer: [
      [0, 0], [2.5, 0], [2.5, 8.8], [7.5, 0], [10, 0],
      [10, 14], [7.5, 14], [7.5, 5.2], [2.5, 14], [0, 14],
    ],
  },
  O: {
    width: 10,
    outer: [
      [2.2, 0], [7.8, 0], [10, 2.2], [10, 11.8], [7.8, 14], [2.2, 14], [0, 11.8], [0, 2.2],
    ],
    hole: [
      [3.1, 2.5], [6.9, 2.5], [7.5, 3.2], [7.5, 10.8], [6.9, 11.5], [3.1, 11.5], [2.5, 10.8], [2.5, 3.2],
    ],
  },
  W: {
    width: 11.6,
    outer: [
      [0, 14], [2.5, 14], [3.6, 4.4], [5.1, 9.5], [6.5, 9.5],
      [8.0, 4.4], [9.1, 14], [11.6, 14], [9.5, 0], [7.0, 0],
      [5.8, 4.8], [4.6, 0], [2.1, 0],
    ],
  },
  G: {
    width: 10,
    outer: [
      [2.0, 0], [8.4, 0], [10, 1.9], [10, 7.8], [5.0, 7.8], [5.0, 5.4],
      [7.5, 5.4], [7.5, 2.5], [2.8, 2.5], [2.5, 3.2], [2.5, 10.8],
      [2.8, 11.5], [7.4, 11.5], [7.4, 9.9], [10, 9.9], [10, 12.0],
      [8.2, 14], [2.0, 14], [0, 11.9], [0, 2.1],
    ],
  },
  M: {
    width: 11.4,
    outer: [
      [0, 0], [2.4, 0], [2.4, 9.2], [4.8, 4.0], [6.6, 4.0],
      [9.0, 9.2], [9.0, 0], [11.4, 0], [11.4, 14], [8.8, 14],
      [5.7, 7.4], [2.6, 14], [0, 14],
    ],
  },
};

function createLetterGeometry(char: string): BufferGeometry {
  const def = GLYPHS[char] ?? GLYPHS.S;
  const scale = 0.118; // ~1.65 m tall bold 3D trophy letter!
  const cx = def.width * 0.5;
  const cy = 7.0;

  const shape = new Shape();
  def.outer.forEach(([px, py], i) => {
    const x = (px - cx) * scale;
    const y = (py - cy) * scale;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();

  if (def.hole) {
    const hole = new Path();
    def.hole.forEach(([px, py], i) => {
      const x = (px - cx) * scale;
      const y = (py - cy) * scale;
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    });
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.055,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.translate(0, 0, -0.17);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Manages the glowing, rotating 3D letter collectible, orbiting halo rings,
 * local snow glow light, and vertical jump beacon pillar for airborne letters!
 */
export class WordHuntVisuals {
  readonly root = new Group();

  private geoCache = new Map<string, BufferGeometry>();
  private goldFaceMat: MeshStandardMaterial;
  private goldSideMat: MeshStandardMaterial;
  private cyanFaceMat: MeshStandardMaterial;
  private cyanSideMat: MeshStandardMaterial;
  private ringGoldMat: MeshBasicMaterial;
  private ringCyanMat: MeshBasicMaterial;
  private beamGoldMat: MeshBasicMaterial;
  private beamCyanMat: MeshBasicMaterial;

  private holder = new Group();
  private letterMesh: Mesh;
  private outerRing: Mesh;
  private innerRing: Mesh;
  private beaconBeam: Mesh;
  private groundRing: Mesh;
  private glowLight: PointLight;
  private currentChar = '';
  private currentWordIdx: -1 | 0 | 1 = -1;

  constructor() {
    this.goldFaceMat = new MeshStandardMaterial({
      color: 0xfff04d,
      emissive: 0xffb800,
      emissiveIntensity: 1.25,
      roughness: 0.16,
      metalness: 0.42,
    });
    this.goldSideMat = new MeshStandardMaterial({
      color: 0xff7b00,
      emissive: 0xff5900,
      emissiveIntensity: 0.72,
      roughness: 0.24,
      metalness: 0.65,
    });
    this.cyanFaceMat = new MeshStandardMaterial({
      color: 0x6efbff,
      emissive: 0x00d5ff,
      emissiveIntensity: 1.3,
      roughness: 0.14,
      metalness: 0.42,
    });
    this.cyanSideMat = new MeshStandardMaterial({
      color: 0x157cff,
      emissive: 0x0066ff,
      emissiveIntensity: 0.75,
      roughness: 0.24,
      metalness: 0.65,
    });

    this.ringGoldMat = new MeshBasicMaterial({
      color: 0xffe44d,
      transparent: true,
      opacity: 0.78,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.ringCyanMat = new MeshBasicMaterial({
      color: 0x4df5ff,
      transparent: true,
      opacity: 0.78,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.beamGoldMat = new MeshBasicMaterial({
      color: 0xffd233,
      transparent: true,
      opacity: 0.22,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.beamCyanMat = new MeshBasicMaterial({
      color: 0x30ebff,
      transparent: true,
      opacity: 0.22,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    const initGeo = this.getGeo('S');
    this.letterMesh = new Mesh(initGeo, [this.goldFaceMat, this.goldSideMat]);
    this.letterMesh.castShadow = false;

    this.outerRing = new Mesh(new TorusGeometry(1.38, 0.055, 8, 28), this.ringGoldMat);
    this.innerRing = new Mesh(new TorusGeometry(1.12, 0.035, 8, 24), this.ringGoldMat);
    this.innerRing.rotation.x = Math.PI * 0.38;

    this.glowLight = new PointLight(0xffcb33, 8.5, 16, 1.5);
    this.holder.add(this.letterMesh, this.outerRing, this.innerRing, this.glowLight);

    // Soft glowing vertical light pillar & ground target ring for long-range visibility!
    const beamGeo = new CylinderGeometry(0.18, 0.72, 1.0, 12, 1, true);
    beamGeo.translate(0, 0.5, 0);
    this.beaconBeam = new Mesh(beamGeo, this.beamGoldMat);

    const gRingGeo = new TorusGeometry(1.45, 0.08, 6, 24);
    gRingGeo.rotateX(Math.PI * 0.5);
    this.groundRing = new Mesh(gRingGeo, this.ringGoldMat);

    this.root.add(this.holder, this.beaconBeam, this.groundRing);
    this.root.visible = false;
  }

  private getGeo(char: string): BufferGeometry {
    let g = this.geoCache.get(char);
    if (!g) {
      g = createLetterGeometry(char);
      this.geoCache.set(char, g);
    }
    return g;
  }

  update(state: WordHuntState | undefined, time: number): void {
    const item = state?.active ? state.spawned : null;
    if (!item) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;

    if (item.char !== this.currentChar) {
      this.currentChar = item.char;
      this.letterMesh.geometry = this.getGeo(item.char);
    }
    if (item.wordIdx !== this.currentWordIdx) {
      this.currentWordIdx = item.wordIdx;
      const isGold = item.wordIdx === 0;
      this.letterMesh.material = isGold
        ? [this.goldFaceMat, this.goldSideMat]
        : [this.cyanFaceMat, this.cyanSideMat];
      this.outerRing.material = isGold ? this.ringGoldMat : this.ringCyanMat;
      this.innerRing.material = isGold ? this.ringGoldMat : this.ringCyanMat;
      this.beaconBeam.material = isGold ? this.beamGoldMat : this.beamCyanMat;
      this.groundRing.material = isGold ? this.ringGoldMat : this.ringCyanMat;
      this.glowLight.color.setHex(isGold ? 0xffcb33 : 0x26e8ff);
    }

    const bob = Math.sin(time * 3.6 + item.uid) * 0.22;
    const wx = item.x;
    const wy = item.y + bob;
    const wz = -item.s;

    this.holder.position.set(wx, wy, wz);
    this.letterMesh.rotation.set(Math.sin(time * 2.1) * 0.14, time * 2.35, Math.cos(time * 1.7) * 0.08);
    this.outerRing.rotation.set(time * 1.4, time * 2.1, 0);
    this.innerRing.rotation.set(-time * 1.9, time * 1.2, time * 0.9);
    const pulse = 1 + Math.sin(time * 5.2) * 0.08;
    this.letterMesh.scale.setScalar(pulse);

    // Tall luminous jump beacon reaching from snow up through the floating 3D letter!
    const beamH = Math.max(2.5, wy - item.groundY + (item.isAir ? 3.5 : 1.4));
    this.beaconBeam.position.set(wx, item.groundY, wz);
    this.beaconBeam.scale.set(item.isAir ? 1.15 : 0.8, beamH, item.isAir ? 1.15 : 0.8);

    this.groundRing.position.set(wx, item.groundY + 0.16, wz);
    const gPulse = 0.92 + 0.18 * Math.sin(time * 4.5);
    this.groundRing.scale.setScalar(gPulse);
  }
}
