/**
 * Pure headless combat simulation for the Endless Bot Chase mode:
 * - 5 rubber-banding AI snowboarder rivals carving alongside & ahead of the player
 * - Scattered weapon pickups (Bazooka, Assault Rifle, Frag Grenades) per 180 m chunk
 * - Smart aim-assist lock-on, rockets, rapid-fire tracers, bouncing frag grenades
 * - Ragdoll knockouts, blast shockwaves, and automatic 6-second bot respawns
 */

import {
  ENDLESS_CHUNK_LEN,
  ENDLESS_WALL_HARD_X,
  centerAt,
  sampleTerrain,
  type SeedParams,
  type TerrainSample,
} from './terrain.ts';
import type { SimState } from './sim.ts';

export type WeaponKind = 'bazooka' | 'rifle' | 'grenade';

export interface WeaponSpec {
  kind: WeaponKind;
  name: string;
  shortName: string;
  ammo: number;
  cooldown: number; // seconds between shots
  color: string;
  hex: number;
}

export const WEAPON_SPECS: Record<WeaponKind, WeaponSpec> = {
  bazooka: {
    kind: 'bazooka',
    name: 'БАЗУКА',
    shortName: 'RPG',
    ammo: 3,
    cooldown: 0.72,
    color: '#ff5733',
    hex: 0xff5733,
  },
  rifle: {
    kind: 'rifle',
    name: 'АВТОМАТ',
    shortName: 'AK',
    ammo: 28,
    cooldown: 0.095,
    color: '#f5b82e',
    hex: 0xf5b82e,
  },
  grenade: {
    kind: 'grenade',
    name: 'ГРАНАТЫ',
    shortName: 'FRAG',
    ammo: 4,
    cooldown: 0.58,
    color: '#46e068',
    hex: 0x46e068,
  },
};

export interface BotRider {
  id: number;
  name: string;
  colorHex: number;
  accentHex: number;
  s: number;
  x: number;
  y: number;
  vy: number;
  speed: number;
  heading: number;
  bank: number;
  hp: number;
  maxHp: number;
  state: 'riding' | 'ragdoll' | 'respawning';
  stateTimer: number;
  lanePhase: number;
  laneAmp: number;
  targetLeadS: number; // desired distance ahead of player
  ragdollVx: number;
  ragdollVy: number;
  ragdollVs: number;
  ragdollSpinX: number;
  ragdollSpinY: number;
  ragdollRotX: number;
  ragdollRotY: number;
  hitFlash: number;
  spawnShield: number;
  timeSinceHit: number;
}

export interface WeaponPickup {
  id: number;
  chunkIdx: number;
  kind: WeaponKind;
  x: number;
  s: number;
  y: number;
  collected: boolean;
}

export interface Projectile {
  id: number;
  owner: 'player' | 'bot';
  kind: WeaponKind;
  x: number;
  y: number;
  z: number; // world z = -s
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  bounces: number;
  alive: boolean;
}

export interface BlastEvent {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
  maxAge: number;
  colorHex: number;
}

export interface CombatEvents {
  pickedWeapon: WeaponKind | null;
  weaponDepleted: boolean;
  firedWeapon: WeaponKind | null;
  hitBot: boolean;
  koBotName: string | null;
  koPoints: number;
  airborneKO: boolean;
  exploded: boolean;
  botLockBeep: boolean;
  botFiredAtPlayer: boolean;
  playerHitByBot: boolean;
  playerDead: boolean;
}

export interface CombatState {
  active: boolean;
  bots: BotRider[];
  pickups: WeaponPickup[];
  loadedPickupChunks: Set<number>;
  projectiles: Projectile[];
  blasts: BlastEvent[];
  activeWeapon: WeaponKind | null;
  ammo: number;
  fireCooldown: number;
  recoil: number; // 0..1 viewmodel kickback
  muzzleFlash: number; // 0..1 brief bright flash
  lockedBotId: number | null;
  lockedBotDist: number;
  // Player Health & Regeneration
  playerHp: number;
  playerMaxHp: number;
  playerTimeSinceHit: number;
  playerRegenerating: boolean;
  playerDead: boolean;
  // Incoming enemy targeting warning & hit state
  targetingBotId: number | null;
  targetingBotName: string;
  targetLockProgress: number; // 0..1 warning charge before bot fires at player!
  botAttackCooldown: number;
  botLockBeepTimer: number;
  playerHitFlash: number; // 0..1 crimson impact flash
  playerHitCooldown: number;
  koCount: number;
  combatScore: number;
  hitMarkerTimer: number;
  nextProjId: number;
  nextBlastId: number;
  _sample: TerrainSample;
}

const BOT_ROSTER = [
  { name: 'VIPER', colorHex: 0xe63946, accentHex: 0xffd166, leadS: 20, amp: 8.5, phase: 0.4 },
  { name: 'VOLT', colorHex: 0x00d4ff, accentHex: 0xf4f8ff, leadS: 34, amp: 11.5, phase: 1.9 },
  { name: 'TOXIC', colorHex: 0x52e052, accentHex: 0x162418, leadS: 46, amp: 9.5, phase: 3.3 },
  { name: 'SOLAR', colorHex: 0xff9f1c, accentHex: 0x1d1a16, leadS: 12, amp: 13.0, phase: 4.7 },
  { name: 'PHANTOM', colorHex: 0xb85cff, accentHex: 0xe8d5ff, leadS: 56, amp: 10.0, phase: 5.8 },
];

function hashRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCombatState(params: SeedParams): CombatState {
  return {
    active: false,
    bots: [],
    pickups: [],
    loadedPickupChunks: new Set<number>(),
    projectiles: [],
    blasts: [],
    activeWeapon: null,
    ammo: 0,
    fireCooldown: 0,
    recoil: 0,
    muzzleFlash: 0,
    lockedBotId: null,
    lockedBotDist: 0,
    playerHp: 100,
    playerMaxHp: 100,
    playerTimeSinceHit: 10,
    playerRegenerating: false,
    playerDead: false,
    targetingBotId: null,
    targetingBotName: '',
    targetLockProgress: 0,
    botAttackCooldown: 3.2,
    botLockBeepTimer: 0,
    playerHitFlash: 0,
    playerHitCooldown: 0,
    koCount: 0,
    combatScore: 0,
    hitMarkerTimer: 0,
    nextProjId: 1,
    nextBlastId: 1,
    _sample: sampleTerrain(params, 0, 0, undefined, true),
  };
}

export function resetCombatState(cs: CombatState, params: SeedParams, enabled: boolean): void {
  cs.active = enabled;
  cs.bots.length = 0;
  cs.pickups.length = 0;
  cs.loadedPickupChunks.clear();
  cs.projectiles.length = 0;
  cs.blasts.length = 0;
  cs.activeWeapon = null;
  cs.ammo = 0;
  cs.fireCooldown = 0;
  cs.recoil = 0;
  cs.muzzleFlash = 0;
  cs.lockedBotId = null;
  cs.lockedBotDist = 0;
  cs.playerHp = 100;
  cs.playerMaxHp = 100;
  cs.playerTimeSinceHit = 10;
  cs.playerRegenerating = false;
  cs.playerDead = false;
  cs.targetingBotId = null;
  cs.targetingBotName = '';
  cs.targetLockProgress = 0;
  cs.botAttackCooldown = 3.2;
  cs.botLockBeepTimer = 0;
  cs.playerHitFlash = 0;
  cs.playerHitCooldown = 0;
  cs.koCount = 0;
  cs.combatScore = 0;
  cs.hitMarkerTimer = 0;

  if (!enabled) return;

  for (let i = 0; i < BOT_ROSTER.length; i++) {
    const r = BOT_ROSTER[i];
    const s = 14 + r.leadS * 0.85;
    const c = centerAt(params, s, true);
    const x = c.x + Math.sin(r.phase) * 7.5;
    const smp = sampleTerrain(params, x, s, cs._sample, true);
    cs.bots.push({
      id: i + 1,
      name: r.name,
      colorHex: r.colorHex,
      accentHex: r.accentHex,
      s,
      x,
      y: smp.y,
      vy: 0,
      speed: 18 + i * 1.4,
      heading: Math.atan(c.dx),
      bank: 0,
      hp: 100,
      maxHp: 100,
      state: 'riding',
      stateTimer: 0,
      lanePhase: r.phase,
      laneAmp: r.amp,
      targetLeadS: r.leadS,
      ragdollVx: 0,
      ragdollVy: 0,
      ragdollVs: 0,
      ragdollSpinX: 0,
      ragdollSpinY: 0,
      ragdollRotX: 0,
      ragdollRotY: 0,
      hitFlash: 0,
      spawnShield: 0,
      timeSinceHit: 10,
    });
  }

  ensurePickupChunks(cs, params, 0);
}

const WEAPON_CYCLE: WeaponKind[] = ['bazooka', 'rifle', 'grenade'];

function ensurePickupChunks(cs: CombatState, params: SeedParams, playerS: number): void {
  const curChunk = Math.max(0, Math.floor(playerS / ENDLESS_CHUNK_LEN));
  const minChunk = Math.max(0, curChunk - 1);
  const maxChunk = curChunk + 2;

  // Prune old pickups behind player
  if (cs.pickups.length > 0) {
    cs.pickups = cs.pickups.filter((pk) => pk.chunkIdx >= minChunk);
    for (const c of cs.loadedPickupChunks) {
      if (c < minChunk) cs.loadedPickupChunks.delete(c);
    }
  }

  for (let idx = minChunk; idx <= maxChunk; idx++) {
    if (cs.loadedPickupChunks.has(idx)) continue;
    cs.loadedPickupChunks.add(idx);
    const rng = hashRng((params.rockSalt * 4999 + params.seed * 733 + idx * 9187) >>> 0);
    const sBase = idx * ENDLESS_CHUNK_LEN;

    // 3 weapon crates per 180 m chunk (~every 58 m, guaranteed first pickup early at ~42 m!)
    const offsets = idx === 0 ? [38, 96, 152] : [26 + rng() * 18, 86 + rng() * 18, 142 + rng() * 18];
    for (let slot = 0; slot < offsets.length; slot++) {
      const s = sBase + offsets[slot];
      const c = centerAt(params, s, true);
      const u = (rng() * 2 - 1) * 11.5; // inside fast wide couloir & side-banks
      const x = c.x + u;
      const smp = sampleTerrain(params, x, s, cs._sample, true);
      const kind = WEAPON_CYCLE[(idx * 3 + slot) % WEAPON_CYCLE.length];
      cs.pickups.push({
        id: idx * 10 + slot + 1,
        chunkIdx: idx,
        kind,
        x,
        s,
        y: smp.y + 1.15,
        collected: false,
      });
    }
  }
}

function knockoutBot(
  cs: CombatState,
  bot: BotRider,
  blastX: number,
  blastZ: number,
  playerAirborne: boolean,
  events: CombatEvents,
): void {
  if (bot.state !== 'riding') return;
  bot.state = 'ragdoll';
  bot.stateTimer = 1.85;
  bot.hp = 0;
  bot.hitFlash = 1.0;

  // Interrupt enemy lock immediately if we blasted the bot that was aiming at us!
  if (cs.targetingBotId === bot.id) {
    cs.targetingBotId = null;
    cs.targetingBotName = '';
    cs.targetLockProgress = 0;
    cs.botAttackCooldown = 2.6;
  }

  const dx = bot.x - blastX;
  const dz = -bot.s - blastZ;
  const dist = Math.max(0.5, Math.hypot(dx, dz));
  bot.ragdollVx = (dx / dist) * (9 + Math.random() * 5);
  bot.ragdollVy = 10.5 + Math.random() * 4.5;
  bot.ragdollVs = Math.max(6, bot.speed * 0.55 - (dz / dist) * 6);
  bot.ragdollSpinX = (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 5);
  bot.ragdollSpinY = (Math.random() < 0.5 ? -1 : 1) * (9 + Math.random() * 6);

  cs.koCount += 1;
  const pts = playerAirborne ? 500 : 300;
  cs.combatScore += pts;
  cs.hitMarkerTimer = 0.28;
  events.hitBot = true;
  events.koBotName = bot.name;
  events.koPoints += pts;
  if (playerAirborne) events.airborneKO = true;
}

/**
 * Rewards stomping snowboarding tricks while carrying a weapon:
 * +50% Armed Freestyle Score Bonus + Bonus Ammo Refill + Extra Speed Pop!
 */
export function applyArmedTrickBonus(
  cs: CombatState,
  player: SimState,
  baseTrickPoints: number,
): { bonusPoints: number; ammoAdded: number; weaponName: string } | null {
  if (!cs.active || !cs.activeWeapon) return null;
  const spec = WEAPON_SPECS[cs.activeWeapon];
  const bonusPoints = Math.max(100, Math.round((baseTrickPoints * 0.5) / 10) * 10);
  const ammoAdded = cs.activeWeapon === 'rifle' ? 8 : 1;
  cs.ammo += ammoAdded;
  cs.combatScore += bonusPoints;
  player.speed = Math.min(44.0, player.speed + 1.5);
  return { bonusPoints, ammoAdded, weaponName: spec.name };
}

function triggerBlast(
  cs: CombatState,
  x: number,
  y: number,
  z: number,
  radius: number,
  colorHex: number,
  owner: 'player' | 'bot',
  player: SimState,
  events: CombatEvents,
): void {
  cs.blasts.push({
    id: cs.nextBlastId++,
    x,
    y,
    z,
    radius,
    age: 0,
    maxAge: 0.65,
    colorHex,
  });
  events.exploded = true;

  if (owner === 'player') {
    for (let i = 0; i < cs.bots.length; i++) {
      const bot = cs.bots[i];
      if (bot.state !== 'riding' || bot.spawnShield > 0) continue;
      const dx = bot.x - x;
      const dy = bot.y + 0.9 - y;
      const dz = -bot.s - z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq <= radius * radius) {
        const distFrac = Math.sqrt(dSq) / Math.max(0.1, radius);
        const dmg = distFrac < 0.65 ? 100 : 65;
        bot.hp = Math.max(0, bot.hp - dmg);
        bot.timeSinceHit = 0;
        bot.hitFlash = 1.0;
        cs.hitMarkerTimer = 0.22;
        events.hitBot = true;
        if (bot.hp <= 0) {
          knockoutBot(cs, bot, x, z, player.airborne, events);
        }
      }
    }
  } else if (cs.playerHitCooldown <= 0) {
    const dx = player.x - x;
    const dy = player.y + 0.9 - y;
    const dz = -player.s - z;
    const playerBlastR = radius * 0.58;
    if (dx * dx + dy * dy + dz * dz <= playerBlastR * playerBlastR) {
      applyBotHitToPlayer(cs, player, x, 38, events);
    }
  }
}

function applyBotHitToPlayer(
  cs: CombatState,
  player: SimState,
  srcX: number,
  damage: number,
  events: CombatEvents,
): void {
  if (cs.playerHitCooldown > 0 || cs.playerDead) return;
  const pushSign = player.x >= srcX ? 1 : -1;
  player.speed = Math.max(7.5, player.speed * 0.72);
  player.heading = Math.max(-1.0, Math.min(1.0, player.heading + pushSign * 0.2));
  player.chatter = 1.0;
  player.comboCount = 0;
  player.lastRockHitTime = player.time;
  cs.playerHp = Math.max(0, cs.playerHp - damage);
  cs.playerTimeSinceHit = 0;
  cs.playerRegenerating = false;
  cs.playerHitFlash = 1.0;
  cs.playerHitCooldown = 0.85; // short anti-multi-frame grace so rapid bot fire can finish player if they don't dodge!
  events.playerHitByBot = true;
  if (cs.playerHp <= 0) {
    cs.playerDead = true;
    cs.targetingBotId = null;
    cs.targetLockProgress = 0;
    events.playerDead = true;
  }
}

export interface CombatInput {
  fireHeld: boolean;
  fireJustPressed: boolean;
  dropJustPressed: boolean;
  /** World-space aim origin (player POV camera / helmet) */
  aimOriginX: number;
  aimOriginY: number;
  aimOriginZ: number;
  /** Normalized world-space forward aim direction */
  aimDirX: number;
  aimDirY: number;
  aimDirZ: number;
}

export function stepCombat(
  cs: CombatState,
  player: SimState,
  params: SeedParams,
  input: CombatInput,
  dt: number,
): CombatEvents {
  const events: CombatEvents = {
    pickedWeapon: null,
    weaponDepleted: false,
    firedWeapon: null,
    hitBot: false,
    koBotName: null,
    koPoints: 0,
    airborneKO: false,
    exploded: false,
    botLockBeep: false,
    botFiredAtPlayer: false,
    playerHitByBot: false,
    playerDead: false,
  };
  if (!cs.active || cs.playerDead) return events;

  ensurePickupChunks(cs, params, player.s);

  cs.fireCooldown = Math.max(0, cs.fireCooldown - dt);
  cs.recoil *= Math.exp(-15 * dt);
  cs.muzzleFlash *= Math.exp(-26 * dt);
  cs.hitMarkerTimer = Math.max(0, cs.hitMarkerTimer - dt);
  cs.playerHitFlash = Math.max(0, cs.playerHitFlash - dt * 2.4);
  cs.playerHitCooldown = Math.max(0, cs.playerHitCooldown - dt);
  cs.botAttackCooldown = Math.max(0, cs.botAttackCooldown - dt);

  // Player health regeneration when actively dodging & riding cleanly for 3.5 seconds!
  cs.playerTimeSinceHit += dt;
  if (cs.playerHp < cs.playerMaxHp && cs.playerTimeSinceHit >= 3.5) {
    cs.playerHp = Math.min(cs.playerMaxHp, cs.playerHp + 11.5 * dt);
    cs.playerRegenerating = true;
  } else {
    cs.playerRegenerating = false;
  }

  // Drop weapon manually (Q)
  if (input.dropJustPressed && cs.activeWeapon) {
    cs.activeWeapon = null;
    cs.ammo = 0;
    events.weaponDepleted = true;
  }

  // 1) Weapon Pickup collision check
  for (let i = 0; i < cs.pickups.length; i++) {
    const pk = cs.pickups[i];
    if (pk.collected) continue;
    const ds = pk.s - player.s;
    if (ds > 4 || ds < -4) continue;
    const dx = pk.x - player.x;
    const dy = pk.y - (player.y + 0.9);
    if (dx * dx + ds * ds < 3.1 * 3.1 && Math.abs(dy) < 3.2) {
      pk.collected = true;
      const spec = WEAPON_SPECS[pk.kind];
      cs.activeWeapon = pk.kind;
      cs.ammo = spec.ammo;
      cs.fireCooldown = 0.14;
      events.pickedWeapon = pk.kind;
      break;
    }
  }

  // 2) Update AI Rival Bots (carving pack, rubber-banding, ragdoll knockouts, 6 s respawn!)
  for (let i = 0; i < cs.bots.length; i++) {
    const bot = cs.bots[i];
    bot.hitFlash = Math.max(0, bot.hitFlash - dt * 4.5);
    bot.spawnShield = Math.max(0, bot.spawnShield - dt);
    bot.timeSinceHit += dt;
    // Wounded bots also regenerate HP if player fails to finish them off within 4 seconds!
    if (bot.state === 'riding' && bot.hp < bot.maxHp && bot.timeSinceHit >= 4.0) {
      bot.hp = Math.min(bot.maxHp, bot.hp + 12.0 * dt);
    }

    if (bot.state === 'ragdoll') {
      bot.stateTimer -= dt;
      bot.x += bot.ragdollVx * dt;
      bot.s += bot.ragdollVs * dt;
      bot.ragdollVy -= 18 * dt;
      bot.y += bot.ragdollVy * dt;
      bot.ragdollRotX += bot.ragdollSpinX * dt;
      bot.ragdollRotY += bot.ragdollSpinY * dt;
      const gnd = sampleTerrain(params, bot.x, bot.s, cs._sample, true).y;
      if (bot.y < gnd) {
        bot.y = gnd;
        bot.ragdollVy = Math.abs(bot.ragdollVy) * 0.35;
        bot.ragdollVx *= 0.6;
        bot.ragdollVs *= 0.72;
      }
      if (bot.stateTimer <= 0) {
        bot.state = 'respawning';
        bot.stateTimer = 4.2; // returns onto the slope shortly after!
      }
      continue;
    }

    if (bot.state === 'respawning') {
      bot.stateTimer -= dt;
      if (bot.stateTimer <= 0) {
        // Re-enter the slope smoothly ahead (or rushing past from behind) with brief spawn shimmer
        const ahead = Math.random() < 0.72;
        bot.s = Math.max(20, player.s + (ahead ? 64 + Math.random() * 22 : -16));
        const c = centerAt(params, bot.s, true);
        bot.x = c.x + (Math.random() * 2 - 1) * 11;
        const smp = sampleTerrain(params, bot.x, bot.s, cs._sample, true);
        bot.y = smp.y;
        bot.vy = 0;
        bot.speed = Math.max(18, player.speed * (ahead ? 0.92 : 1.18));
        bot.heading = Math.atan(c.dx);
        bot.bank = 0;
        bot.hp = bot.maxHp;
        bot.timeSinceHit = 10;
        bot.ragdollRotX = 0;
        bot.ragdollRotY = 0;
        bot.spawnShield = 0.85;
        bot.state = 'riding';
      }
      continue;
    }

    // Active riding AI: weave across the wide canyon & side-banks + smart rubber-banding!
    const desiredS = player.s + bot.targetLeadS;
    const gap = desiredS - bot.s; // positive = bot should speed up, negative = ease up
    const targetSpeed = Math.max(15, Math.min(41.5, player.speed + gap * 0.28 + Math.sin(player.time * 0.7 + bot.id) * 2.2));
    bot.speed += (targetSpeed - bot.speed) * Math.min(1, dt * 2.4);

    // Smooth sinusoidal freeride carving line inside the 45 m canyon
    const lookS = bot.s + 14;
    const cAhead = centerAt(params, lookS, true);
    const targetU = Math.sin(bot.s * 0.022 + bot.lanePhase) * bot.laneAmp;
    const targetX = cAhead.x + targetU;
    const desiredHeading = Math.max(-0.85, Math.min(0.85, Math.atan2(targetX - bot.x, 14)));
    const headDiff = desiredHeading - bot.heading;
    const desiredBank = Math.max(-0.85, Math.min(0.85, headDiff * 1.9));
    bot.bank += (desiredBank - bot.bank) * Math.min(1, dt * 7.5);
    bot.heading += headDiff * Math.min(1, dt * 4.2);

    bot.x += Math.sin(bot.heading) * bot.speed * dt;
    bot.s += Math.cos(bot.heading) * bot.speed * dt;

    // Keep inside wide endless canyon
    const smp = sampleTerrain(params, bot.x, bot.s, cs._sample, true);
    const u = bot.x - smp.cx;
    if (Math.abs(u) > ENDLESS_WALL_HARD_X - 2) {
      bot.x = smp.cx + Math.sign(u) * (ENDLESS_WALL_HARD_X - 2);
    }
    bot.y = smp.y;

    // If bot somehow fell > 45 m behind player, teleport smoothly back into the chase ahead
    if (bot.s < player.s - 45) {
      bot.s = player.s + 68 + Math.random() * 18;
      const rc = centerAt(params, bot.s, true);
      bot.x = rc.x + (Math.random() * 2 - 1) * 10;
      bot.y = sampleTerrain(params, bot.x, bot.s, cs._sample, true).y;
      bot.speed = Math.max(18, player.speed * 0.96);
    }
  }

  // 2.5) Rival Bot Targeting & Return Fire (fair telegraphed red-border lock-on warning!)
  if (cs.targetingBotId !== null) {
    const shooter = cs.bots.find((b) => b.id === cs.targetingBotId);
    const distS = shooter ? shooter.s - player.s : 999;
    if (!shooter || shooter.state !== 'riding' || distS < -18 || distS > 75) {
      // Bot knocked out or out of range -> clear warning!
      cs.targetingBotId = null;
      cs.targetingBotName = '';
      cs.targetLockProgress = 0;
      cs.botAttackCooldown = 2.0;
    } else {
      // Charge lock-on over 1.35 s with escalating radar warning beeps!
      cs.targetLockProgress = Math.min(1, cs.targetLockProgress + dt / 1.35);
      cs.botLockBeepTimer -= dt;
      if (cs.botLockBeepTimer <= 0) {
        events.botLockBeep = true;
        cs.botLockBeepTimer = Math.max(0.11, 0.34 - cs.targetLockProgress * 0.22);
      }
      if (cs.targetLockProgress >= 1) {
        // Fire hostile rocket or 3-round tracer burst at player's current trajectory (dodgeable by carving/jumping!)
        const isRocket = shooter.id % 2 === 1;
        const projSpd = isRocket ? 56 : 82;
        const origX = shooter.x;
        const origY = shooter.y + 1.25;
        const origZ = -shooter.s;
        const dist = Math.max(4, Math.hypot(player.x - origX, player.y + 0.9 - origY, -player.s - origZ));
        const tFlight = dist / projSpd;
        // Modest 45% lead so hard carving or Ollie cleanly dodges the shot!
        const aimX = player.x + Math.sin(player.heading) * player.speed * tFlight * 0.45;
        const aimS = player.s + Math.cos(player.heading) * player.speed * tFlight * 0.45;
        const aimY = sampleTerrain(params, aimX, aimS, cs._sample, true).y + 0.95;
        const dx = aimX - origX;
        const dy = aimY - origY;
        const dz = -aimS - origZ;
        const inv = 1 / Math.max(0.001, Math.hypot(dx, dy, dz));

        const burstCount = isRocket ? 1 : 3;
        for (let k = 0; k < burstCount; k++) {
          const spread = isRocket ? 0 : (k - 1) * 0.032;
          cs.projectiles.push({
            id: cs.nextProjId++,
            owner: 'bot',
            kind: isRocket ? 'bazooka' : 'rifle',
            x: origX,
            y: origY,
            z: origZ,
            vx: (dx * inv + spread) * projSpd,
            vy: dy * inv * projSpd,
            vz: dz * inv * projSpd,
            age: -k * 0.055,
            maxAge: 2.2,
            bounces: 0,
            alive: true,
          });
        }
        events.botFiredAtPlayer = true;
        cs.targetingBotId = null;
        cs.targetingBotName = '';
        cs.targetLockProgress = 0;
        cs.botAttackCooldown = 2.8 + Math.random() * 1.8;
      }
    }
  } else if (cs.botAttackCooldown <= 0 && cs.playerHitCooldown <= 0 && player.s > 35) {
    // Pick a riding bot within combat range to lock onto player
    const candidates = cs.bots.filter(
      (b) => b.state === 'riding' && b.spawnShield <= 0 && b.s - player.s > -10 && b.s - player.s < 62,
    );
    if (candidates.length > 0) {
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      cs.targetingBotId = chosen.id;
      cs.targetingBotName = chosen.name;
      cs.targetLockProgress = 0.05;
      cs.botLockBeepTimer = 0.05;
    } else {
      cs.botAttackCooldown = 1.0;
    }
  }

  // 3) Smart Target-Assist Lock-On inside aiming cone (makes high-speed POV combat feel snappy!)
  cs.lockedBotId = null;
  cs.lockedBotDist = 0;
  let bestScore = Infinity;
  let lockedBot: BotRider | null = null;
  if (cs.activeWeapon) {
    for (let i = 0; i < cs.bots.length; i++) {
      const bot = cs.bots[i];
      if (bot.state !== 'riding') continue;
      const dx = bot.x - input.aimOriginX;
      const dy = bot.y + 1.0 - input.aimOriginY;
      const dz = -bot.s - input.aimOriginZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 2.5 || dist > 125) continue;
      const invD = 1 / dist;
      const dot = (dx * input.aimDirX + dy * input.aimDirY + dz * input.aimDirZ) * invD;
      // ~11 degree generous high-speed alpine aim cone
      if (dot > 0.98) {
        const angScore = (1 - dot) * 600 + dist * 0.15;
        if (angScore < bestScore) {
          bestScore = angScore;
          lockedBot = bot;
          cs.lockedBotId = bot.id;
          cs.lockedBotDist = dist;
        }
      }
    }
  }

  // 4) Firing Active Weapon (Left Click / Hold for Rifle / F / E)
  if (cs.activeWeapon && cs.ammo > 0 && cs.fireCooldown <= 0) {
    const spec = WEAPON_SPECS[cs.activeWeapon];
    const wantsFire = cs.activeWeapon === 'rifle' ? input.fireHeld || input.fireJustPressed : input.fireJustPressed || input.fireHeld;
    if (wantsFire) {
      cs.ammo -= 1;
      cs.fireCooldown = spec.cooldown;
      cs.recoil = cs.activeWeapon === 'rifle' ? 0.55 : 1.0;
      cs.muzzleFlash = cs.activeWeapon === 'grenade' ? 0 : 1.0;
      events.firedWeapon = cs.activeWeapon;

      // Compute launch direction (with predictive lead toward locked bot if inside crosshair!)
      let dirX = input.aimDirX;
      let dirY = input.aimDirY;
      let dirZ = input.aimDirZ;

      const projSpeed =
        cs.activeWeapon === 'rifle'
          ? 165
          : cs.activeWeapon === 'bazooka'
            ? 88
            : Math.max(36, player.speed + 26);

      if (lockedBot) {
        const tFlight = cs.lockedBotDist / projSpeed;
        const leadX = lockedBot.x + Math.sin(lockedBot.heading) * lockedBot.speed * tFlight * 0.72;
        const leadS = lockedBot.s + Math.cos(lockedBot.heading) * lockedBot.speed * tFlight * 0.72;
        const leadY = sampleTerrain(params, leadX, leadS, cs._sample, true).y + 1.05;
        const lx = leadX - input.aimOriginX;
        const ly = leadY - input.aimOriginY + (cs.activeWeapon === 'grenade' ? 0.5 * 14.5 * tFlight * tFlight : 0);
        const lz = -leadS - input.aimOriginZ;
        const len = Math.max(0.001, Math.hypot(lx, ly, lz));
        dirX = lx / len;
        dirY = ly / len;
        dirZ = lz / len;
      }

      // Slight right-hand muzzle offset from camera
      const rightX = -dirZ;
      const rightZ = dirX;
      const rLen = Math.max(0.001, Math.hypot(rightX, rightZ));
      const spawnX = input.aimOriginX + (rightX / rLen) * 0.24 + dirX * 0.9;
      const spawnY = input.aimOriginY - 0.16 + dirY * 0.9;
      const spawnZ = input.aimOriginZ + (rightZ / rLen) * 0.24 + dirZ * 0.9;

      const vx = dirX * projSpeed + (cs.activeWeapon === 'rifle' ? (Math.random() - 0.5) * 1.4 : 0);
      const vy = dirY * projSpeed + (cs.activeWeapon === 'grenade' && !lockedBot ? 8.2 : 0);
      const vz = dirZ * projSpeed;

      cs.projectiles.push({
        id: cs.nextProjId++,
        owner: 'player',
        kind: cs.activeWeapon,
        x: spawnX,
        y: spawnY,
        z: spawnZ,
        vx,
        vy,
        vz,
        age: 0,
        maxAge: cs.activeWeapon === 'rifle' ? 1.15 : cs.activeWeapon === 'bazooka' ? 2.1 : 1.45,
        bounces: 0,
        alive: true,
      });

      if (cs.ammo <= 0) {
        cs.activeWeapon = null;
        events.weaponDepleted = true;
      }
    }
  }

  // 5) Step Active Projectiles (Player Rockets/Bullets/Grenades + Hostile Bot Fire!)
  for (let i = 0; i < cs.projectiles.length; i++) {
    const p = cs.projectiles[i];
    if (!p.alive) continue;
    p.age += dt;
    if (p.age < 0) continue; // staggered burst delay
    if (p.age >= p.maxAge) {
      p.alive = false;
      if (p.kind === 'bazooka') {
        triggerBlast(cs, p.x, p.y, p.z, 8.8, p.owner === 'bot' ? 0xff2233 : 0xff6224, p.owner, player, events);
      } else if (p.kind === 'grenade') {
        triggerBlast(cs, p.x, p.y, p.z, 9.6, 0x56f06a, p.owner, player, events);
      }
      continue;
    }

    const grav = p.kind === 'grenade' ? 16.5 : p.kind === 'bazooka' ? 1.4 : 0.8;
    p.vy -= grav * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    let hitDirect = false;
    if (p.owner === 'player') {
      const hitRad = p.kind === 'rifle' ? 1.55 : 2.15;
      for (let b = 0; b < cs.bots.length; b++) {
        const bot = cs.bots[b];
        if (bot.state !== 'riding' || bot.spawnShield > 0) continue;
        const dx = p.x - bot.x;
        const dy = p.y - (bot.y + 1.0);
        const dz = p.z - -bot.s;
        if (dx * dx + dy * dy + dz * dz < hitRad * hitRad) {
          hitDirect = true;
          p.alive = false;
          if (p.kind === 'rifle') {
            bot.hp = Math.max(0, bot.hp - 36);
            bot.timeSinceHit = 0;
            bot.hitFlash = 1.0;
            cs.hitMarkerTimer = 0.18;
            events.hitBot = true;
            if (bot.hp <= 0) {
              knockoutBot(cs, bot, p.x, p.z, player.airborne, events);
            } else {
              bot.speed = Math.max(12, bot.speed * 0.88);
            }
          } else if (p.kind === 'bazooka') {
            triggerBlast(cs, p.x, p.y, p.z, 8.8, 0xff6224, 'player', player, events);
          } else {
            triggerBlast(cs, p.x, p.y, p.z, 9.6, 0x56f06a, 'player', player, events);
          }
          break;
        }
      }
    } else if (cs.playerHitCooldown <= 0) {
      // Hostile bot projectile vs player check
      const hitRad = p.kind === 'bazooka' ? 1.9 : 1.35;
      const dx = p.x - player.x;
      const dy = p.y - (player.y + 0.95);
      const dz = p.z - -player.s;
      if (dx * dx + dy * dy + dz * dz < hitRad * hitRad) {
        hitDirect = true;
        p.alive = false;
        if (p.kind === 'bazooka') {
          triggerBlast(cs, p.x, p.y, p.z, 7.2, 0xff2233, 'bot', player, events);
        } else {
          applyBotHitToPlayer(cs, player, p.x, 22, events);
        }
      }
    }
    if (hitDirect) continue;

    // Terrain impact / grenade snow bounce
    const gnd = sampleTerrain(params, p.x, Math.max(0, -p.z), cs._sample, true).y;
    if (p.y <= gnd + 0.12) {
      if (p.kind === 'grenade' && p.bounces < 2) {
        p.y = gnd + 0.16;
        p.vy = Math.abs(p.vy) * 0.52 + 2.4;
        p.vx *= 0.82;
        p.vz *= 0.82;
        p.bounces += 1;
      } else {
        p.alive = false;
        if (p.kind === 'bazooka') {
          triggerBlast(cs, p.x, gnd + 0.5, p.z, p.owner === 'bot' ? 7.2 : 8.8, p.owner === 'bot' ? 0xff2233 : 0xff6224, p.owner, player, events);
        } else if (p.kind === 'grenade') {
          triggerBlast(cs, p.x, gnd + 0.5, p.z, 9.6, 0x56f06a, p.owner, player, events);
        }
      }
    }
  }
  if (cs.projectiles.length > 0) {
    cs.projectiles = cs.projectiles.filter((p) => p.alive);
  }

  // 6) Advance active blast shockwaves
  for (let i = 0; i < cs.blasts.length; i++) {
    cs.blasts[i].age += dt;
  }
  if (cs.blasts.length > 0) {
    cs.blasts = cs.blasts.filter((b) => b.age < b.maxAge);
  }

  return events;
}
