/**
 * Realistic 3D Visuals for Endless Bot Chase & FPS Combat:
 * - Real clothed Mixamo PBR 3D human bots (`vanguard.glb` & `michelle.glb` via GlbCharacterInstance!)
 *   with full 5-tier snowboarding kinematics, distinct rival colorways, sculpted snowboards,
 *   and glowing overhead target diamonds (turn crimson on FPS lock-on!).
 * - Real 3D `.glb` weapon models (`rifle.glb` 13k-tri PBR AK-47, `bazooka.glb` 3.3k-tri heavy launcher,
 *   `grenade.glb` tactical frag grenade) used for BOTH First-Person POV viewmodels AND slope pickups!
 * - High-visibility streaking rockets, golden rifle tracers, spinning 3D frag grenades & blast shockwaves.
 */

import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Light,
  Camera,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPON_SPECS, type BotRider, type CombatState, type WeaponKind } from './combatSim.ts';
import { GlbCharacterInstance, loadGlbAsset, type LoadedGlbAsset } from './glbCharacter.ts';
import { createSculptedSnowboardGeometry } from './rider.ts';
import { RIDER_SKINS, type RiderSkin } from './skins.ts';
import type { SimState } from './sim.ts';

interface BotVisual {
  root: Group;
  boardPivot: Group;
  fallbackBody: Group;
  glbChar: GlbCharacterInstance | null;
  jacketMat: MeshStandardMaterial;
  marker: Mesh;
  markerMat: MeshBasicMaterial;
  hpBarGroup: Group;
  hpFill: Mesh;
  hpFillMat: MeshBasicMaterial;
  skin: RiderSkin;
}

const _lookTarget = new Vector3();

const BOT_SKIN_OVERRIDES: Array<{
  bodyTint: string;
  visorTint: string;
}> = [
  { bodyTint: '#ff9ea6', visorTint: '#ff3b4e' }, // VIPER (crimson Michelle)
  { bodyTint: '#a6ecff', visorTint: '#00d4ff' }, // VOLT (electric ice Michelle)
  { bodyTint: '#b4f5b4', visorTint: '#46f068' }, // TOXIC (meadow lime Michelle)
  { bodyTint: '#ffd89e', visorTint: '#ff9f1c' }, // SOLAR (amber gold Michelle)
  { bodyTint: '#dfb8ff', visorTint: '#b85cff' }, // PHANTOM (violet Michelle)
];

function makeBotSkin(botId: number): RiderSkin {
  const ov = BOT_SKIN_OVERRIDES[(botId - 1) % BOT_SKIN_OVERRIDES.length];
  return {
    ...RIDER_SKINS[0],
    bodyTint: ov.bodyTint,
    visorTint: ov.visorTint,
  };
}

/**
 * Normalizes a loaded weapon GLB: strips stray Blender Lights/Cameras, centers bbox,
 * aligns barrel strictly along -Z, scales longest dimension to `targetLen`, and tunes PBR reflection.
 */
function prepareWeaponGlb(rawScene: Object3D, kind: WeaponKind, targetLen: number): Group {
  const clean = rawScene.clone(true);
  const toRemove: Object3D[] = [];
  clean.traverse((o) => {
    if ((o as Light).isLight || (o as Camera).isCamera || /^(light|camera)/i.test(o.name)) {
      toRemove.push(o);
    } else if ((o as Mesh).isMesh) {
      const m = o as Mesh;
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      const tuneMat = (mat: unknown) => {
        const sm = mat as MeshStandardMaterial;
        if (sm && sm.isMeshStandardMaterial) {
          const cloned = sm.clone();
          cloned.envMapIntensity = 1.45;
          // Give Quaternius matte launcher/grenade realistic satin gunmetal sheen
          if (kind !== 'rifle') {
            cloned.metalness = Math.max(cloned.metalness, 0.42);
            cloned.roughness = Math.min(cloned.roughness, 0.52);
          }
          return cloned;
        }
        return mat;
      };
      if (Array.isArray(m.material)) {
        m.material = m.material.map(tuneMat) as MeshStandardMaterial[];
      } else {
        m.material = tuneMat(m.material) as MeshStandardMaterial;
      }
    }
  });
  toRemove.forEach((o) => o.parent?.remove(o));

  const pivot = new Group();
  const orient = new Group();
  orient.add(clean);
  // bazooka.glb (Grenade_3.glb) points along +X -> rotate +90° Y so barrel points strictly -Z!
  if (kind === 'bazooka') {
    orient.rotation.y = Math.PI * 0.5;
  }
  pivot.add(orient);
  pivot.updateMatrixWorld(true);

  const box = new Box3().setFromObject(orient);
  const size = new Vector3();
  const center = new Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const s = targetLen / maxDim;
  orient.scale.multiplyScalar(s);
  orient.position.set(-center.x * s, -center.y * s, -center.z * s);
  pivot.updateMatrixWorld(true);
  return pivot;
}

function buildFallbackWeapon(kind: WeaponKind): Group {
  const g = new Group();
  const gunMetal = new MeshStandardMaterial({ color: 0x202733, roughness: 0.35, metalness: 0.78 });
  if (kind === 'bazooka') {
    const tube = new Mesh(new CylinderGeometry(0.062, 0.068, 0.96, 10), gunMetal);
    tube.rotation.x = Math.PI * 0.5;
    g.add(tube);
  } else if (kind === 'rifle') {
    const body = new Mesh(new BoxGeometry(0.06, 0.1, 0.7), gunMetal);
    g.add(body);
  } else {
    const body = new Mesh(new SphereGeometry(0.085, 8, 8), new MeshStandardMaterial({ color: 0x3b5933 }));
    g.add(body);
  }
  return g;
}

interface ShellCasing {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  age: number;
}

interface FxParticle {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  gravity: number;
  baseOpacity: number;
  isFire: boolean;
}

export class CombatVisuals {
  readonly worldGroup = new Group();
  readonly viewmodelRoot = new Group();

  private cameraRef: PerspectiveCamera;
  private boardGeo = createSculptedSnowboardGeometry();
  private hpBgGeo = new PlaneGeometry(1.36, 0.17);
  private hpFillGeo = new PlaneGeometry(1.26, 0.105);
  private botMap = new Map<number, BotVisual>();
  private pickupMap = new Map<number, { grp: Group; kind: WeaponKind }>();
  private projMap = new Map<number, Object3D>();
  private blastMap = new Map<number, Group>();
  private seenBlasts = new Set<number>();

  // Cinematic shell casings, rocket smoke trails, explosion fireballs, smoke & flying embers!
  private shellGroup = new Group();
  private shells: ShellCasing[] = [];
  private fxParticles: FxParticle[] = [];
  private prevMuzzleFlash = 0;

  // Loaded real GLB caches for bots (Michelle only!) & weapons
  private botAsset: LoadedGlbAsset | null = null;
  private weaponTemplates: Partial<Record<WeaponKind, Group>> = {};
  private assetsLoading = false;
  private assetsReadyPromise: Promise<void> | null = null;

  // First-person 3D weapon viewmodel holders mounted to camera
  private vmSlots: Record<WeaponKind, Group>;
  private muzzleGroup = new Group();
  private muzzleLight = new PointLight(0xffb84d, 0, 7.5);
  private blastLight = new PointLight(0xff7722, 0, 28);
  private swayX = 0;
  private swayY = 0;

  // Shared projectile & FX geometries
  private rocketBodyGeo = new CylinderGeometry(0.055, 0.065, 0.62, 8);
  private rocketTipGeo = new ConeGeometry(0.068, 0.22, 8);
  private rocketFlameGeo = new ConeGeometry(0.09, 0.45, 7);
  private tracerCoreGeo = new CylinderGeometry(0.012, 0.022, 3.2, 6);
  private tracerHaloGeo = new CylinderGeometry(0.036, 0.055, 3.5, 6);
  private fragGeo = new SphereGeometry(0.14, 8, 8);
  private shellGeo = new CylinderGeometry(0.006, 0.006, 0.034, 6);
  private shellMat = new MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.24, metalness: 0.92 });
  private puffGeo = new SphereGeometry(0.5, 8, 7);
  private sparkGeo = new BoxGeometry(0.045, 0.045, 0.34);
  private blastSphereGeo = new SphereGeometry(1, 14, 12);
  private blastRingGeo = new TorusGeometry(1, 0.095, 8, 32);

  constructor(scene: Scene, camera: PerspectiveCamera) {
    this.cameraRef = camera;
    this.rocketBodyGeo.rotateX(Math.PI * 0.5);
    this.rocketTipGeo.rotateX(Math.PI * 0.5);
    this.rocketFlameGeo.rotateX(-Math.PI * 0.5);
    this.tracerCoreGeo.rotateX(Math.PI * 0.5);
    this.tracerHaloGeo.rotateX(Math.PI * 0.5);
    this.blastRingGeo.rotateX(Math.PI * 0.5);
    // Anchor HP fill bar on its left edge so scaling X shrinks cleanly right-to-left!
    this.hpFillGeo.translate(0.63, 0, 0);

    scene.add(this.worldGroup);
    this.worldGroup.add(this.blastLight);

    // Mount FPS weapon viewmodel containers directly to the PerspectiveCamera!
    const vmBazooka = new Group();
    vmBazooka.position.set(0.32, -0.24, -0.62);
    vmBazooka.add(buildFallbackWeapon('bazooka'));

    const vmRifle = new Group();
    vmRifle.position.set(0.26, -0.25, -0.58);
    vmRifle.add(buildFallbackWeapon('rifle'));

    const vmGrenade = new Group();
    vmGrenade.position.set(0.24, -0.22, -0.44);
    vmGrenade.add(buildFallbackWeapon('grenade'));

    this.vmSlots = {
      bazooka: vmBazooka,
      rifle: vmRifle,
      grenade: vmGrenade,
    };

    // Multi-petal cinematic 3D starburst muzzle flash (crossed planes + hot white-gold core!)
    const flashPetalMat = new MeshBasicMaterial({
      color: 0xffb838,
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    const petalGeo = new ConeGeometry(0.095, 0.34, 5);
    petalGeo.rotateX(-Math.PI * 0.5);
    const petalMain = new Mesh(petalGeo, flashPetalMat);
    petalMain.position.z = -0.14;
    const petalSide1 = new Mesh(new PlaneGeometry(0.32, 0.085), flashPetalMat);
    const petalSide2 = new Mesh(new PlaneGeometry(0.085, 0.32), flashPetalMat);
    const hotCore = new Mesh(
      new SphereGeometry(0.068, 8, 6),
      new MeshBasicMaterial({
        color: 0xfffbe0,
        transparent: true,
        opacity: 0.96,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.muzzleGroup.add(petalMain, petalSide1, petalSide2, hotCore);
    this.muzzleGroup.visible = false;

    this.viewmodelRoot.add(vmBazooka, vmRifle, vmGrenade, this.muzzleGroup, this.muzzleLight, this.shellGroup);
    this.viewmodelRoot.visible = false;
    camera.add(this.viewmodelRoot);
  }

  /**
   * Lazily loads real PBR GLB weapons (`rifle.glb`, `bazooka.glb`, `grenade.glb`)
   * and clothed human bot rigs (`vanguard.glb`, `michelle.glb`) and hot-swaps them live!
   */
  ensureAssetsLoaded(sharedGlbCache?: Map<string, LoadedGlbAsset>): Promise<void> {
    if (this.assetsReadyPromise) return this.assetsReadyPromise;
    if (this.assetsLoading) return Promise.resolve();
    this.assetsLoading = true;

    const gltfLoader = new GLTFLoader();
    const loadWeap = (kind: WeaponKind, url: string, targetLen: number): Promise<void> =>
      new Promise((resolve) => {
        gltfLoader.load(
          url,
          (gltf) => {
            const tpl = prepareWeaponGlb(gltf.scene, kind, targetLen);
            this.weaponTemplates[kind] = tpl;

            // Hot-swap FPS viewmodel slot
            const slot = this.vmSlots[kind];
            while (slot.children.length > 0) slot.remove(slot.children[0]);
            const vmClone = tpl.clone(true);
            if (kind === 'grenade') {
              // Subtle dark winter glove cupping the real 3D grenade
              const glove = new Mesh(
                new SphereGeometry(0.068, 8, 8),
                new MeshStandardMaterial({ color: 0x1b222e, roughness: 0.78, metalness: 0.05 }),
              );
              glove.scale.set(1.1, 0.85, 1.3);
              glove.position.set(0.035, -0.055, 0.04);
              vmClone.add(glove);
            }
            slot.add(vmClone);

            // Hot-swap any existing slope weapon pickups of this kind
            for (const entry of this.pickupMap.values()) {
              if (entry.kind === kind) {
                this.refreshPickupIcon(entry.grp, kind);
              }
            }
            resolve();
          },
          undefined,
          () => resolve(),
        );
      });

    const pRifle = loadWeap('rifle', './assets/models/rifle.glb', 0.96);
    const pBazooka = loadWeap('bazooka', './assets/models/bazooka.glb', 0.98);
    const pGrenade = loadWeap('grenade', './assets/models/grenade.glb', 0.17);

    // Load Michelle rig for all 5 bots (reusing renderer's glbCache!)
    const url = './assets/models/michelle.glb';
    const cached = sharedGlbCache?.get(url);
    let pBot: Promise<void>;
    if (cached) {
      this.botAsset = cached;
      this.attachBotGlbs();
      pBot = Promise.resolve();
    } else {
      pBot = loadGlbAsset(url)
        .then((asset) => {
          sharedGlbCache?.set(url, asset);
          this.botAsset = asset;
          this.attachBotGlbs();
        })
        .catch(() => {});
    }

    this.assetsReadyPromise = Promise.all([pRifle, pBazooka, pGrenade, pBot]).then(() => {});
    return this.assetsReadyPromise;
  }

  private attachBotGlbs(): void {
    const asset = this.botAsset;
    if (!asset) return;
    for (const vis of this.botMap.values()) {
      if (!vis.glbChar) {
        const inst = new GlbCharacterInstance(asset, vis.skin, false, 'regular');
        inst.container.position.set(0, 0.024, 0);
        vis.boardPivot.add(inst.container);
        vis.glbChar = inst;
        vis.fallbackBody.visible = false;
      }
    }
  }

  private buildBotVisual(bot: BotRider): BotVisual {
    const root = new Group();
    const boardPivot = new Group();

    const boardMat = new MeshPhysicalMaterial({
      color: bot.colorHex,
      roughness: 0.22,
      metalness: 0.2,
      clearcoat: 0.85,
    });
    const baseMat = new MeshStandardMaterial({ color: 0x11151d, roughness: 0.35 });
    const edgeMat = new MeshStandardMaterial({ color: 0xd9e3ef, roughness: 0.25, metalness: 0.9 });
    const deck = new Mesh(this.boardGeo, [boardMat, baseMat, edgeMat]);
    deck.castShadow = true;
    boardPivot.add(deck);

    // Lightweight fallback silhouette (instantly replaced once Vanguard/Michelle GLB is mounted!)
    const jacketMat = new MeshStandardMaterial({ color: bot.colorHex, roughness: 0.65, metalness: 0.06 });
    const pantsMat = new MeshStandardMaterial({ color: 0x181f2b, roughness: 0.82, metalness: 0.04 });
    const accentMat = new MeshStandardMaterial({ color: bot.accentHex, roughness: 0.5, metalness: 0.15 });

    const fallbackBody = new Group();
    fallbackBody.position.y = 0.03;
    for (const z of [-0.25, 0.25]) {
      const leg = new Mesh(new CapsuleGeometry(0.095, 0.62, 5, 8), pantsMat);
      leg.position.set(0, 0.42, z);
      fallbackBody.add(leg);
    }
    const torso = new Mesh(new CapsuleGeometry(0.21, 0.44, 6, 10), jacketMat);
    torso.position.set(0, 1.06, 0);
    const helmet = new Mesh(new SphereGeometry(0.195, 10, 8), accentMat);
    helmet.position.set(0, 1.54, -0.02);
    fallbackBody.add(torso, helmet);
    boardPivot.add(fallbackBody);

    const skin = makeBotSkin(bot.id);
    let glbChar: GlbCharacterInstance | null = null;
    if (this.botAsset) {
      glbChar = new GlbCharacterInstance(this.botAsset, skin, false, 'regular');
      glbChar.container.position.set(0, 0.024, 0);
      boardPivot.add(glbChar.container);
      fallbackBody.visible = false;
    }

    root.add(boardPivot);

    // Crisp glowing overhead target diamond + camera-facing 3D Health Bar!
    const markerMat = new MeshBasicMaterial({ color: bot.colorHex });
    const marker = new Mesh(new OctahedronGeometry(0.24, 0), markerMat);
    marker.position.set(0, 2.52, 0);
    root.add(marker);

    const hpBarGroup = new Group();
    hpBarGroup.position.set(0, 2.12, 0);
    const hpBg = new Mesh(
      this.hpBgGeo,
      new MeshBasicMaterial({ color: 0x0b1018, transparent: true, opacity: 0.78, side: DoubleSide }),
    );
    const hpFillMat = new MeshBasicMaterial({ color: 0x3be87a, side: DoubleSide });
    const hpFill = new Mesh(this.hpFillGeo, hpFillMat);
    hpFill.position.set(-0.63, 0, 0.01);
    hpBarGroup.add(hpBg, hpFill);
    root.add(hpBarGroup);

    this.worldGroup.add(root);
    return {
      root,
      boardPivot,
      fallbackBody,
      glbChar,
      jacketMat,
      marker,
      markerMat,
      hpBarGroup,
      hpFill,
      hpFillMat,
      skin,
    };
  }

  private refreshPickupIcon(grp: Group, kind: WeaponKind): void {
    const old = grp.getObjectByName('icon');
    if (old) grp.remove(old);
    const tpl = this.weaponTemplates[kind];
    const icon = tpl ? tpl.clone(true) : buildFallbackWeapon(kind);
    icon.scale.setScalar(kind === 'grenade' ? 4.2 : 1.55);
    icon.name = 'icon';
    grp.add(icon);
  }

  private buildPickupVisual(kind: WeaponKind): Group {
    const spec = WEAPON_SPECS[kind];
    const grp = new Group();

    const ring = new Mesh(
      new TorusGeometry(0.78, 0.065, 8, 24),
      new MeshBasicMaterial({ color: spec.hex }),
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = -0.45;

    const beacon = new Mesh(
      new CylinderGeometry(0.32, 0.68, 4.8, 12, 1, true),
      new MeshBasicMaterial({
        color: spec.hex,
        transparent: true,
        opacity: 0.16,
        side: DoubleSide,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    beacon.position.y = 1.65;

    grp.add(ring, beacon);
    this.refreshPickupIcon(grp, kind);
    this.worldGroup.add(grp);
    return grp;
  }

  clearAll(): void {
    for (const v of this.botMap.values()) {
      v.glbChar?.dispose();
      this.worldGroup.remove(v.root);
    }
    this.botMap.clear();
    for (const entry of this.pickupMap.values()) {
      this.worldGroup.remove(entry.grp);
    }
    this.pickupMap.clear();
    for (const m of this.projMap.values()) {
      this.worldGroup.remove(m);
    }
    this.projMap.clear();
    for (const b of this.blastMap.values()) {
      this.worldGroup.remove(b);
    }
    this.blastMap.clear();
    this.seenBlasts.clear();
    for (const s of this.shells) this.shellGroup.remove(s.mesh);
    this.shells.length = 0;
    for (const p of this.fxParticles) {
      this.worldGroup.remove(p.mesh);
      p.mat.dispose();
    }
    this.fxParticles.length = 0;
    this.blastLight.intensity = 0;
    this.muzzleLight.intensity = 0;
    this.viewmodelRoot.visible = false;
  }

  private spawnFxParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    maxAge: number,
    gravity: number,
    baseOpacity: number,
    additive: boolean,
    isSpark = false,
  ): void {
    if (this.fxParticles.length > 220) {
      const oldest = this.fxParticles.shift()!;
      this.worldGroup.remove(oldest.mesh);
      oldest.mat.dispose();
    }
    const mat = new MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: baseOpacity,
      blending: additive ? AdditiveBlending : undefined,
      depthWrite: false,
    });
    const mesh = new Mesh(isSpark ? this.sparkGeo : this.puffGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startScale);
    this.worldGroup.add(mesh);
    this.fxParticles.push({
      mesh,
      mat,
      vx,
      vy,
      vz,
      age: 0,
      maxAge,
      startScale,
      endScale,
      gravity,
      baseOpacity,
      isFire: additive,
    });
  }

  private buildTracerVisual(coreHex: number, haloHex: number): Group {
    const g = new Group();
    const core = new Mesh(
      this.tracerCoreGeo,
      new MeshBasicMaterial({ color: coreHex, blending: AdditiveBlending, depthWrite: false }),
    );
    const halo = new Mesh(
      this.tracerHaloGeo,
      new MeshBasicMaterial({
        color: haloHex,
        transparent: true,
        opacity: 0.45,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    g.add(core, halo);
    return g;
  }

  private buildRocketVisual(isEnemy: boolean): Group {
    const g = new Group();
    const body = new Mesh(
      this.rocketBodyGeo,
      new MeshStandardMaterial({ color: isEnemy ? 0x3b181c : 0x364234, roughness: 0.4, metalness: 0.65 }),
    );
    const tip = new Mesh(
      this.rocketTipGeo,
      new MeshStandardMaterial({ color: isEnemy ? 0xff2233 : 0xd94526, roughness: 0.35, metalness: 0.4 }),
    );
    tip.position.z = 0.42;
    const flame = new Mesh(
      this.rocketFlameGeo,
      new MeshBasicMaterial({
        color: isEnemy ? 0xff3b52 : 0xffb338,
        transparent: true,
        opacity: 0.92,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    flame.position.z = -0.48;
    flame.name = 'flame';
    g.add(body, tip, flame);
    return g;
  }

  update(
    cs: CombatState,
    player: SimState,
    dt: number,
    time: number,
    showViewmodel: boolean,
    sharedGlbCache?: Map<string, LoadedGlbAsset>,
  ): void {
    this.worldGroup.visible = cs.active;
    if (!cs.active) {
      this.viewmodelRoot.visible = false;
      return;
    }

    this.ensureAssetsLoaded(sharedGlbCache);

    // 1) Sync Real Clothed 3D Human Bots
    const activeBotIds = new Set<number>();
    for (let i = 0; i < cs.bots.length; i++) {
      const bot = cs.bots[i];
      activeBotIds.add(bot.id);
      let vis = this.botMap.get(bot.id);
      if (!vis) {
        vis = this.buildBotVisual(bot);
        this.botMap.set(bot.id, vis);
      }

      if (bot.state === 'respawning') {
        vis.root.visible = false;
        continue;
      }
      vis.root.visible = true;
      vis.root.position.set(bot.x, bot.y, -bot.s);

      if (bot.state === 'ragdoll') {
        vis.root.rotation.set(0, -bot.heading, 0);
        vis.boardPivot.rotation.set(bot.ragdollRotX, bot.ragdollRotY, bot.ragdollRotX * 0.7);
        vis.marker.visible = false;
        vis.hpBarGroup.visible = false;
      } else {
        vis.root.rotation.set(0, -bot.heading, 0);
        vis.boardPivot.rotation.set(0.24, 0, -bot.bank * 0.72);
        vis.marker.visible = true;
        vis.marker.rotation.y = time * 3.5 + bot.id;
        const isLocked = cs.lockedBotId === bot.id;
        const isTargetingPlayer = cs.targetingBotId === bot.id;
        const pulse = isLocked
          ? 1.45 + Math.sin(time * 18) * 0.2
          : isTargetingPlayer
            ? 1.35 + Math.sin(time * 24) * 0.28
            : 1.0;
        vis.marker.scale.setScalar(pulse);
        vis.markerMat.color.setHex(
          isLocked ? 0xff2b2b : isTargetingPlayer ? (Math.sin(time * 24) > 0 ? 0xff1e2a : 0xffffff) : bot.colorHex,
        );

        // Update billboarded 3D HP bar above bot (green -> amber -> crimson, white flash on hit!)
        vis.hpBarGroup.visible = true;
        vis.hpBarGroup.lookAt(this.cameraRef.position);
        const pct = Math.max(0.001, Math.min(1, bot.hp / bot.maxHp));
        vis.hpFill.scale.x = pct;
        if (bot.hitFlash > 0.25) {
          vis.hpFillMat.color.setHex(0xffffff);
        } else if (pct > 0.6) {
          vis.hpFillMat.color.setHex(0x3be87a);
        } else if (pct > 0.3) {
          vis.hpFillMat.color.setHex(0xfacc15);
        } else {
          vis.hpFillMat.color.setHex(0xff3b30);
        }
      }

      // Animate real 5-tier snowboarding kinematics on each bot's clothed Mixamo human!
      if (vis.glbChar) {
        const bTuck = Math.abs(bot.bank) < 0.22 ? Math.max(0, Math.min(1, (bot.speed - 14) / 20)) : 0;
        vis.glbChar.update(
          dt,
          bot.bank,
          bot.speed,
          bot.bank * 1.4,
          bot.state === 'ragdoll',
          time + bot.id * 1.3,
          'regular',
          bTuck,
          0,
          0,
          0,
          0,
        );
      }

      if (bot.hitFlash > 0.05) {
        vis.jacketMat.emissive.setHex(0xff6b2b);
        vis.jacketMat.emissiveIntensity = bot.hitFlash * 2.2;
      } else {
        vis.jacketMat.emissiveIntensity = 0;
      }
    }
    for (const [id, vis] of this.botMap) {
      if (!activeBotIds.has(id)) {
        vis.glbChar?.dispose();
        this.worldGroup.remove(vis.root);
        this.botMap.delete(id);
      }
    }

    // 2) Sync Real 3D Weapon Pickups
    const activePickups = new Set<number>();
    for (let i = 0; i < cs.pickups.length; i++) {
      const pk = cs.pickups[i];
      if (pk.collected) continue;
      activePickups.add(pk.id);
      let entry = this.pickupMap.get(pk.id);
      if (!entry) {
        entry = { grp: this.buildPickupVisual(pk.kind), kind: pk.kind };
        this.pickupMap.set(pk.id, entry);
      }
      entry.grp.position.set(pk.x, pk.y + Math.sin(time * 3.2 + pk.id) * 0.22, -pk.s);
      const icon = entry.grp.getObjectByName('icon');
      if (icon) {
        icon.rotation.y = time * 2.4 + pk.id;
        icon.rotation.z = Math.sin(time * 2.0 + pk.id) * 0.16;
      }
    }
    for (const [id, entry] of this.pickupMap) {
      if (!activePickups.has(id)) {
        this.worldGroup.remove(entry.grp);
        this.pickupMap.delete(id);
      }
    }

    // 3) Sync Ballistic Projectiles (Supersonic Tracers, Smoking Rockets, Spinning 3D Grenades!)
    const activeProj = new Set<number>();
    for (let i = 0; i < cs.projectiles.length; i++) {
      const p = cs.projectiles[i];
      if (!p.alive || p.age < 0) continue;
      activeProj.add(p.id);
      let obj = this.projMap.get(p.id);
      if (!obj) {
        if (p.owner === 'bot') {
          obj =
            p.kind === 'bazooka'
              ? this.buildRocketVisual(true)
              : this.buildTracerVisual(0xffd0d8, 0xff2238);
        } else if (p.kind === 'bazooka') {
          obj = this.buildRocketVisual(false);
        } else if (p.kind === 'rifle') {
          obj = this.buildTracerVisual(0xfffbe0, 0xffae34);
        } else if (this.weaponTemplates.grenade) {
          obj = this.weaponTemplates.grenade.clone(true);
          obj.scale.setScalar(1.9);
        } else {
          obj = new Mesh(this.fragGeo, new MeshStandardMaterial({ color: 0x45d65a, emissive: 0x22aa33, emissiveIntensity: 0.7 }));
        }
        this.worldGroup.add(obj);
        this.projMap.set(p.id, obj);
      }
      obj.position.set(p.x, p.y, p.z);
      if (p.kind === 'grenade') {
        obj.rotation.x += dt * 11;
        obj.rotation.z += dt * 8;
      } else {
        _lookTarget.set(p.x + p.vx, p.y + p.vy, p.z + p.vz);
        obj.lookAt(_lookTarget);
      }

      // Continuous volumetric rocket fire & curling grey smoke trail!
      if (p.kind === 'bazooka') {
        const flame = obj.getObjectByName('flame');
        if (flame) flame.scale.setScalar(0.8 + Math.random() * 0.55);
        this.spawnFxParticle(
          p.x + (Math.random() - 0.5) * 0.16,
          p.y + (Math.random() - 0.5) * 0.16,
          p.z + (Math.random() - 0.5) * 0.16,
          (Math.random() - 0.5) * 1.4,
          0.6 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.4,
          0xc8d2dc,
          0.32,
          1.45,
          0.55,
          -1.2,
          0.42,
          false,
        );
        if (Math.random() < 0.65) {
          this.spawnFxParticle(
            p.x,
            p.y,
            p.z,
            (Math.random() - 0.5) * 2.5,
            (Math.random() - 0.5) * 2.5,
            (Math.random() - 0.5) * 2.5,
            p.owner === 'bot' ? 0xff2b44 : 0xff9d2e,
            0.22,
            0.05,
            0.16,
            0,
            0.9,
            true,
          );
        }
      }
    }
    for (const [id, m] of this.projMap) {
      if (!activeProj.has(id)) {
        this.worldGroup.remove(m);
        this.projMap.delete(id);
      }
    }

    // 4) Cinematic 5-Layer Volumetric Explosions (Flash + PointLight + Fireballs + Charcoal Smoke + Sparks + Shockwave!)
    const activeBlasts = new Set<number>();
    for (let i = 0; i < cs.blasts.length; i++) {
      const b = cs.blasts[i];
      activeBlasts.add(b.id);
      if (!this.seenBlasts.has(b.id)) {
        this.seenBlasts.add(b.id);
        this.blastLight.position.set(b.x, b.y + 1.5, b.z);
        this.blastLight.color.setHex(b.colorHex);
        this.blastLight.intensity = 18.0;

        // 8 billowing asymmetrical fireball puffs
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2 + Math.random() * 0.5;
          const spd = 2.5 + Math.random() * (b.radius * 0.65);
          this.spawnFxParticle(
            b.x + Math.cos(ang) * 0.6,
            b.y + 0.4 + Math.random() * 0.6,
            b.z + Math.sin(ang) * 0.6,
            Math.cos(ang) * spd,
            2.5 + Math.random() * 5.2,
            Math.sin(ang) * spd,
            k % 2 === 0 ? 0xffa822 : b.colorHex,
            0.9 + Math.random() * 0.6,
            b.radius * (0.48 + Math.random() * 0.28),
            0.42 + Math.random() * 0.22,
            -2.4,
            0.88,
            true,
          );
        }
        // 10 dark rising charcoal smoke plumes lingering over the snow
        for (let k = 0; k < 10; k++) {
          const ang = (k / 10) * Math.PI * 2 + Math.random() * 0.4;
          const spd = 1.6 + Math.random() * 4.2;
          this.spawnFxParticle(
            b.x + Math.cos(ang) * 0.9,
            b.y + 0.7 + Math.random() * 0.9,
            b.z + Math.sin(ang) * 0.9,
            Math.cos(ang) * spd,
            3.6 + Math.random() * 5.0,
            Math.sin(ang) * spd,
            k % 3 === 0 ? 0x3b424d : 0x1d2129,
            1.1,
            b.radius * (0.65 + Math.random() * 0.35),
            0.95 + Math.random() * 0.45,
            -2.2,
            0.52,
            false,
          );
        }
        // 16 hot glowing ember shrapnel sparks arcing outward!
        for (let k = 0; k < 16; k++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 7 + Math.random() * 14;
          this.spawnFxParticle(
            b.x,
            b.y + 0.6,
            b.z,
            Math.cos(ang) * spd,
            5.5 + Math.random() * 10,
            Math.sin(ang) * spd,
            k % 2 === 0 ? 0xfff3a0 : 0xff6b22,
            0.9,
            0.25,
            0.55 + Math.random() * 0.35,
            19.5,
            0.95,
            true,
            true,
          );
        }
      }

      let grp = this.blastMap.get(b.id);
      if (!grp) {
        grp = new Group();
        const core = new Mesh(
          this.blastSphereGeo,
          new MeshBasicMaterial({
            color: 0xfff8d6,
            transparent: true,
            opacity: 0.95,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        );
        core.name = 'core';
        const ring = new Mesh(
          this.blastRingGeo,
          new MeshBasicMaterial({
            color: 0xffe49c,
            transparent: true,
            opacity: 0.9,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        );
        ring.name = 'ring';
        grp.add(core, ring);
        this.worldGroup.add(grp);
        this.blastMap.set(b.id, grp);
      }
      const t = Math.min(1, b.age / b.maxAge);
      const easeOut = 1 - Math.pow(1 - t, 3);
      grp.position.set(b.x, b.y, b.z);
      const core = grp.getObjectByName('core') as Mesh;
      const ring = grp.getObjectByName('ring') as Mesh;
      // Blinding white-gold initial flash fades fast in first 35% while billowing fire/smoke take over!
      core.scale.setScalar(0.6 + easeOut * b.radius * 0.55);
      (core.material as MeshBasicMaterial).opacity = Math.max(0, (1 - t * 2.6) * 0.95);
      ring.scale.setScalar(0.6 + easeOut * b.radius * 1.35);
      (ring.material as MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.78);
    }
    for (const [id, grp] of this.blastMap) {
      if (!activeBlasts.has(id)) {
        this.worldGroup.remove(grp);
        grp.traverse((o) => {
          if ((o as Mesh).isMesh) ((o as Mesh).material as MeshBasicMaterial).dispose();
        });
        this.blastMap.delete(id);
      }
    }
    this.blastLight.intensity *= Math.exp(-10 * dt);

    // Update all volumetric smoke, fireball & spark particles
    for (let i = this.fxParticles.length - 1; i >= 0; i--) {
      const fp = this.fxParticles[i];
      fp.age += dt;
      if (fp.age >= fp.maxAge) {
        this.worldGroup.remove(fp.mesh);
        fp.mat.dispose();
        this.fxParticles.splice(i, 1);
        continue;
      }
      const u = fp.age / fp.maxAge;
      fp.vy -= fp.gravity * dt;
      fp.vx *= Math.exp(-1.2 * dt);
      fp.vz *= Math.exp(-1.2 * dt);
      fp.mesh.position.x += fp.vx * dt;
      fp.mesh.position.y += fp.vy * dt;
      fp.mesh.position.z += fp.vz * dt;
      const sc = fp.startScale + (fp.endScale - fp.startScale) * (1 - Math.pow(1 - u, 2));
      fp.mesh.scale.setScalar(sc);
      fp.mat.opacity = fp.baseOpacity * (1 - u * u);
      if (fp.mesh.geometry === this.sparkGeo) {
        _lookTarget.set(fp.mesh.position.x + fp.vx, fp.mesh.position.y + fp.vy, fp.mesh.position.z + fp.vz);
        fp.mesh.lookAt(_lookTarget);
      }
    }

    // 5) Update First-Person 3D GLB Weapon Viewmodel + Starburst Muzzle Flash + Brass Shell Ejection!
    const hasWeap = showViewmodel && cs.activeWeapon !== null;
    this.viewmodelRoot.visible = hasWeap;
    if (hasWeap && cs.activeWeapon) {
      this.vmSlots.bazooka.visible = cs.activeWeapon === 'bazooka';
      this.vmSlots.rifle.visible = cs.activeWeapon === 'rifle';
      this.vmSlots.grenade.visible = cs.activeWeapon === 'grenade';

      const bob = Math.sin(time * (6 + Math.min(8, player.speed * 0.22))) * 0.008;
      this.swayX += (-player.bank * 0.055 - this.swayX) * Math.min(1, dt * 10);
      this.swayY += (bob - cs.recoil * 0.045 - this.swayY) * Math.min(1, dt * 14);
      this.viewmodelRoot.position.set(this.swayX, this.swayY, cs.recoil * 0.14);
      this.viewmodelRoot.rotation.set(cs.recoil * 0.24, 0, -player.bank * 0.12);

      // Eject spinning brass casing out of AK-47 receiver on every fresh shot!
      if (cs.activeWeapon === 'rifle' && cs.muzzleFlash > 0.82 && this.prevMuzzleFlash <= 0.82) {
        const sh = new Mesh(this.shellGeo, this.shellMat);
        sh.position.set(0.31, -0.2, -0.48);
        this.shellGroup.add(sh);
        this.shells.push({
          mesh: sh,
          vx: 0.75 + Math.random() * 0.45,
          vy: 0.65 + Math.random() * 0.35,
          vz: 0.15 + Math.random() * 0.25,
          rx: 18 + Math.random() * 14,
          ry: 14 + Math.random() * 12,
          age: 0,
        });
      }

      if (cs.muzzleFlash > 0.12 && cs.activeWeapon !== 'grenade') {
        this.muzzleGroup.visible = true;
        const isRpg = cs.activeWeapon === 'bazooka';
        const mx = isRpg ? 0.32 : 0.26;
        const my = isRpg ? -0.22 : -0.18;
        const mz = isRpg ? -1.16 : -1.08;
        this.muzzleGroup.position.set(mx, my, mz);
        this.muzzleGroup.scale.setScalar((isRpg ? 1.75 : 1.05) * (0.7 + cs.muzzleFlash * 0.65));
        this.muzzleGroup.rotation.z = Math.random() * Math.PI * 2;
        this.muzzleLight.position.set(mx, my + 0.05, mz - 0.1);
        this.muzzleLight.intensity = (isRpg ? 9 : 5.5) * cs.muzzleFlash;
      } else {
        this.muzzleGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    } else {
      this.muzzleLight.intensity = 0;
    }
    this.prevMuzzleFlash = cs.muzzleFlash;

    // Update ejected spinning brass shell casings in camera space
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.age += dt;
      if (sh.age > 0.55) {
        this.shellGroup.remove(sh.mesh);
        this.shells.splice(i, 1);
        continue;
      }
      sh.vy -= 5.8 * dt;
      sh.mesh.position.x += sh.vx * dt;
      sh.mesh.position.y += sh.vy * dt;
      sh.mesh.position.z += sh.vz * dt;
      sh.mesh.rotation.x += sh.rx * dt;
      sh.mesh.rotation.y += sh.ry * dt;
    }
  }
}
