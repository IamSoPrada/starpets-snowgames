import './style.css';
import { Vector3 } from 'three';
import { SnowAudio } from './audio.ts';
import {
  WEAPON_SPECS,
  applyArmedTrickBonus,
  createCombatState,
  resetCombatState,
  stepCombat,
} from './combatSim.ts';
import {
  TraceRecorder,
  buildGhostUrl,
  decodeGhost,
  encodeGhost,
  readGhostFromHash,
  sampleGhostAtTime,
  sampleGhostTimeAtS,
  type GhostData,
} from './ghost.ts';
import { FreerideRenderer, type BiomeSeason, type CameraMode } from './renderer.ts';
import type { VehicleType } from './rider.ts';
import { FIXED_DT, createSimState, resetSimState, stepSim, type InputDir } from './sim.ts';
import { RIDER_SKINS, getSkinById, type RiderSkin } from './skins.ts';
import {
  JUMPS_TRACK_LENGTH,
  PACKED_INNER,
  SEED_PRESETS,
  TRACK_LENGTH,
  generateJumpsProps,
  generateTrackProps,
  getSeedParams,
} from './terrain.ts';
import {
  FIRST_WORD_LEN,
  WORD_HUNT_LETTERS,
  WORD_HUNT_TOTAL,
  createWordHuntState,
  resetWordHuntState,
  stepWordHunt,
} from './wordHunt.ts';

type Mode = 'title' | 'playing' | 'paused' | 'finished';
type GameMode = 'race' | 'endless' | 'combat' | 'jumps';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('game');
const hud = $('hud');
const hudTimeTag = $('hud-time-tag');
const hudTime = $('hud-time');
const hudTimeUnit = $('hud-time-unit');
const hudScoreWrap = $('hud-score-wrap');
const hudScore = $('hud-score');
const hudCrystalsWrap = $('hud-crystals-wrap');
const hudCrystals = $('hud-crystals');
const hudCrystalsTotal = $('hud-crystals-total');
const hudKoWrap = $('hud-ko-wrap');
const hudKo = $('hud-ko');
const hudHpWrap = $('hud-hp-wrap');
const hudHpFill = $('hud-hp-fill');
const hudHpNum = $('hud-hp-num');
const hudBoostWrap = $('hud-boost-wrap');
const hudBoostFill = $('hud-boost-fill');
const hudDelta = $('hud-delta');
const hudSpeedBar = $('hud-speed-bar');
const overlayGameover = $('overlay-gameover');
const goDist = $('go-dist');
const goScore = $('go-score');
const goKo = $('go-ko');
const btnGoRetry = $('btn-go-retry');
const btnGoMenu = $('btn-go-menu');
const hudSpeed = $('hud-speed');
const progressTrack = $('progress-track');
const progressFill = $('progress-fill');
const progressGhost = $('progress-ghost');
const trackZonePill = $('track-zone-pill');
const wordHuntHud = $('word-hunt-hud');
const whCount = $('wh-count');
const whLettersEl = $('wh-letters');
const trickBanner = $('trick-banner');
const trickLabel = $('trick-label');
const trickPts = $('trick-pts');
const fpsCrosshair = $('fps-crosshair');
const chHit = $('ch-hit');
const chLock = $('ch-lock');
const dangerBorder = $('danger-border');
const dangerPill = $('danger-pill');
const weaponHud = $('weapon-hud');
const weaponName = $('weapon-name');
const weaponAmmo = $('weapon-ammo');
const mobileCombatControls = document.getElementById('mobile-combat-controls');
const btnTouchJump = document.getElementById('btn-touch-jump');
const btnTouchFire = document.getElementById('btn-touch-fire');
const btnTouchDrop = document.getElementById('btn-touch-drop');
const btnTouchSteerL = document.getElementById('btn-touch-steer-l');
const btnTouchSteerR = document.getElementById('btn-touch-steer-r');
let isTouchDevice =
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0 ||
  window.matchMedia?.('(pointer: coarse)').matches === true;
const overlayLoading = document.getElementById('overlay-loading');
const loadingBarFill = document.getElementById('loading-bar-fill');
const loadingStatus = document.getElementById('loading-status');
const loadingPct = document.getElementById('loading-pct');

// Block mobile double-tap zoom & iOS Safari pinch-to-zoom without breaking button clicks!
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
for (const evt of ['gesturestart', 'gesturechange', 'gestureend'] as const) {
  document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
}
let lastTouchEndMs = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = performance.now();
    const target = e.target as HTMLElement | null;
    const isInteractive = !!target?.closest('button, label, input, a');
    if (!isInteractive && now - lastTouchEndMs <= 320) {
      e.preventDefault();
    }
    lastTouchEndMs = now;
  },
  { passive: false },
);

const btnModeRace = $('btn-mode-race');
const btnModeEndless = $('btn-mode-endless');
const btnModeCombat = $('btn-mode-combat');
const btnModeJumps = $('btn-mode-jumps');
const menuDrawer = document.getElementById('menu-drawer');
const btnDrawerTab = document.getElementById('btn-drawer-tab');
const btnDrawerClose = document.getElementById('btn-drawer-close');
function setDrawerOpen(open: boolean): void {
  if (!menuDrawer) return;
  menuDrawer.classList.toggle('open', open);
  btnDrawerTab?.setAttribute('aria-expanded', open ? 'true' : 'false');
}
btnDrawerTab?.addEventListener('click', () => {
  setDrawerOpen(!menuDrawer?.classList.contains('open'));
});
btnDrawerClose?.addEventListener('click', () => setDrawerOpen(false));
const btnSeasonWinter = $('btn-season-winter');
const btnSeasonSpring = $('btn-season-spring');
const btnSeasonSummer = $('btn-season-summer');
const btnToggleNight = $('btn-toggle-night');
const btnNightHud = $('btn-night-hud');
const nightHudLabel = $('night-hud-label');
const envActiveName = $('env-active-name');
const btnVehSnowboard = $('btn-veh-snowboard');
const btnVehSkis = $('btn-veh-skis');
const btnVehBobsled = $('btn-veh-bobsled');
const vehicleActiveName = $('vehicle-active-name');
const btnMenu = $('btn-menu');
const btnAudio = $('btn-audio');
const audioLabel = $('audio-label');
const btnCam = $('btn-cam');
const camLabel = $('cam-label');
const btnRestartTop = $('btn-restart-top');
const btnFinishMenu = $('btn-finish-menu');
const debugBox = $('debug');
const overlayStart = $('overlay-start');
const ghostBadge = $('ghost-badge');
const btnStart = $('btn-start');
const btnSeed = $('btn-seed');
const firstHint = $('first-hint');
const overlayFinish = $('overlay-finish');
const finishEyebrow = $('finish-eyebrow');
const finishTimeVal = $('finish-time-val');
const finishDelta = $('finish-delta');
const finishPb = $('finish-pb');
const finishPowder = $('finish-powder');
const btnRetry = $('btn-retry');
const btnNextSeed = $('btn-next-seed');
const btnCopyUrl = $('btn-copy-url');
const urlMeta = $('url-meta');
const touchLeft = $('touch-left');
const touchRight = $('touch-right');
const skinList = $('skin-list');
const skinActiveName = $('skin-active-name');
const inputGlb = $<HTMLInputElement>('input-glb');
const btnStance = $('btn-stance');

const debugMode = new URLSearchParams(window.location.search).has('debug');
if (debugMode) debugBox.hidden = false;

const SKIN_KEY = 'kuluar_skin_v1';
function loadSkinId(): string | null {
  try {
    return localStorage.getItem(SKIN_KEY);
  } catch {
    return null;
  }
}
function saveSkinId(id: string): void {
  try {
    localStorage.setItem(SKIN_KEY, id);
  } catch {
    // ignore private mode
  }
}

let activeSkin: RiderSkin = getSkinById(loadSkinId());
const renderer = new FreerideRenderer(canvas, activeSkin);
const audio = new SnowAudio();
const recorder = new TraceRecorder();

function renderSkinButtons(): void {
  skinList.innerHTML = '';
  skinActiveName.textContent = activeSkin.name;
  for (const skin of RIDER_SKINS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'skin-btn' + (skin.id === activeSkin.id ? ' active' : '');
    btn.title = `${skin.name} — ${skin.subtitle}`;
    btn.setAttribute('aria-label', skin.name);
    for (const hex of skin.swatch) {
      const dot = document.createElement('span');
      dot.className = 'skin-dot';
      dot.style.background = hex;
      btn.appendChild(dot);
    }
    btn.addEventListener('click', () => selectSkin(skin.id));
    skinList.appendChild(btn);
  }
}

function selectSkin(id: string): void {
  activeSkin = getSkinById(id);
  saveSkinId(activeSkin.id);
  renderer.setSkin(activeSkin);
  renderSkinButtons();
}

function cycleSkin(): void {
  const idx = RIDER_SKINS.findIndex((s) => s.id === activeSkin.id);
  const next = RIDER_SKINS[(idx + 1) % RIDER_SKINS.length];
  selectSkin(next.id);
}

let currentStance: 'regular' | 'goofy' = 'regular';
function toggleStance(): void {
  currentStance = currentStance === 'regular' ? 'goofy' : 'regular';
  renderer.setStance(currentStance);
  btnStance.textContent = currentStance === 'regular' ? 'REG' : 'GOOFY';
}

const CAM_MODES: CameraMode[] = ['chase', 'pov', 'drone'];
const CAM_LABELS: Record<CameraMode, string> = { chase: 'CHASE', pov: 'POV', drone: 'DRONE' };
let camIdx = 0;
let savedCamIdxBeforeWeapon: number | null = null;

// Biome Season (Winter / Alpine Spring / Summer Meadows) + Day/Night Atmosphere!
const SEASONS: BiomeSeason[] = ['winter', 'spring', 'summer'];
const SEASON_NAMES: Record<BiomeSeason, string> = {
  winter: 'Зима',
  spring: 'Альпийская весна',
  summer: 'Летние луга',
};
let activeSeason: BiomeSeason = 'winter';
let nightEnabled = false;

function syncEnvironment(): void {
  renderer.setEnvironment(activeSeason, nightEnabled);
  btnSeasonWinter.classList.toggle('active', activeSeason === 'winter');
  btnSeasonSpring.classList.toggle('active', activeSeason === 'spring');
  btnSeasonSummer.classList.toggle('active', activeSeason === 'summer');
  btnToggleNight.classList.toggle('active', nightEnabled);
  btnNightHud.classList.toggle('active', nightEnabled);
  nightHudLabel.textContent = nightEnabled ? 'НОЧЬ' : 'ДЕНЬ';
  envActiveName.textContent = `${SEASON_NAMES[activeSeason]} · ${nightEnabled ? 'Ночь' : 'День'}`;
}

function setSeason(s: BiomeSeason): void {
  activeSeason = s;
  syncEnvironment();
}

function cycleSeason(): void {
  const idx = SEASONS.indexOf(activeSeason);
  setSeason(SEASONS[(idx + 1) % SEASONS.length]);
}

function toggleNight(): void {
  nightEnabled = !nightEnabled;
  syncEnvironment();
}

btnSeasonWinter.addEventListener('click', () => setSeason('winter'));
btnSeasonSpring.addEventListener('click', () => setSeason('spring'));
btnSeasonSummer.addEventListener('click', () => setSeason('summer'));
btnToggleNight.addEventListener('click', () => toggleNight());
btnNightHud.addEventListener('click', () => toggleNight());
syncEnvironment();

// Selectable Winter Transport: Snowboard / Twin-Tip Skis / Olympic Monobob Bobsled!
const VEHICLES: VehicleType[] = ['snowboard', 'skis', 'bobsled'];
const VEHICLE_NAMES: Record<VehicleType, string> = {
  snowboard: 'Сноуборд · Фрирайд',
  skis: 'Лыжи · Твин-тип + палки',
  bobsled: 'Бобслей · Монобоб (+скорость)',
};
const VEHICLE_KEY = 'kuluar_vehicle_v1';
function loadVehicle(): VehicleType {
  try {
    const v = localStorage.getItem(VEHICLE_KEY);
    if (v === 'snowboard' || v === 'skis' || v === 'bobsled') return v;
  } catch {
    // ignore private mode
  }
  return 'snowboard';
}
let activeVehicle: VehicleType = loadVehicle();

function syncVehicle(): void {
  renderer.setVehicle(activeVehicle);
  btnVehSnowboard.classList.toggle('active', activeVehicle === 'snowboard');
  btnVehSkis.classList.toggle('active', activeVehicle === 'skis');
  btnVehBobsled.classList.toggle('active', activeVehicle === 'bobsled');
  vehicleActiveName.textContent = VEHICLE_NAMES[activeVehicle];
  btnStance.hidden = activeVehicle !== 'snowboard';
  try {
    localStorage.setItem(VEHICLE_KEY, activeVehicle);
  } catch {
    // ignore
  }
}

function setVehicle(v: VehicleType): void {
  activeVehicle = v;
  syncVehicle();
}

function cycleVehicle(): void {
  const idx = VEHICLES.indexOf(activeVehicle);
  setVehicle(VEHICLES[(idx + 1) % VEHICLES.length]);
}

btnVehSnowboard.addEventListener('click', () => setVehicle('snowboard'));
btnVehSkis.addEventListener('click', () => setVehicle('skis'));
btnVehBobsled.addEventListener('click', () => setVehicle('bobsled'));
syncVehicle();

function setCameraIndex(idx: number): void {
  camIdx = ((idx % CAM_MODES.length) + CAM_MODES.length) % CAM_MODES.length;
  const next = CAM_MODES[camIdx];
  renderer.setCameraMode(next);
  camLabel.textContent = CAM_LABELS[next];
}

function cycleCamera(): void {
  savedCamIdxBeforeWeapon = null;
  setCameraIndex(camIdx + 1);
}
btnCam.addEventListener('click', () => cycleCamera());

async function applyCustomGlb(file: File): Promise<void> {
  if (!/\.(glb|gltf)$/i.test(file.name)) return;
  skinActiveName.textContent = `Загрузка ${file.name}...`;
  try {
    const name = await renderer.loadCustomGlbFile(file);
    skinActiveName.textContent = `Custom: ${name}`;
    document.querySelectorAll('.skin-btn').forEach((el) => el.classList.remove('active'));
  } catch (err) {
    console.warn('Custom GLB error:', err);
    skinActiveName.textContent = 'Ошибка загрузки GLB';
  }
}

btnStance.addEventListener('click', () => toggleStance());
inputGlb.addEventListener('change', () => {
  const file = inputGlb.files?.[0];
  if (file) void applyCustomGlb(file);
  inputGlb.value = '';
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('drag-over');
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) document.body.classList.remove('drag-over');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) void applyCustomGlb(file);
});

renderSkinButtons();

function pbKey(seed: number): string {
  return `kuluar_pb_v1_s${seed}`;
}

function loadLocalPb(seed: number): GhostData | null {
  try {
    const raw = localStorage.getItem(pbKey(seed));
    if (!raw) return null;
    const g = decodeGhost(raw);
    return g && g.seed === seed ? g : null;
  } catch {
    return null;
  }
}

function saveLocalPb(ghost: GhostData): void {
  try {
    localStorage.setItem(pbKey(ghost.seed), encodeGhost(ghost));
  } catch {
    // ignore storage quota / private mode
  }
}

let seed = 1;
let gameMode: GameMode = 'race';
let sharedGhost: GhostData | null = null;
let activeGhost: GhostData | null = null;
let lastRunGhost: GhostData | null = null;

// Endless mode local records
const ENDLESS_DIST_KEY = 'kuluar_endless_dist_v1';
const ENDLESS_SCORE_KEY = 'kuluar_endless_score_v1';
function loadEndlessBest(): { dist: number; score: number } {
  try {
    return {
      dist: Number(localStorage.getItem(ENDLESS_DIST_KEY) || 0),
      score: Number(localStorage.getItem(ENDLESS_SCORE_KEY) || 0),
    };
  } catch {
    return { dist: 0, score: 0 };
  }
}
function saveEndlessBest(dist: number, score: number): void {
  try {
    const prev = loadEndlessBest();
    if (dist > prev.dist) localStorage.setItem(ENDLESS_DIST_KEY, String(Math.round(dist)));
    if (score > prev.score) localStorage.setItem(ENDLESS_SCORE_KEY, String(Math.round(score)));
  } catch {
    // ignore private mode
  }
}

// Jumps mode local records per slope seed
function jumpsBestKey(s: number): string {
  return `kuluar_jumps_best_v1_s${s}`;
}
function loadJumpsBest(s: number): { totalDist: number; bestJump: number } {
  try {
    const raw = localStorage.getItem(jumpsBestKey(s));
    if (!raw) return { totalDist: 0, bestJump: 0 };
    const parsed = JSON.parse(raw) as { totalDist?: number; bestJump?: number };
    return { totalDist: Number(parsed.totalDist || 0), bestJump: Number(parsed.bestJump || 0) };
  } catch {
    return { totalDist: 0, bestJump: 0 };
  }
}
function saveJumpsBest(s: number, totalDist: number, bestJump: number): boolean {
  const prev = loadJumpsBest(s);
  const isNew = totalDist > prev.totalDist + 0.05;
  const nextTotal = Math.max(prev.totalDist, totalDist);
  const nextBest = Math.max(prev.bestJump, bestJump);
  try {
    localStorage.setItem(jumpsBestKey(s), JSON.stringify({ totalDist: nextTotal, bestJump: nextBest }));
  } catch {
    // ignore private mode
  }
  return isNew;
}

// Check URL hash for shared challenge ghost (#g=...)
const incomingGhost = readGhostFromHash(window.location.hash);
if (incomingGhost) {
  seed = ((incomingGhost.seed - 1) % SEED_PRESETS.length) + 1;
  sharedGhost = incomingGhost;
}

let params = getSeedParams(seed);
let props = generateTrackProps(params);
let sim = createSimState(params);
const combat = createCombatState(params);
const wordHunt = createWordHuntState();

// Build static slot DOM cells for the STARPETS SNOWGAMES Word Hunt HUD strip
const whCells: HTMLSpanElement[] = [];
for (let i = 0; i < WORD_HUNT_TOTAL; i++) {
  if (i === FIRST_WORD_LEN) {
    const gap = document.createElement('span');
    gap.className = 'wh-gap';
    whLettersEl.appendChild(gap);
  }
  const cell = document.createElement('span');
  cell.className = 'wh-cell' + (i >= FIRST_WORD_LEN ? ' cyan' : '');
  cell.textContent = WORD_HUNT_LETTERS[i];
  whLettersEl.appendChild(cell);
  whCells.push(cell);
}

function syncWordHuntHud(): void {
  const show = wordHunt.active && mode === 'playing';
  wordHuntHud.hidden = !show;
  if (!show) return;
  const roundSuffix = wordHunt.completedRounds > 0 ? ` · ×${wordHunt.completedRounds + 1}` : '';
  whCount.textContent = `${wordHunt.collectedCount} / ${WORD_HUNT_TOTAL}${roundSuffix}`;
  for (let i = 0; i < WORD_HUNT_TOTAL; i++) {
    const cell = whCells[i];
    cell.classList.toggle('collected', wordHunt.collectedMask[i]);
    cell.classList.toggle('next', i === wordHunt.nextIndex && !wordHunt.collectedMask[i]);
  }
}
let mode: Mode = 'title';
let movedYet = false;

// Input state (steering + Ollie/Grab + Air Flip + Combat Fire & Mouse Aim)
let keyLeft = false;
let keyRight = false;
let keyFlipFront = false;
let keyFlipBack = false;
let keyJump = false;
let keyBoost = false;
let jumpQueued = false;
let lastBoostPickupCount = 0;
let lastCrystalId = 0;
let lastJumpId = 0;
let raceTrackScore = 0;
let prevRaceOffTrack = false;
let fireHeld = false;
let fireQueued = false;
let dropWeaponQueued = false;
let mouseAimX = 0; // -1..+1 normalized within viewport
let mouseAimY = 0;
let ptrLeft = false;
let ptrRight = false;
let lastShownTrickId = 0;
let trickToastUntil = 0;
const aimOriginScratch = new Vector3();
const aimDirScratch = new Vector3();

function showBannerToast(title: string, subtitle: string, sketchy = false, durationMs = 2000): void {
  trickToastUntil = performance.now() + durationMs;
  trickLabel.textContent = title;
  trickPts.textContent = subtitle;
  trickBanner.className = 'trick-banner ' + (sketchy ? 'sketchy' : '');
  trickBanner.hidden = false;
}

function currentInput(): InputDir {
  const left = keyLeft || ptrLeft;
  const right = keyRight || ptrRight;
  if (left && !right) return -1;
  if (right && !left) return 1;
  return 0;
}

function currentFlip(): -1 | 0 | 1 {
  if (keyFlipFront && !keyFlipBack) return 1;
  if (keyFlipBack && !keyFlipFront) return -1;
  return 0;
}

function selectActiveGhost(): GhostData | null {
  const localPb = loadLocalPb(seed);
  if (sharedGhost && sharedGhost.seed === seed) {
    if (!localPb) return sharedGhost;
    return localPb.finishMs <= sharedGhost.finishMs ? localPb : sharedGhost;
  }
  return localPb;
}

function isEndlessLike(): boolean {
  return gameMode === 'endless' || gameMode === 'combat';
}

function updateTitleBadges(): void {
  btnSeed.textContent = params.label;
  btnModeRace.classList.toggle('active', gameMode === 'race');
  btnModeEndless.classList.toggle('active', gameMode === 'endless');
  btnModeCombat.classList.toggle('active', gameMode === 'combat');
  btnModeJumps.classList.toggle('active', gameMode === 'jumps');

  if (gameMode === 'jumps') {
    activeGhost = null;
    const jb = loadJumpsBest(seed);
    ghostBadge.textContent =
      jb.totalDist > 0
        ? `Прямая открытая трасса · 3 мега-трамплина · Рекорд: ${jb.totalDist.toFixed(1)} м (макс. ${jb.bestJump.toFixed(1)} м)`
        : 'Прямая открытая гора · 3 мега-трамплина · Турбо (SHIFT) доступно сразу со старта!';
    ghostBadge.hidden = false;
    return;
  }

  if (gameMode === 'combat') {
    activeGhost = null;
    const best = loadEndlessBest();
    ghostBadge.textContent =
      best.dist > 0
        ? `Погоня с ботами · Базука, Автомат, Гранаты · Рекорд: ${best.dist} м`
        : 'Бесконечная погоня с 5 ботами · собирай оружие -> вид от 1-го лица!';
    ghostBadge.hidden = false;
    return;
  }

  if (gameMode === 'endless') {
    activeGhost = null;
    const best = loadEndlessBest();
    if (best.dist > 0 || best.score > 0) {
      ghostBadge.textContent = `Миссия: собери 3D буквы STARPETS SNOWGAMES · Рекорд: ${best.dist} м · ${best.score} pts`;
      ghostBadge.hidden = false;
    } else {
      ghostBadge.textContent = 'Миссия: собери светящиеся 3D буквы STARPETS SNOWGAMES на трассе и в воздухе!';
      ghostBadge.hidden = false;
    }
    return;
  }

  activeGhost = selectActiveGhost();
  if (activeGhost) {
    const src = sharedGhost && activeGhost === sharedGhost ? 'Призрак из URL' : 'Локальный PB';
    ghostBadge.textContent = `${src}: ${(activeGhost.finishMs / 1000).toFixed(2)}s`;
    ghostBadge.hidden = false;
  } else {
    ghostBadge.hidden = true;
  }
}

function loadSeed(nextSeed: number): void {
  seed = ((nextSeed - 1) % SEED_PRESETS.length) + 1;
  params = getSeedParams(seed);
  const endless = isEndlessLike();
  const isJumps = gameMode === 'jumps';
  props = isJumps ? generateJumpsProps(params) : generateTrackProps(params);
  renderer.buildTrack(params, props, endless, isJumps ? JUMPS_TRACK_LENGTH : TRACK_LENGTH, isJumps);
  if (endless) {
    props = renderer.updateEndlessStream(params, 0);
  }
  resetSimState(sim, params, endless, isJumps, isJumps ? JUMPS_TRACK_LENGTH : TRACK_LENGTH);
  resetCombatState(combat, params, gameMode === 'combat');
  resetWordHuntState(wordHunt, gameMode === 'endless');
  renderer.combatVisuals.clearAll();
  if (savedCamIdxBeforeWeapon !== null) {
    setCameraIndex(savedCamIdxBeforeWeapon);
    savedCamIdxBeforeWeapon = null;
  }
  renderer.resetTrails(sim);
  recorder.reset();
  audio.reset();
  lastShownTrickId = 0;
  trickBanner.hidden = true;
  fpsCrosshair.hidden = true;
  weaponHud.hidden = true;
  if (mobileCombatControls) mobileCombatControls.hidden = true;
  if (btnTouchJump) btnTouchJump.hidden = true;
  dangerBorder.hidden = true;
  updateTitleBadges();
}

function setGameMode(nextMode: GameMode): void {
  if (gameMode === nextMode) return;
  gameMode = nextMode;
  mode = 'title';
  btnStart.textContent = 'Старт';
  loadSeed(seed);
}

function openMenu(): void {
  if (isEndlessLike() && sim.s > 20) {
    saveEndlessBest(sim.s, sim.trickScore + combat.combatScore + wordHunt.bonusScore);
  }
  if (mode === 'playing') {
    mode = 'paused';
    btnStart.textContent = 'Продолжить';
  } else {
    mode = 'title';
    btnStart.textContent = 'Старт';
  }
  keyLeft = false;
  keyRight = false;
  keyFlipFront = false;
  keyFlipBack = false;
  keyJump = false;
  keyBoost = false;
  jumpQueued = false;
  fireHeld = false;
  fireQueued = false;
  ptrLeft = false;
  ptrRight = false;
  overlayFinish.hidden = true;
  overlayGameover.hidden = true;
  firstHint.hidden = true;
  trickBanner.hidden = true;
  fpsCrosshair.hidden = true;
  weaponHud.hidden = true;
  if (mobileCombatControls) mobileCombatControls.hidden = true;
  if (btnTouchJump) btnTouchJump.hidden = true;
  dangerBorder.hidden = true;
  hud.hidden = true;
  overlayStart.hidden = false;
  updateTitleBadges();
}

function syncAudioUi(): void {
  const on = audio.isEnabled;
  audioLabel.textContent = on ? 'MUSIC' : 'MUTE';
  btnAudio.classList.toggle('active', on);
}

function resumeRun(): void {
  audio.enableAutoIfUnset();
  syncAudioUi();
  mode = 'playing';
  overlayStart.hidden = true;
  overlayFinish.hidden = true;
  hud.hidden = false;
  syncWordHuntHud();
  lastFrameMs = performance.now();
}

function startRun(): void {
  if (!assetsReady) return;
  const endless = isEndlessLike();
  const isCombat = gameMode === 'combat';
  const isJumps = gameMode === 'jumps';
  audio.setMusicMode(isCombat ? 'combat' : 'freeride');
  audio.enableAutoIfUnset();
  syncAudioUi();
  if (endless && sim.s > 20) {
    saveEndlessBest(sim.s, sim.trickScore + combat.combatScore + wordHunt.bonusScore);
  }
  if (savedCamIdxBeforeWeapon !== null) {
    setCameraIndex(savedCamIdxBeforeWeapon);
    savedCamIdxBeforeWeapon = null;
  }
  if (endless) {
    renderer.buildTrack(params, props, true);
    props = renderer.updateEndlessStream(params, 0);
  } else if (isJumps) {
    props = generateJumpsProps(params);
    renderer.buildTrack(params, props, false, JUMPS_TRACK_LENGTH, true);
  }
  resetSimState(sim, params, endless, isJumps, isJumps ? JUMPS_TRACK_LENGTH : TRACK_LENGTH);
  resetCombatState(combat, params, isCombat);
  resetWordHuntState(wordHunt, gameMode === 'endless');
  renderer.combatVisuals.clearAll();
  renderer.resetTrails(sim);
  recorder.reset();
  audio.reset();
  lastShownTrickId = 0;
  lastBoostPickupCount = 0;
  lastCrystalId = 0;
  lastJumpId = 0;
  raceTrackScore = 0;
  prevRaceOffTrack = false;
  hudScoreWrap.classList.remove('scoring', 'draining');
  trackZonePill.hidden = gameMode !== 'race';
  trackZonePill.classList.remove('off-track');
  trackZonePill.textContent = '✓ В СТВОРЕ ТРАССЫ · +ОЧКИ';
  renderer.setRaceBoundaryFeedback(gameMode === 'race', false, 1);
  trickToastUntil = 0;
  trickBanner.hidden = true;
  fpsCrosshair.hidden = true;
  weaponHud.hidden = true;
  if (mobileCombatControls) mobileCombatControls.hidden = true;
  if (btnTouchJump) btnTouchJump.hidden = true;
  dangerBorder.hidden = true;
  mouseAimX = 0;
  mouseAimY = 0;
  activeGhost = endless || isJumps ? null : selectActiveGhost();
  mode = 'playing';
  movedYet = false;
  btnStart.textContent = 'Старт';
  overlayStart.hidden = true;
  overlayFinish.hidden = true;
  overlayGameover.hidden = true;
  hud.hidden = false;
  hudKoWrap.hidden = !isCombat;
  hudCrystalsWrap.hidden = !isJumps;
  hudCrystalsTotal.textContent = `/${props.crystals?.length ?? 27}`;
  hudHpWrap.hidden = !isCombat;
  hudBoostWrap.hidden = !(endless || isJumps);
  firstHint.hidden = false;
  hudTimeTag.textContent = isJumps ? 'ПОЛЁТ' : endless ? 'ДИСТ' : 'ЗАЕЗД';
  hudTimeUnit.textContent = endless || isJumps ? 'm' : 's';
  progressTrack.hidden = endless;
  progressGhost.hidden = endless || isJumps || !activeGhost;
  syncWordHuntHud();
  hudDelta.hidden = true;
  if (!endless && !isJumps) {
    recorder.record(sim.s, sim.x, sim.time, seed);
  }
}

function onCombatGameOver(): void {
  mode = 'finished';
  saveEndlessBest(sim.s, sim.trickScore + combat.combatScore);
  keyLeft = false;
  keyRight = false;
  fireHeld = false;
  fireQueued = false;
  keyBoost = false;
  firstHint.hidden = true;
  fpsCrosshair.hidden = true;
  weaponHud.hidden = true;
  dangerBorder.hidden = true;
  goDist.textContent = `${Math.round(sim.s)} м`;
  goScore.textContent = `${sim.trickScore + combat.combatScore} pts`;
  goKo.textContent = `${combat.koCount} KO`;
  overlayGameover.hidden = false;
}

function onFinish(): void {
  mode = 'finished';
  firstHint.hidden = true;
  const finishUnitEl = finishTimeVal.nextElementSibling as HTMLElement | null;
  const shareRowEl = btnCopyUrl.parentElement as HTMLElement | null;

  if (gameMode === 'jumps') {
    const isNewJb = saveJumpsBest(seed, sim.totalJumpDist, sim.bestJumpDist);
    const totalPts = sim.trickScore + sim.crystalScore;
    const totalCrystals = props.crystals?.length ?? 27;

    finishEyebrow.textContent = params.label.toUpperCase() + ' · ТРАМПЛИНЫ · СУММА ПОЛЁТОВ';
    finishTimeVal.textContent = sim.totalJumpDist.toFixed(1);
    if (finishUnitEl) finishUnitEl.textContent = 'М';
    finishPb.hidden = !isNewJb;
    finishDelta.textContent = `🚀 Лучший прыжок: ${sim.bestJumpDist.toFixed(1)} м`;
    finishDelta.className = 'badge badge-pb';
    finishDelta.style.background = '';
    finishDelta.style.color = '';
    finishDelta.hidden = false;
    finishPowder.textContent = `💎 ${sim.crystalsCollected}/${totalCrystals} кристаллов · ★ ${totalPts} pts`;
    if (shareRowEl) shareRowEl.hidden = true;
    overlayFinish.hidden = false;
    return;
  }

  if (finishUnitEl) finishUnitEl.textContent = 'S';
  if (shareRowEl) shareRowEl.hidden = false;

  const built = recorder.buildGhost(seed, sim.finishTime, sim.x);
  lastRunGhost = built;
  const localPb = loadLocalPb(seed);
  const isNewPb = !localPb || built.finishMs < localPb.finishMs;
  if (isNewPb) saveLocalPb(built);

  finishEyebrow.textContent = params.label.toUpperCase() + ' · ФИНИШ';
  finishTimeVal.textContent = sim.finishTime.toFixed(2);
  finishPb.hidden = !isNewPb;
  finishPowder.textContent = `★ очки трассы: ${Math.round(raceTrackScore)} pts · вне трассы: ${sim.powderTime.toFixed(1)}s`;

  const compare = activeGhost;
  if (compare) {
    const diff = sim.finishTime - compare.finishMs / 1000;
    const sign = diff <= 0 ? '' : '+';
    finishDelta.textContent = `${sign}${diff.toFixed(2)}s vs призрак`;
    finishDelta.className = 'badge ' + (diff <= 0 ? 'badge-pb' : '');
    finishDelta.style.background = diff <= 0 ? 'rgba(13,110,82,0.16)' : 'rgba(168,50,45,0.14)';
    finishDelta.style.color = diff <= 0 ? '#0d6e52' : '#a8322d';
    finishDelta.hidden = false;
  } else {
    finishDelta.hidden = true;
  }

  const encoded = encodeGhost(built);
  urlMeta.textContent = `URL-призрак: ${encoded.length} симв. base64url (0 GPU readback)`;
  btnCopyUrl.textContent = 'Скопировать URL призрака';
  overlayFinish.hidden = false;
}

loadSeed(seed);

// Real Asset Preloader: keep #overlay-start hidden until ALL 3D models, PBR textures, HDRI, fonts & audio finish loading!
let assetsReady = false;
{
  const totalSteps = 10; // 8 renderer asset groups + audio + fonts
  let doneSteps = 0;
  let finished = false;
  const setProgress = (label: string) => {
    const pct = Math.min(100, Math.round((doneSteps / totalSteps) * 100));
    if (loadingBarFill) loadingBarFill.style.width = `${Math.max(6, pct)}%`;
    if (loadingPct) loadingPct.textContent = `${pct}%`;
    if (loadingStatus) loadingStatus.textContent = label;
  };
  const revealLobby = () => {
    if (finished) return;
    finished = true;
    assetsReady = true;
    doneSteps = totalSteps;
    setProgress('Готово к спуску!');
    // Let WebGL render 2 full frames with loaded textures & Michelle before revealing the Start lobby
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (mode === 'title') {
          overlayStart.hidden = false;
        }
        if (overlayLoading) {
          overlayLoading.classList.add('done');
          window.setTimeout(() => {
            overlayLoading.hidden = true;
          }, 380);
        }
      });
    });
  };

  setProgress('Загружаем 3D-модели и текстуры…');
  const pRenderer = renderer.whenReady((_loaded, _total, label) => {
    doneSteps++;
    setProgress(`Загружено: ${label}`);
  });
  const pAudio = audio
    .preloadAssets()
    .catch(() => {})
    .finally(() => {
      doneSteps++;
      setProgress('Загружено: звук и музыка');
    });
  const pFonts = (document.fonts?.ready ?? Promise.resolve())
    .catch(() => {})
    .finally(() => {
      doneSteps++;
      setProgress('Загружено: шрифты и интерфейс');
    });

  // Safety 25s cap so ultra-slow connections never get stuck permanently
  const safetyTimer = window.setTimeout(revealLobby, 25000);
  Promise.all([pRenderer, pAudio, pFonts]).then(() => {
    window.clearTimeout(safetyTimer);
    revealLobby();
  });
}

// UI Events
btnModeRace.addEventListener('click', () => setGameMode('race'));
btnModeEndless.addEventListener('click', () => setGameMode('endless'));
btnModeCombat.addEventListener('click', () => setGameMode('combat'));
btnModeJumps.addEventListener('click', () => setGameMode('jumps'));
btnStart.addEventListener('click', () => {
  if (!assetsReady) return;
  setDrawerOpen(false);
  if (mode === 'paused') resumeRun();
  else startRun();
});
btnMenu.addEventListener('click', () => openMenu());
btnFinishMenu.addEventListener('click', () => openMenu());
btnRetry.addEventListener('click', () => startRun());
btnGoRetry.addEventListener('click', () => startRun());
btnGoMenu.addEventListener('click', () => openMenu());
btnRestartTop.addEventListener('click', () => startRun());
btnSeed.addEventListener('click', () => {
  sharedGhost = null;
  if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
  mode = 'title';
  btnStart.textContent = 'Старт';
  loadSeed(seed + 1);
});
btnNextSeed.addEventListener('click', () => {
  sharedGhost = null;
  if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
  loadSeed(seed + 1);
  startRun();
});
btnAudio.addEventListener('click', () => {
  audio.toggle();
  syncAudioUi();
});
btnCopyUrl.addEventListener('click', async () => {
  if (!lastRunGhost) return;
  const fullUrl = buildGhostUrl(window.location.href, lastRunGhost);
  const hashLen = encodeGhost(lastRunGhost).length;
  try {
    await navigator.clipboard.writeText(fullUrl);
    btnCopyUrl.textContent = 'Скопировано!';
    urlMeta.textContent = `Готово: ${hashLen} симв. в #g=...`;
  } catch {
    window.prompt('Скопируйте ссылку с призраком:', fullUrl);
  }
});

// Keyboard handling
window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'Space') {
    e.preventDefault();
  }
  if (code === 'KeyA' || code === 'ArrowLeft') {
    keyLeft = true;
    if (mode === 'playing' && !movedYet) {
      movedYet = true;
      firstHint.hidden = true;
    }
  } else if (code === 'KeyD' || code === 'ArrowRight') {
    keyRight = true;
    if (mode === 'playing' && !movedYet) {
      movedYet = true;
      firstHint.hidden = true;
    }
  } else if (code === 'KeyW' || code === 'ArrowUp') {
    keyFlipFront = true;
  } else if (code === 'KeyS' || code === 'ArrowDown') {
    keyFlipBack = true;
  } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
    keyBoost = true;
  } else if (code === 'KeyF' || code === 'KeyE') {
    if (mode === 'playing') {
      if (!e.repeat) fireQueued = true;
      fireHeld = true;
    }
  } else if (code === 'KeyQ' && !e.repeat) {
    if (mode === 'playing' && combat.activeWeapon) {
      dropWeaponQueued = true;
    }
  } else if (code === 'Space') {
    if (mode === 'playing') {
      if (!e.repeat) jumpQueued = true;
      keyJump = true;
      if (!movedYet) {
        movedYet = true;
        firstHint.hidden = true;
      }
    } else if (!e.repeat) {
      if (mode === 'paused') resumeRun();
      else startRun();
    }
  } else if (code === 'Escape' && !e.repeat) {
    if (mode === 'playing' || mode === 'finished') openMenu();
    else if (mode === 'paused') resumeRun();
  } else if (code === 'KeyR' && !e.repeat) {
    startRun();
  } else if (code === 'KeyC' && !e.repeat) {
    cycleSkin();
  } else if (code === 'KeyG' && !e.repeat) {
    toggleStance();
  } else if (code === 'KeyV' && !e.repeat) {
    cycleCamera();
  } else if (code === 'KeyB' && !e.repeat) {
    cycleSeason();
  } else if (code === 'KeyT' && !e.repeat) {
    cycleVehicle();
  } else if (code === 'KeyN' && !e.repeat) {
    toggleNight();
  } else if (code === 'KeyM' && !e.repeat) {
    audio.toggle();
    syncAudioUi();
  } else if (code === 'Enter' && !e.repeat && mode !== 'playing') {
    if (mode === 'paused') resumeRun();
    else startRun();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keyLeft = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keyRight = false;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') keyFlipFront = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keyFlipBack = false;
  if (e.code === 'KeyF' || e.code === 'KeyE') fireHeld = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keyBoost = false;
  if (e.code === 'Space') keyJump = false;
});

window.addEventListener('mousemove', (e) => {
  if (mode !== 'playing') return;
  if (CAM_MODES[camIdx] !== 'pov' && !(combat.active && combat.activeWeapon)) return;
  mouseAimX = Math.max(-1, Math.min(1, (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1));
  mouseAimY = Math.max(-1, Math.min(1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1));
});

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || mode !== 'playing' || !combat.active || !combat.activeWeapon) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('button, label, input')) return;
  fireQueued = true;
  fireHeld = true;
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) fireHeld = false;
});

// Mobile POV Touch-Drag Aiming (drag anywhere on screen to aim crosshair directly in finger direction!)
let aimPointerId: number | null = null;
let aimLastX = 0;
let aimLastY = 0;

window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      isTouchDevice = true;
    }
    if (mode !== 'playing' || CAM_MODES[camIdx] !== 'pov') return;
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, label, input')) return;
    if (aimPointerId === null) {
      aimPointerId = e.pointerId;
      aimLastX = e.clientX;
      aimLastY = e.clientY;
    }
  },
  { passive: true },
);

window.addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerId !== aimPointerId || mode !== 'playing' || CAM_MODES[camIdx] !== 'pov') return;
    const dx = e.clientX - aimLastX;
    const dy = e.clientY - aimLastY;
    aimLastX = e.clientX;
    aimLastY = e.clientY;
    const scale = 2.7 / Math.max(240, Math.min(window.innerWidth, window.innerHeight));
    mouseAimX = Math.max(-1, Math.min(1, mouseAimX + dx * scale));
    mouseAimY = Math.max(-1, Math.min(1, mouseAimY + dy * scale));
  },
  { passive: true },
);

const clearAimPointer = (e: PointerEvent) => {
  if (e.pointerId === aimPointerId) aimPointerId = null;
};
window.addEventListener('pointerup', clearAimPointer);
window.addEventListener('pointercancel', clearAimPointer);

// Mobile On-Screen Nitro (tap & hold directly on the ⚡ НИТРО bar!) + Ollie/Grab button
{
  let boostPtrId: number | null = null;
  hudBoostWrap.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === 'touch' || e.pointerType === 'pen') isTouchDevice = true;
    boostPtrId = e.pointerId;
    hudBoostWrap.setPointerCapture(e.pointerId);
    keyBoost = true;
  });
  const endBoost = (e: PointerEvent) => {
    if (e.pointerId !== boostPtrId) return;
    boostPtrId = null;
    keyBoost = false;
  };
  hudBoostWrap.addEventListener('pointerup', endBoost);
  hudBoostWrap.addEventListener('pointercancel', endBoost);
}

if (btnTouchJump) {
  let jumpPtrId: number | null = null;
  btnTouchJump.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === 'touch' || e.pointerType === 'pen') isTouchDevice = true;
    jumpPtrId = e.pointerId;
    btnTouchJump.setPointerCapture(e.pointerId);
    btnTouchJump.classList.add('pressed');
    keyJump = true;
    jumpQueued = true;
    if (!movedYet) {
      movedYet = true;
      firstHint.hidden = true;
    }
  });
  const endJump = (e: PointerEvent) => {
    if (e.pointerId !== jumpPtrId) return;
    jumpPtrId = null;
    btnTouchJump.classList.remove('pressed');
    keyJump = false;
  };
  btnTouchJump.addEventListener('pointerup', endJump);
  btnTouchJump.addEventListener('pointercancel', endJump);
}

// Mobile On-Screen Combat Fire, Drop & POV Steer Buttons
if (btnTouchFire) {
  let firePtrId: number | null = null;
  btnTouchFire.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing' || !combat.active || !combat.activeWeapon) return;
    e.preventDefault();
    e.stopPropagation();
    isTouchDevice = true;
    firePtrId = e.pointerId;
    btnTouchFire.setPointerCapture(e.pointerId);
    btnTouchFire.classList.add('pressed');
    fireQueued = true;
    fireHeld = true;
  });
  const endFire = (e: PointerEvent) => {
    if (e.pointerId !== firePtrId) return;
    firePtrId = null;
    btnTouchFire.classList.remove('pressed');
    fireHeld = false;
  };
  btnTouchFire.addEventListener('pointerup', endFire);
  btnTouchFire.addEventListener('pointercancel', endFire);
}

btnTouchDrop?.addEventListener('pointerdown', (e) => {
  if (mode !== 'playing' || !combat.active || !combat.activeWeapon) return;
  e.preventDefault();
  e.stopPropagation();
  dropWeaponQueued = true;
});

function bindTouchSteerBtn(btn: HTMLElement | null, side: 'left' | 'right'): void {
  if (!btn) return;
  let ptrId: number | null = null;
  btn.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing') return;
    e.preventDefault();
    e.stopPropagation();
    ptrId = e.pointerId;
    btn.setPointerCapture(e.pointerId);
    btn.classList.add('pressed');
    if (side === 'left') ptrLeft = true;
    else ptrRight = true;
    if (!movedYet) {
      movedYet = true;
      firstHint.hidden = true;
    }
  });
  const endSteer = (e: PointerEvent) => {
    if (e.pointerId !== ptrId) return;
    ptrId = null;
    btn.classList.remove('pressed');
    if (side === 'left') ptrLeft = false;
    else ptrRight = false;
  };
  btn.addEventListener('pointerup', endSteer);
  btn.addEventListener('pointercancel', endSteer);
}
bindTouchSteerBtn(btnTouchSteerL, 'left');
bindTouchSteerBtn(btnTouchSteerR, 'right');

window.addEventListener('blur', () => {
  aimPointerId = null;
  keyLeft = false;
  keyRight = false;
  keyFlipFront = false;
  keyFlipBack = false;
  keyJump = false;
  keyBoost = false;
  jumpQueued = false;
  fireHeld = false;
  fireQueued = false;
  ptrLeft = false;
  ptrRight = false;
});

// Touch / Trackpad left-right discrete zones (mouse clicks fire instead of steering when holding a weapon!)
function bindZone(el: HTMLElement, side: 'left' | 'right'): void {
  const activeIds = new Set<number>();
  const setFlag = (on: boolean) => {
    if (side === 'left') ptrLeft = on;
    else ptrRight = on;
    if (on && mode === 'playing' && !movedYet) {
      movedYet = true;
      firstHint.hidden = true;
    }
  };
  el.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing') return;
    // When holding a weapon in POV: mouse clicks shoot, and touch drags aim the crosshair
    // (carving uses the dedicated bottom-left ◀ / ▶ touch buttons so aiming never jerks the board!)
    if (combat.active && combat.activeWeapon && (e.pointerType === 'mouse' || CAM_MODES[camIdx] === 'pov')) {
      return;
    }
    e.preventDefault();
    activeIds.add(e.pointerId);
    el.setPointerCapture(e.pointerId);
    setFlag(true);
  });
  const end = (e: PointerEvent) => {
    activeIds.delete(e.pointerId);
    if (activeIds.size === 0) setFlag(false);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
}
bindZone(touchLeft, 'left');
bindZone(touchRight, 'right');

// Prevent accidental wheel scroll/navigation gestures on trackpads
window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
window.addEventListener('resize', () => renderer.resize());

// Main loop (fixed physics dt = 1/120 s)
let lastFrameMs = performance.now();
let accumulator = 0;
let fpsSmoothed = 60;
let recordAccum = 0;

function tick(now: number): void {
  const rawDt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
  lastFrameMs = now;
  fpsSmoothed += (1 / rawDt - fpsSmoothed) * 0.08;

  const isEndless = isEndlessLike();
  if (mode === 'playing' || mode === 'finished') {
    accumulator += rawDt;
    const input = mode === 'playing' ? currentInput() : 0;
    const flipInput = mode === 'playing' ? currentFlip() : 0;
    while (accumulator >= FIXED_DT) {
      const wasFinished = sim.finished;
      if (isEndless) {
        props = renderer.updateEndlessStream(params, sim.s);
      }
      const justJump = jumpQueued;
      jumpQueued = false;
      const isJumps = gameMode === 'jumps';
      stepSim(sim, params, props.rocks, input, FIXED_DT, {
        endless: isEndless,
        jumpsMode: isJumps,
        trackLength: isJumps ? JUMPS_TRACK_LENGTH : TRACK_LENGTH,
        vehicle: activeVehicle,
        kickers: props.kickers,
        logs: props.logs,
        obstacleRocks: props.obstacleRocks,
        obstacleTrees: props.trees,
        boostPickups: isEndless || isJumps ? props.boostPickups : undefined,
        crystals: isJumps ? props.crystals : undefined,
        boostHeld: mode === 'playing' && (isEndless || isJumps) && keyBoost,
        jumpHeld: mode === 'playing' && keyJump,
        jumpJustPressed: mode === 'playing' && justJump,
        flipInput,
      });

      if (gameMode === 'race' && mode === 'playing' && !sim.finished) {
        const offTrack = Math.abs(sim.x - sim._sample.cx) > PACKED_INNER + 0.45;
        if (offTrack) {
          raceTrackScore = Math.max(0, raceTrackScore - 175 * FIXED_DT);
        } else if (sim.speed > 4.5) {
          raceTrackScore += (48 + sim.speed * 2.2) * FIXED_DT;
        }
        if (offTrack !== prevRaceOffTrack && sim.s > 8) {
          prevRaceOffTrack = offTrack;
          audio.playTrackZoneChange(!offTrack);
        }
      }

      if (sim.boostPickupCount > lastBoostPickupCount) {
        lastBoostPickupCount = sim.boostPickupCount;
        const boostTip = isTouchDevice
          ? 'удерживай ⚡ НИТРО справа для ускорения'
          : 'удерживай SHIFT для ускорения';
        showBannerToast('⚡ НИТРО +50%', boostTip, false, 1600);
      }

      if (isJumps && sim.lastCrystalId !== lastCrystalId) {
        lastCrystalId = sim.lastCrystalId;
        audio.playCrystalCollect(sim.crystalsCollected, sim.lastCrystalTier);
        renderer.emitLetterBurst(sim.lastCrystalX, sim.lastCrystalY, sim.lastCrystalZ);
      }

      if (isJumps && sim.lastJumpId !== lastJumpId) {
        lastJumpId = sim.lastJumpId;
        audio.playJumpLanding(sim.lastJumpDist);
        const jumpIdx = Math.min(3, sim.jumpsLanded);
        showBannerToast(
          `🚀 ПРЫЖОК #${jumpIdx}: ${sim.lastJumpDist.toFixed(1)} м!`,
          `+${Math.round(sim.lastJumpDist * 12)} pts · сумма полётов: ${sim.totalJumpDist.toFixed(1)} м`,
          false,
          2400,
        );
      }

      if (wordHunt.active && mode === 'playing') {
        const wev = stepWordHunt(wordHunt, sim, params, props.kickers);
        if (wev) {
          audio.playLetterCollect(
            wev.missionCompleted ? WORD_HUNT_TOTAL : wordHunt.collectedCount,
            wev.missionCompleted,
          );
          renderer.emitLetterBurst(wev.worldX, wev.worldY, wev.worldZ);
          syncWordHuntHud();
          if (wev.missionCompleted) {
            showBannerToast(
              '🏆 STARPETS SNOWGAMES СОБРАНО!',
              `+${wev.pointsAwarded} pts · ПОЛНОЕ НИТРО! (Раунд ×${wev.completedRoundNum + 1})`,
              false,
              3400,
            );
          } else {
            const airTag = wev.isAirGrab ? ' · AIR GRAB!' : '';
            showBannerToast(
              `★ БУКВА «${wev.collectedChar}»${airTag}`,
              `+${wev.pointsAwarded} pts · +24% НИТРО · ${wordHunt.collectedCount} / ${WORD_HUNT_TOTAL}`,
              false,
              1900,
            );
          }
        }
      }

      if (combat.active && mode === 'playing') {
        renderer.getCameraAim(aimOriginScratch, aimDirScratch);
        const justFire = fireQueued;
        fireQueued = false;
        const justDrop = dropWeaponQueued;
        dropWeaponQueued = false;
        const cev = stepCombat(
          combat,
          sim,
          params,
          {
            fireHeld,
            fireJustPressed: justFire,
            dropJustPressed: justDrop,
            aimOriginX: aimOriginScratch.x,
            aimOriginY: aimOriginScratch.y,
            aimOriginZ: aimOriginScratch.z,
            aimDirX: aimDirScratch.x,
            aimDirY: aimDirScratch.y,
            aimDirZ: aimDirScratch.z,
          },
          FIXED_DT,
        );

        // Auto-switch into First-Person POV when picking up a weapon!
        if (cev.pickedWeapon) {
          audio.playWeaponPickup();
          const spec = WEAPON_SPECS[cev.pickedWeapon];
          if (CAM_MODES[camIdx] !== 'pov') {
            savedCamIdxBeforeWeapon = camIdx;
            setCameraIndex(CAM_MODES.indexOf('pov'));
          }
          const fireTip = isTouchDevice
            ? `${spec.ammo} зарядов · води пальцем для прицела · жми 🎯 ОГОНЬ`
            : `${spec.ammo} зарядов · ЛКМ или F — огонь`;
          showBannerToast(`${spec.name} · ВИД ОТ 1-ГО ЛИЦА`, fireTip);
        }
        if (cev.firedWeapon) {
          audio.playWeaponFire(cev.firedWeapon);
        }
        if (cev.botLockBeep) {
          audio.playLockWarning(combat.targetLockProgress);
        }
        if (cev.botFiredAtPlayer) {
          audio.playWeaponFire('rifle', true);
        }
        if (cev.playerHitByBot) {
          audio.playPlayerHit();
          if (!cev.playerDead) {
            showBannerToast(`ПОПАДАНИЕ! HP: ${Math.ceil(combat.playerHp)}`, 'уклоняйся — жизни восстановятся', true, 1600);
          }
        }
        if (cev.playerDead) {
          audio.playExplosion();
          onCombatGameOver();
        }
        if (cev.exploded) {
          audio.playExplosion();
        }
        if (cev.hitBot && !cev.koBotName) {
          audio.playHitTick();
        }
        if (cev.koBotName) {
          audio.playBotKO();
          const title = cev.airborneKO ? `🔥 AIRBORNE KO · ${cev.koBotName}!` : `💥 ${cev.koBotName} ВЫБИТ!`;
          showBannerToast(title, `+${cev.koPoints} pts · вернётся через 6 сек`);
        }
        // Return cleanly to previous camera (Chase / Drone) when ammo runs out!
        if (cev.weaponDepleted && savedCamIdxBeforeWeapon !== null) {
          setCameraIndex(savedCamIdxBeforeWeapon);
          savedCamIdxBeforeWeapon = null;
        }
      }

      accumulator -= FIXED_DT;
      recordAccum += FIXED_DT;
      if (!isEndless && gameMode === 'race' && mode === 'playing' && recordAccum >= 0.04) {
        recordAccum = 0;
        recorder.record(sim.s, sim.x, sim.time, seed);
      }
      if (!isEndless && !wasFinished && sim.finished && mode === 'playing') {
        onFinish();
      }
    }
    if (isEndless && Math.floor(sim.s) % 100 === 0 && sim.s > 50) {
      saveEndlessBest(sim.s, sim.trickScore + combat.combatScore + wordHunt.bonusScore);
    }
  }

  const ghostPos =
    !isEndless && (mode === 'playing' || mode === 'finished') && activeGhost
      ? sampleGhostAtTime(activeGhost, sim.time)
      : null;

  const raceBoundaryOn = gameMode === 'race';
  const isOffTrackNow =
    raceBoundaryOn && mode === 'playing' && !sim.finished && Math.abs(sim.x - sim._sample.cx) > PACKED_INNER + 0.45;
  renderer.setRaceBoundaryFeedback(raceBoundaryOn, isOffTrackNow, rawDt);

  renderer.updateAndRender(
    sim,
    params,
    ghostPos,
    rawDt,
    mode === 'title' || mode === 'paused',
    combat,
    mouseAimX,
    mouseAimY,
    wordHunt,
  );
  audio.update(sim, mode === 'playing');

  // Update minimal numeric HUD + Combat Crosshair & Weapon Bar + Live Airborne Tricks!
  if (mode === 'playing' || mode === 'finished') {
    const isJumps = gameMode === 'jumps';
    if (isJumps) {
      const liveDist = sim.jumpActive ? sim.currentJumpDist : sim.totalJumpDist;
      hudTime.textContent = liveDist.toFixed(1);
      hudCrystals.textContent = sim.crystalsCollected.toString();
    } else if (isEndless) {
      hudTime.textContent = Math.max(0, Math.round(sim.s)).toString();
    } else {
      hudTime.textContent = (sim.finished ? sim.finishTime : sim.time).toFixed(2);
    }
    hudScore.textContent = Math.round(
      sim.trickScore + sim.crystalScore + combat.combatScore + wordHunt.bonusScore + raceTrackScore,
    ).toString();
    hudScoreWrap.classList.toggle('scoring', raceBoundaryOn && mode === 'playing' && !sim.finished && !isOffTrackNow);
    hudScoreWrap.classList.toggle('draining', isOffTrackNow);
    if (raceBoundaryOn) {
      trackZonePill.hidden = mode !== 'playing' || sim.finished;
      trackZonePill.classList.toggle('off-track', isOffTrackNow);
      trackZonePill.textContent = isOffTrackNow ? '⚠ ВНЕ ТРАССЫ · -ОЧКИ!' : '✓ В СТВОРЕ ТРАССЫ · +ОЧКИ';
    } else {
      trackZonePill.hidden = true;
    }
    hudKo.textContent = combat.koCount.toString();
    const kmh = Math.round(sim.speed * 3.6);
    hudSpeed.textContent = kmh.toString();
    hudSpeedBar.style.width = `${Math.max(4, Math.min(100, (kmh / 185) * 100)).toFixed(0)}%`;

    if (combat.active) {
      const hpPct = Math.max(0, Math.min(100, (combat.playerHp / combat.playerMaxHp) * 100));
      hudHpFill.style.width = `${hpPct.toFixed(0)}%`;
      hudHpNum.textContent = Math.ceil(combat.playerHp).toString();
      hudHpWrap.classList.toggle('low', hpPct <= 35);
      hudHpWrap.classList.toggle('regen', combat.playerRegenerating);
    }

    if (isEndless || isJumps) {
      hudBoostFill.style.width = `${Math.round(sim.boostFuel)}%`;
      hudBoostWrap.classList.toggle('ready', sim.boostFuel > 1);
      hudBoostWrap.classList.toggle('active', sim.boostActive);
    }

    // Combat FPS Crosshair, Weapon HUD & Mobile Touch Fire/Steer/Jump Controls
    const showCombatHud = mode === 'playing' && combat.active && combat.activeWeapon !== null;
    const showTouchUi = isTouchDevice || window.innerWidth <= 900;
    fpsCrosshair.hidden = !showCombatHud;
    weaponHud.hidden = !showCombatHud;
    if (mobileCombatControls) {
      mobileCombatControls.hidden = !(showCombatHud && showTouchUi);
    }
    if (btnTouchJump) {
      btnTouchJump.hidden = !(mode === 'playing' && showTouchUi && gameMode !== 'race');
      btnTouchJump.classList.toggle('combat-shift', showCombatHud);
    }
    if (showCombatHud && combat.activeWeapon) {
      const spec = WEAPON_SPECS[combat.activeWeapon];
      weaponName.textContent = spec.name;
      weaponName.style.color = spec.color;
      weaponAmmo.textContent = combat.ammo.toString();
      const locked = combat.lockedBotId !== null;
      fpsCrosshair.classList.toggle('locked', locked);
      chHit.hidden = combat.hitMarkerTimer <= 0;
      if (locked) {
        const bot = combat.bots.find((b) => b.id === combat.lockedBotId);
        chLock.textContent = bot ? `${bot.name} · ${Math.round(combat.lockedBotDist)}м` : 'LOCKED';
        chLock.hidden = false;
      } else {
        chLock.hidden = true;
      }
    }

    if (!isEndless) {
      const curTrackLen = gameMode === 'jumps' ? JUMPS_TRACK_LENGTH : TRACK_LENGTH;
      const pct = Math.max(0, Math.min(100, (sim.s / curTrackLen) * 100));
      progressFill.style.width = `${pct.toFixed(1)}%`;

      if (activeGhost && ghostPos) {
        const gPct = Math.max(0, Math.min(100, (ghostPos.s / TRACK_LENGTH) * 100));
        progressGhost.style.left = `${gPct.toFixed(1)}%`;
        progressGhost.hidden = false;

        if (sim.s > 15 && !sim.finished) {
          const expected = sampleGhostTimeAtS(activeGhost, sim.s);
          const delta = sim.time - expected;
          const sign = delta <= 0 ? '' : '+';
          hudDelta.textContent = `${sign}${delta.toFixed(2)}s`;
          hudDelta.className = 'metric-delta ' + (delta <= 0 ? 'ahead' : 'behind');
          hudDelta.hidden = false;
        } else {
          hudDelta.hidden = true;
        }
      }
    }

    // Red pulsing screen-edge warning when an enemy bot aims at you OR hits you OR off-track in Race mode!
    const isTargeted = mode === 'playing' && combat.active && combat.targetingBotId !== null;
    const isHitFlash = mode === 'playing' && combat.active && combat.playerHitFlash > 0.04;
    if (isTargeted || isHitFlash) {
      dangerBorder.hidden = false;
      dangerBorder.classList.toggle('hit', isHitFlash);
      const pulse = 0.52 + 0.48 * Math.sin(now * (0.014 + combat.targetLockProgress * 0.028));
      const opacity = isHitFlash
        ? Math.min(1, 0.45 + combat.playerHitFlash * 0.55)
        : Math.min(0.95, (0.28 + combat.targetLockProgress * 0.72) * pulse);
      dangerBorder.style.opacity = opacity.toFixed(2);
      if (isTargeted) {
        dangerPill.textContent = `⚠ ПРИЦЕЛ: ${combat.targetingBotName} · УКЛОНИСЬ!`;
        dangerPill.hidden = false;
      } else {
        dangerPill.hidden = true;
      }
    } else if (isOffTrackNow) {
      dangerBorder.hidden = false;
      dangerBorder.classList.remove('hit');
      const pulse = 0.48 + 0.42 * Math.sin(now * 0.016);
      dangerBorder.style.opacity = pulse.toFixed(2);
      dangerPill.textContent = '⚠ ВЕРНИСЬ В СТВОР ТРАССЫ · ОЧКИ СНИМАЮТСЯ!';
      dangerPill.hidden = false;
    } else {
      dangerBorder.hidden = true;
      dangerPill.hidden = true;
    }

    // Trick toast / live air preview (+ Armed Freestyle Bonus when holding a weapon!)
    if (sim.lastTrickId !== lastShownTrickId) {
      lastShownTrickId = sim.lastTrickId;
      trickToastUntil = now + 2300;
      const armedBonus =
        sim.lastTrickClean && combat.active && combat.activeWeapon
          ? applyArmedTrickBonus(combat, sim, sim.lastTrickPoints)
          : null;
      if (armedBonus) {
        audio.playArmedTrickBonus();
        const totalPts = sim.lastTrickPoints + armedBonus.bonusPoints;
        trickLabel.textContent = `${sim.lastTrickLabel} · С ОРУЖИЕМ ×1.5!`;
        trickPts.textContent = `+${totalPts} pts · +${armedBonus.ammoAdded} к ${armedBonus.weaponName}`;
        trickBanner.className = 'trick-banner armed';
      } else {
        trickLabel.textContent = sim.lastTrickLabel;
        trickPts.textContent = sim.lastTrickClean ? `+${sim.lastTrickPoints} pts` : 'комбо сброшено';
        trickBanner.className = 'trick-banner ' + (sim.lastTrickClean ? '' : 'sketchy');
      }
      trickBanner.hidden = false;
    } else if (sim.airborne && sim.airPeakHeight > 0.7 && mode === 'playing') {
      const liveParts: string[] = [];
      const deg = Math.round((Math.abs(sim.airSpinTotal) * 180) / Math.PI / 90) * 90;
      if (deg >= 90) liveParts.push(`SPIN ${deg}°`);
      const flp = Math.round(Math.abs(sim.airFlipTotal) / Math.PI) * 180;
      if (flp >= 180) liveParts.push(sim.airFlipTotal < 0 ? 'BACKFLIP' : 'FRONTFLIP');
      if (sim.grabAmount > 0.45) liveParts.push('INDY GRAB');
      if (combat.active && combat.activeWeapon) liveParts.push('×1.5 ОРУЖИЕ');
      if (liveParts.length > 0 || sim.airPeakHeight > 1.6 || sim.jumpActive) {
        const flyPrefix = sim.jumpActive ? `✈ ${sim.currentJumpDist.toFixed(1)} м` : '';
        const trickPart = liveParts.length > 0 ? liveParts.join(' · ') : `AIR ${sim.airPeakHeight.toFixed(1)} м`;
        trickLabel.textContent = flyPrefix ? `${flyPrefix} · ${trickPart}` : trickPart;
        trickPts.textContent = sim.jumpActive
          ? `высота ${sim.airHeight.toFixed(1)} м · 💎 ${sim.crystalsCollected}`
          : `высота ${sim.airHeight.toFixed(1)} м`;
        trickBanner.className = 'trick-banner live';
        trickBanner.hidden = false;
      }
    } else if (now > trickToastUntil) {
      trickBanner.hidden = true;
    }
  }

  if (debugMode) {
    const info = renderer.renderer.info;
    const rStr = Number.isFinite(sim.turnRadius) ? `${sim.turnRadius.toFixed(1)}m` : 'inf';
    debugBox.textContent =
      `FPS: ${fpsSmoothed.toFixed(1)}  DC: ${info.render.calls}  TRIS: ${info.render.triangles}  skin: ${activeSkin.id}\n` +
      `s: ${sim.s.toFixed(1)}m  u: ${(sim.x - sim._sample.cx).toFixed(2)}m  bank: ${sim.bank.toFixed(2)}rad  R: ${rStr}\n` +
      `spd: ${(sim.speed * 3.6).toFixed(1)} km/h  latG: ${sim.latG.toFixed(2)}g  slip: ${sim.slipFactor.toFixed(2)}  mu: ${sim.mu.toFixed(3)}`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
