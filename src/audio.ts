/**
 * Realistic Studio-Recorded Audio Engine for STARPETS SNOWGAMES:
 * - Zero 8-bit chiptune oscillators! Streams real studio-produced orchestral/cinematic
 *   chase music (`pursuit_music.mp3` for Bot Chase, `chase_music.mp3` for Freeride/Race)
 *   routed through live Web Audio dynamic filters (muffled in Menu, bright at 140 km/h,
 *   airy sweep in Big Air!).
 * - Real CC0 recorded combat SFX (`ak47_shot.mp3`, `ak47_reload.mp3`, `rpg_shot.mp3`,
 *   `grenade_throw.mp3`, `explosion.mp3`, `flashbang_boom.mp3`) decoded into Web Audio
 *   AudioBuffers for zero-latency polyphonic playback with natural pitch variation.
 * - Continuous filtered snow carving, powder drag, alpine wind, and Shift Nitro jet roar.
 */

import type { SimState } from './sim.ts';

type SfxKey = 'ak47' | 'reload' | 'rpg' | 'grenade' | 'explosion' | 'boom';

const SFX_URLS: Record<SfxKey, string> = {
  ak47: './assets/audio/ak47_shot.mp3',
  reload: './assets/audio/ak47_reload.mp3',
  rpg: './assets/audio/rpg_shot.mp3',
  grenade: './assets/audio/grenade_throw.mp3',
  explosion: './assets/audio/explosion.mp3',
  boom: './assets/audio/flashbang_boom.mp3',
};

const MUSIC_URLS = {
  freeride: './assets/audio/chase_music.mp3?v=funkorama',
  combat: './assets/audio/pursuit_music.mp3',
};

export class SnowAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private sfxRawBuffers = new Map<SfxKey, ArrayBuffer>();
  private sfxLoading = false;
  private preloadPromise: Promise<void> | null = null;

  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicHpFilter: BiquadFilterNode | null = null;

  private musicEl: HTMLAudioElement | null = null;
  private musicMode: 'freeride' | 'combat' = 'freeride';

  private carveFilter: BiquadFilterNode | null = null;
  private carveGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private boostFilter: BiquadFilterNode | null = null;
  private boostGain: GainNode | null = null;

  private enabled = false;
  private userMuted = false;
  private lastRockHit = -10;
  private lastTrickId = 0;
  private lastBoostPickups = 0;
  private prevAirborne = false;
  private finishedPlayed = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  setMusicMode(mode: 'freeride' | 'combat'): void {
    if (this.musicMode === mode) return;
    this.musicMode = mode;
    if (this.musicEl) {
      const nextUrl = MUSIC_URLS[mode];
      const wasPlaying = this.enabled;
      this.musicEl.pause();
      this.musicEl.src = nextUrl;
      this.musicEl.currentTime = 0;
      if (wasPlaying) {
        void this.musicEl.play().catch(() => {});
      }
    }
  }

  enableAutoIfUnset(): boolean {
    if (this.userMuted) return this.enabled;
    if (!this.enabled) {
      this.setEnabled(true);
    }
    return this.enabled;
  }

  toggle(): boolean {
    const next = !this.enabled;
    this.userMuted = !next;
    this.setEnabled(next);
    return this.enabled;
  }

  private setEnabled(on: boolean): void {
    if (on && !this.ctx) {
      this.init();
    }
    this.enabled = on;
    if (this.ctx) {
      if (on && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.06);
      }
    }
    if (this.musicEl) {
      if (on) {
        void this.musicEl.play().catch(() => {});
      } else {
        this.musicEl.pause();
      }
    }
  }

  private init(): void {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    // Shared white noise buffer ONLY for natural alpine snow carving, wind rush, and jet boost
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Master dynamics compressor so studio music + punchy gunfire + explosions glue cleanly
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 16;
    comp.ratio.value = 4.5;
    comp.attack.value = 0.003;
    comp.release.value = 0.14;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(comp);
    comp.connect(ctx.destination);

    // --- SFX & Environmental Snow Bus ---
    const sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.88;
    sfxGain.connect(master);

    const carveSrc = ctx.createBufferSource();
    carveSrc.buffer = noiseBuffer;
    carveSrc.loop = true;
    const carveFilter = ctx.createBiquadFilter();
    carveFilter.type = 'bandpass';
    carveFilter.frequency.value = 1200;
    carveFilter.Q.value = 1.6;
    const carveGain = ctx.createGain();
    carveGain.gain.value = 0;
    carveSrc.connect(carveFilter);
    carveFilter.connect(carveGain);
    carveGain.connect(sfxGain);
    carveSrc.start();

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 320;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(sfxGain);
    windSrc.start();

    // Nitro Shift jet-afterburner whoosh
    const boostSrc = ctx.createBufferSource();
    boostSrc.buffer = noiseBuffer;
    boostSrc.loop = true;
    const boostFilter = ctx.createBiquadFilter();
    boostFilter.type = 'bandpass';
    boostFilter.frequency.value = 560;
    boostFilter.Q.value = 1.2;
    const boostGain = ctx.createGain();
    boostGain.gain.value = 0;
    boostSrc.connect(boostFilter);
    boostFilter.connect(boostGain);
    boostGain.connect(sfxGain);
    boostSrc.start();

    // --- Real Studio Chase Music Stream routed through live Web Audio Filters! ---
    const musicEl = new Audio(MUSIC_URLS[this.musicMode]);
    musicEl.loop = true;
    musicEl.preload = 'auto';
    musicEl.crossOrigin = 'anonymous';

    const musicGain = ctx.createGain();
    musicGain.gain.value = 0.48;

    const musicHpFilter = ctx.createBiquadFilter();
    musicHpFilter.type = 'highpass';
    musicHpFilter.frequency.value = 24;

    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 16000;

    try {
      const mediaSrc = ctx.createMediaElementSource(musicEl);
      mediaSrc.connect(musicHpFilter);
      musicHpFilter.connect(musicFilter);
      musicFilter.connect(musicGain);
      musicGain.connect(master);
    } catch {
      // Fallback: let HTMLAudioElement play directly if MediaElementSource fails
      musicEl.volume = 0.42;
    }

    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;
    this.masterGain = master;
    this.sfxGain = sfxGain;
    this.musicGain = musicGain;
    this.musicFilter = musicFilter;
    this.musicHpFilter = musicHpFilter;
    this.musicEl = musicEl;
    this.carveFilter = carveFilter;
    this.carveGain = carveGain;
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.boostFilter = boostFilter;
    this.boostGain = boostGain;

    this.loadRealSfxSamples();
  }

  /**
   * Prefetches all SFX samples (into raw ArrayBuffers for instant Web Audio decode)
   * and warms browser HTTP cache for studio slope/combat music before the Start screen appears.
   */
  preloadAssets(): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise;
    const sfxJobs = (Object.keys(SFX_URLS) as SfxKey[]).map((key) =>
      fetch(SFX_URLS[key])
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          if (buf) this.sfxRawBuffers.set(key, buf);
        })
        .catch(() => {}),
    );
    const musicJobs = Object.values(MUSIC_URLS).map((url) =>
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => {}),
    );
    this.preloadPromise = Promise.all([...sfxJobs, ...musicJobs]).then(() => {});
    return this.preloadPromise;
  }

  private loadRealSfxSamples(): void {
    if (!this.ctx || this.sfxLoading) return;
    this.sfxLoading = true;
    const ctx = this.ctx;

    (Object.keys(SFX_URLS) as SfxKey[]).forEach((key) => {
      const cached = this.sfxRawBuffers.get(key);
      const bufPromise = cached
        ? Promise.resolve(cached.slice(0))
        : fetch(SFX_URLS[key]).then((res) =>
            res.ok ? res.arrayBuffer() : Promise.reject(new Error('HTTP ' + res.status)),
          );
      bufPromise
        .then((buf) => ctx.decodeAudioData(buf))
        .then((decoded) => {
          this.sfxBuffers.set(key, decoded);
        })
        .catch(() => {});
    });
  }

  private playBuffer(key: SfxKey, volume = 0.85, rateMin = 0.96, rateMax = 1.04, lowpassHz = 0): boolean {
    if (!this.ctx || !this.sfxGain || !this.enabled) return false;
    const buf = this.sfxBuffers.get(key);
    if (!buf) return false;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rateMin + Math.random() * (rateMax - rateMin);
    const g = this.ctx.createGain();
    g.gain.value = volume;

    if (lowpassHz > 0) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpassHz;
      src.connect(lp);
      lp.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(this.sfxGain);
    src.start(now);
    return true;
  }

  reset(): void {
    this.finishedPlayed = false;
    this.lastRockHit = -10;
    this.lastTrickId = 0;
    this.lastBoostPickups = 0;
    this.prevAirborne = false;
  }

  update(state: SimState, playing: boolean): void {
    if (
      !this.ctx ||
      !this.enabled ||
      !this.carveFilter ||
      !this.carveGain ||
      !this.windFilter ||
      !this.windGain ||
      !this.musicFilter ||
      !this.musicHpFilter ||
      !this.musicGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const spdNorm = Math.min(1.35, Math.max(0, state.speed - 10) / 26);
    const active = playing && !state.finished;
    const bigAir = active && state.airborne && state.airHeight > 1.2;

    // 1) Subtle cinematic filtering on the real recorded chase music (warm in Menu, wide-open at high speed, airy in Big Air!)
    const targetLp = !active ? 1100 : bigAir ? 15000 : 8500 + spdNorm * 8000;
    const targetHp = bigAir ? 260 : 24;
    const targetMusicVol = !active ? 0.28 : 0.48 + state.boostVisual * 0.1;
    this.musicFilter.frequency.setTargetAtTime(targetLp, now, 0.15);
    this.musicHpFilter.frequency.setTargetAtTime(targetHp, now, 0.1);
    this.musicGain.gain.setTargetAtTime(targetMusicVol, now, 0.12);

    // 2) Natural alpine wind, edge carving & Shift Nitro jet whoosh
    this.windFilter.frequency.setTargetAtTime(200 + spdNorm * 480 + state.boostVisual * 420, now, 0.08);
    this.windGain.gain.setTargetAtTime(active ? 0.04 + spdNorm * 0.13 + state.boostVisual * 0.1 : 0.01, now, 0.08);
    if (this.boostFilter && this.boostGain) {
      this.boostFilter.frequency.setTargetAtTime(480 + spdNorm * 620 + state.boostVisual * 500, now, 0.06);
      this.boostGain.gain.setTargetAtTime(active && state.boostActive ? 0.24 : 0, now, 0.05);
    }
    if (state.boostPickupCount > this.lastBoostPickups) {
      this.lastBoostPickups = state.boostPickupCount;
      this.playBoostPickup();
    }

    const onGround = !state.airborne && active;
    const edgeLoad = Math.abs(state.bank);
    const targetFreq = state.powderRatio > 0.4 ? 420 + spdNorm * 300 : 1000 + edgeLoad * 1800 + spdNorm * 500;
    const targetQ = state.powderRatio > 0.4 ? 0.7 : 2.1;
    const targetVol = onGround ? Math.min(0.28, (0.04 + edgeLoad * 0.18 + state.powderRatio * 0.15) * Math.max(0.35, spdNorm)) : 0;
    this.carveFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);
    this.carveFilter.Q.setTargetAtTime(targetQ, now, 0.06);
    this.carveGain.gain.setTargetAtTime(targetVol, now, 0.05);

    // 3) Soft muffled snow landing thump
    if (this.prevAirborne && !state.airborne && active) {
      this.playSoftSub(95, 38, 0.12, 0.26);
    }
    this.prevAirborne = state.airborne;

    // 4) Clean Trick Stomp subtle chime
    if (state.lastTrickId !== this.lastTrickId) {
      this.lastTrickId = state.lastTrickId;
      if (state.lastTrickClean) {
        this.playSoftChime(587.33, 0.16, 0.16);
        setTimeout(() => this.playSoftChime(880.0, 0.22, 0.14), 55);
      } else {
        this.playSoftSub(110, 40, 0.18, 0.34);
      }
    }

    // 5) Rock/Obstacle impact
    if (state.lastRockHitTime > this.lastRockHit) {
      this.lastRockHit = state.lastRockHitTime;
      this.playSoftSub(105, 38, 0.16, 0.38);
    }

    // 6) Finish chord
    if (state.finished && !this.finishedPlayed) {
      this.finishedPlayed = true;
      this.playSoftChime(587.33, 0.26, 0.18);
      setTimeout(() => this.playSoftChime(880.0, 0.35, 0.18), 90);
    }
  }

  playWeaponPickup(): void {
    // Real metallic AK-47 bolt-rack & reload sound!
    if (!this.playBuffer('reload', 0.72, 0.98, 1.04)) {
      this.playSoftChime(520, 0.12, 0.16);
    }
  }

  playWeaponFire(kind: 'bazooka' | 'rifle' | 'grenade', isEnemy = false): void {
    const vol = isEnemy ? 0.38 : 0.82;
    const lp = isEnemy ? 2600 : 0; // distant enemy fire sounds slightly farther across the alpine valley!
    if (kind === 'rifle') {
      if (!this.playBuffer('ak47', vol, 0.94, 1.07, lp)) {
        this.playNoiseBurst(0.06, 2200, vol * 0.6);
      }
    } else if (kind === 'bazooka') {
      if (!this.playBuffer('rpg', vol * 1.05, 0.95, 1.04, lp)) {
        this.playSoftSub(130, 38, 0.25, 0.48);
      }
    } else {
      if (!this.playBuffer('grenade', vol * 0.9, 0.96, 1.05, lp)) {
        this.playNoiseBurst(0.09, 1200, 0.25);
      }
    }
  }

  playExplosion(): void {
    // Layered REAL explosion + deep concussion boom for cinematic alpine punch!
    const playedMain = this.playBuffer('explosion', 0.95, 0.88, 1.04);
    this.playBuffer('boom', 0.55, 0.78, 0.92, 1800);
    if (!playedMain) {
      this.playSoftSub(90, 26, 0.45, 0.65);
      this.playNoiseBurst(0.45, 900, 0.5);
    }
  }

  playHitTick(): void {
    // Crisp tactile modern FPS hitmarker tick (filtered short snap, NOT 8-bit square!)
    this.playNoiseBurst(0.032, 3400, 0.22);
    this.playSoftChime(1320, 0.04, 0.12);
  }

  playBotKO(): void {
    this.playSoftChime(659.25, 0.14, 0.16);
    setTimeout(() => this.playSoftChime(987.77, 0.2, 0.16), 65);
  }

  playLockWarning(progress: number): void {
    // Clean modern cockpit radar ping (sine, NOT harsh 8-bit square wave!)
    const freq = 960 + progress * 540;
    this.playSoftChime(freq, 0.055, 0.11 + progress * 0.07);
  }

  playPlayerHit(): void {
    this.playBuffer('boom', 0.62, 0.72, 0.85, 1200);
    this.playSoftSub(120, 36, 0.24, 0.52);
  }

  playArmedTrickBonus(): void {
    this.playSoftChime(659.25, 0.12, 0.16);
    setTimeout(() => this.playSoftChime(987.77, 0.16, 0.16), 55);
    setTimeout(() => this.playSoftChime(1318.5, 0.22, 0.14), 115);
  }

  playBoostPickup(): void {
    this.playSoftChime(523.25, 0.11, 0.16);
    setTimeout(() => this.playSoftChime(783.99, 0.16, 0.16), 55);
  }

  playLetterCollect(collectedCount: number, missionCompleted: boolean): void {
    // Ascending bright pentatonic arcade chime as you collect STARPETS SNOWGAMES!
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const base = scale[Math.max(0, collectedCount - 1) % scale.length];
    this.playSoftChime(base, 0.15, 0.19);
    setTimeout(() => this.playSoftChime(base * 1.25, 0.2, 0.16), 55);
    if (missionCompleted) {
      // Celebratory Subway-Surfers Word Hunt completion fanfare!
      setTimeout(() => this.playSoftChime(783.99, 0.22, 0.2), 120);
      setTimeout(() => this.playSoftChime(1046.5, 0.28, 0.22), 200);
      setTimeout(() => this.playSoftChime(1318.51, 0.36, 0.2), 290);
      setTimeout(() => this.playSoftChime(1567.98, 0.48, 0.22), 380);
    }
  }

  playCrystalCollect(count: number, tier: 0 | 1 | 2): void {
    // Sparkling crystalline ascending bell chime as you slice through a mid-air crystal arc!
    const notes = [659.25, 783.99, 880.0, 987.77, 1174.66, 1318.51, 1567.98, 1760.0];
    const base = notes[Math.max(0, count - 1) % notes.length] * (tier === 2 ? 1.12 : 1.0);
    this.playSoftChime(base, 0.14, 0.17);
    if (tier >= 1) {
      setTimeout(() => this.playSoftChime(base * 1.5, 0.16, 0.12), 40);
    }
  }

  playJumpLanding(distM: number): void {
    // Triumphant Big-Air landing chord!
    this.playSoftSub(110, 42, 0.18, 0.3);
    this.playSoftChime(523.25, 0.16, 0.16);
    if (distM >= 75) {
      setTimeout(() => this.playSoftChime(659.25, 0.2, 0.16), 55);
      setTimeout(() => this.playSoftChime(783.99, 0.26, 0.18), 115);
    }
    if (distM >= 130) {
      setTimeout(() => this.playSoftChime(1046.5, 0.36, 0.2), 185);
    }
  }

  playTrackZoneChange(inTrack: boolean): void {
    if (inTrack) {
      this.playSoftChime(659.25, 0.11, 0.13);
      setTimeout(() => this.playSoftChime(880.0, 0.14, 0.12), 45);
    } else {
      this.playSoftChime(240, 0.12, 0.14);
      setTimeout(() => this.playSoftChime(185, 0.16, 0.13), 65);
    }
  }

  private playSoftSub(f0: number, f1: number, dur: number, vol: number): void {
    if (!this.ctx || !this.sfxGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private playSoftChime(freq: number, dur: number, vol: number): void {
    if (!this.ctx || !this.sfxGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private playNoiseBurst(dur: number, freq: number, vol: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || !this.enabled) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 0.8, dur + 0.02);
  }
}
