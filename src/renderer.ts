/**
 * Flagship Next-Gen Three.js Freeride Renderer for STARPETS SNOWGAMES:
 * - Real PCFSoftShadowMap (2048x2048) with rider-centered texel-snapped moving shadow frustum.
 * - Real 3D Sliding Snow Deformation Field (vertex displacement + normal perturbation + raised berm lips).
 * - MeshStandardMaterial + onBeforeCompile PBR terrain (receives real shadows + HDRI IBL + snow_02/snow_03/rock_face_03
 *   dual-scale maps + exact pixel-by-pixel u_visual === u_physics + Journey crystal sparkles + SSS glow).
 * - Massive 2.6 km ridged-multifractal Alpine mountain massif surrounding the valley.
 * - Volumetric backlit snow powder plumes + alpine wind spindrift.
 * - Post-processing EffectComposer (RenderPass -> UnrealBloomPass -> Cinematic speed/vignette pass -> OutputPass).
 * - Real 49k-tri Mixamo animated freeride snowboarder + Real Skeletal Holographic Ice-Ghost.
 * - 3 Cinematic Cameras (V): Spring-Arm CHASE, GoPro Helmet POV, Broadcast DRONE.
 */

import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  TorusGeometry,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { createAlpineMassifMesh } from './alpineBackdrop.ts';
import type { CombatState } from './combatSim.ts';
import { CombatVisuals } from './combatVisuals.ts';
import {
  buildInstancedAssetGroup,
  loadAlpineEnvAssets,
  type AlpineEnvAssets,
} from './envModels.ts';
import {
  GlbCharacterInstance,
  loadGlbAsset,
  loadGlbAssetFromFile,
  type FabricPbrMaps,
  type LoadedGlbAsset,
  type Stance,
} from './glbCharacter.ts';
import { RiderRig, createSculptedSnowboardGeometry, type VehicleType } from './rider.ts';
import type { RiderSkin } from './skins.ts';
import { DEFORM_RES, DEFORM_WORLD_SIZE, SnowDeformField } from './snowDeform.ts';
import { createSlopeFlagAssets, type SlopeFlagAssets } from './slopeFlags.ts';
import { VolumetricSnowFX } from './snowParticles.ts';
import {
  END_BUFFER,
  ENDLESS_CHUNK_LEN,
  ENDLESS_PACKED_INNER,
  ENDLESS_PACKED_OUTER,
  HALF_MESH_WIDTH,
  JUMPS_PACKED_INNER,
  JUMPS_PACKED_OUTER,
  PACKED_INNER,
  PACKED_OUTER,
  START_BUFFER,
  TRACK_LENGTH,
  centerX,
  generateEndlessChunk,
  sampleKickers,
  sampleTerrain,
  type BoostPickupItem,
  type JumpCrystalItem,
  type KickerItem,
  type LogItem,
  type SeedParams,
  type TrackProps,
} from './terrain.ts';
import type { SimState } from './sim.ts';
import { WordHuntVisuals, type WordHuntState } from './wordHunt.ts';

export type CameraMode = 'chase' | 'pov' | 'drone';
export type BiomeSeason = 'winter' | 'spring' | 'summer';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform float uSeason; // 0 = winter, 1 = spring, 2 = summer
uniform float uNight;  // 0 = day, 1 = starry moonlit night
uniform float uTime;
uniform float uAurora; // 0..1 northern lights shimmer (Arctic slope!)
uniform vec3 uSkyHor;
uniform vec3 uSkyMid;
uniform vec3 uSkyZen;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
varying vec3 vDir;

float starHash(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.1, 1.0);

  // Per-slope signature sky gradient (blends gently warmer/bluer in Spring/Summer)
  vec3 hor = mix(uSkyHor, mix(uSkyHor, vec3(0.76, 0.89, 0.98), 0.32), clamp(uSeason * 0.5, 0.0, 1.0));
  vec3 mid = mix(uSkyMid, mix(uSkyMid, vec3(0.28, 0.62, 0.94), 0.28), clamp(uSeason * 0.5, 0.0, 1.0));
  vec3 zen = mix(uSkyZen, mix(uSkyZen, vec3(0.08, 0.32, 0.74), 0.24), clamp(uSeason * 0.5, 0.0, 1.0));

  vec3 dayCol = mix(hor, mid, smoothstep(-0.02, 0.25, h));
  dayCol = mix(dayCol, zen, smoothstep(0.22, 0.85, h));
  vec3 sDir = normalize(uSunDir);
  float sunAmt = max(0.0, dot(d, sDir));
  dayCol += uSunCol * pow(sunAmt, 14.0) * 0.42;
  dayCol += uSunCol * 1.45 * smoothstep(0.9955, 0.9992, sunAmt) * 0.78;

  // Starry Alpine Night Sky + Full Glowing Moon!
  vec3 nHor = mix(vec3(0.05, 0.09, 0.17), uSkyHor * 0.22, 0.35);
  vec3 nMid = vec3(0.025, 0.055, 0.13);
  vec3 nZen = vec3(0.008, 0.018, 0.055);
  vec3 nightCol = mix(nHor, nMid, smoothstep(-0.02, 0.24, h));
  nightCol = mix(nightCol, nZen, smoothstep(0.2, 0.82, h));

  // Glowing full moon in upper alpine sky
  vec3 moonDir = normalize(vec3(-0.36, 0.42, -0.83));
  float moonAmt = max(0.0, dot(d, moonDir));
  nightCol += vec3(0.32, 0.48, 0.78) * pow(moonAmt, 14.0) * 0.45;
  nightCol += vec3(1.25, 1.32, 1.45) * smoothstep(0.9972, 0.9992, moonAmt) * 0.95;

  // Crisp twinkling starfield above horizon (shows in Night OR Arctic Aurora twilight!)
  float starVis = max(uNight, uAurora * 0.75);
  if (h > 0.04 && starVis > 0.05) {
    vec2 skyUv = vec2(atan(d.x, d.z) * 28.0, asin(clamp(d.y, -1.0, 1.0)) * 56.0);
    vec2 cell = floor(skyUv);
    float rnd = starHash(cell);
    vec2 f = fract(skyUv) - 0.5;
    float star = smoothstep(0.18, 0.02, length(f)) * smoothstep(0.955, 0.998, rnd);
    vec3 starAdd = vec3(0.85, 0.94, 1.0) * star * smoothstep(0.04, 0.28, h) * 1.1;
    nightCol += starAdd;
    dayCol += starAdd * uAurora * 0.65;
  }

  vec3 col = mix(dayCol, nightCol, uNight);

  // Shimmering Emerald / Cyan / Violet Aurora Borealis ribbons across the Arctic sky!
  if (uAurora > 0.05 && h > 0.04) {
    float az = atan(d.x, -d.z);
    float w1 = sin(az * 3.2 + uTime * 0.42 + sin(az * 1.7 - uTime * 0.22) * 1.4);
    float w2 = cos(az * 5.4 - uTime * 0.35 + h * 4.2);
    float band1 = exp(-pow((h - (0.30 + w1 * 0.09)) * 7.5, 2.0));
    float band2 = exp(-pow((h - (0.44 + w2 * 0.08)) * 6.5, 2.0));
    float curtain = 0.55 + 0.45 * sin(az * 19.0 + uTime * 1.15 + w1 * 3.0);
    vec3 aurCol1 = vec3(0.10, 0.95, 0.62) * band1 * curtain;
    vec3 aurCol2 = vec3(0.45, 0.35, 0.98) * band2 * (0.6 + 0.4 * cos(az * 14.0 - uTime * 0.9));
    float aurBoost = uAurora * (0.78 + 0.52 * uNight) * smoothstep(0.05, 0.22, h);
    col += (aurCol1 + aurCol2 * 0.85) * aurBoost;
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const CINEMATIC_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedNorm: { value: 0.0 },
    uVignette: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedNorm;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);
      // Subtle edge-only radial chromatic lens feel at high speed (> 85 km/h)
      float ca = uSpeedNorm * 0.0022 * smoothstep(0.22, 0.72, dist);
      vec2 dir = dist > 0.0001 ? center / dist : vec2(0.0);
      float r = texture2D(tDiffuse, vUv + dir * ca).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - dir * ca).b;
      vec3 col = vec3(r, g, b);

      // Gentle cinematic radial motion softening near screen corners at top speed
      if (uSpeedNorm > 0.15) {
        vec2 blurStep = dir * uSpeedNorm * 0.0028 * smoothstep(0.32, 0.75, dist);
        vec3 s1 = texture2D(tDiffuse, vUv - blurStep).rgb;
        vec3 s2 = texture2D(tDiffuse, vUv - blurStep * 2.0).rgb;
        col = mix(col, (col + s1 + s2) / 3.0, 0.42 * smoothstep(0.32, 0.75, dist));
      }

      // Soft optical vignette framing the alpine valley
      float vig = 1.0 - smoothstep(0.46, 1.02, dist) * uVignette;
      col *= vig;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const SHADOW_BOX = 52;
const SHADOW_MAP_SIZE = 2048;

interface TerrainUniforms {
  uAmps: { value: Vector4 };
  uFreqs: { value: Vector4 };
  uPhases: { value: Vector4 };
  uTrackLen: { value: number };
  uPackedInner: { value: number };
  uPackedOuter: { value: number };
  uSunDir: { value: Vector3 };
  uSeason: { value: number };
  uNight: { value: number };
  uTime: { value: number };
  uGroundTint: { value: Color };
  uPowderTint: { value: Color };
  uRockTint: { value: Color };
  uEdgeGuide: { value: Color };
  uLavaGlow: { value: number };
  uRaceGuide: { value: number };
  uOffTrack: { value: number };
  uDeformTex: { value: Texture };
  uDeformOrigin: { value: Vector2 };
  uDeformWorldSize: { value: number };
  uDeformTexel: { value: number };
  uHasSnowTex: { value: number };
  uHasRockTex: { value: number };
  uPackedDiff: { value: Texture | null };
  uPackedNor: { value: Texture | null };
  uPackedRough: { value: Texture | null };
  uPowderDiff: { value: Texture | null };
  uPowderNor: { value: Texture | null };
  uPowderRough: { value: Texture | null };
  uRockDiff: { value: Texture | null };
  uRockNor: { value: Texture | null };
  uRockRough: { value: Texture | null };
}

function createDisplacedBoulderGeometry(): IcosahedronGeometry {
  const geo = new IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      1.0 +
      0.16 * Math.sin(x * 3.1 + y * 2.3) +
      0.12 * Math.cos(z * 4.2 - x * 1.9) +
      0.08 * Math.sin(y * 5.7 + z * 3.4);
    pos.setXYZ(i, x * n, y * n * 0.85, z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

function createRuffledConiferTier(radius: number, height: number, radialSegs = 10): BufferGeometry {
  const geo = new ConeGeometry(radius, height, radialSegs, 3, false);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const needleDark = new Color(0x132420);
  const needleMid = new Color(0x1d3831);
  const snowCap = new Color(0xdce5f0);
  const tmp = new Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const normY = (y + height * 0.5) / height;
    const ang = Math.atan2(z, x);
    if (normY < 0.85) {
      const lobe = 1.0 + 0.18 * Math.sin(ang * 6.0 + normY * 3.0) + 0.08 * Math.cos(ang * 11.0);
      x *= lobe;
      z *= lobe;
    }
    pos.setXYZ(i, x, y + height * 0.5, z);
    const snowAmt = Math.max(0, Math.min(1, (normY - 0.35) * 1.45 + 0.18 * Math.sin(ang * 6.0)));
    tmp.copy(needleDark).lerp(needleMid, normY).lerp(snowCap, snowAmt * 0.72);
    cols[i * 3 + 0] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

export class FreerideRenderer {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly combatVisuals: CombatVisuals;
  readonly wordHuntVisuals: WordHuntVisuals;

  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private cinematicPass: ShaderPass;
  private hemiLight: HemisphereLight;
  private sunLight: DirectionalLight;
  private rimLight: DirectionalLight;
  private headLamp: SpotLight;
  private headLampTarget = new Object3D();
  private sunTarget = new Object3D();
  private skyDome: Mesh;
  private skyMat: ShaderMaterial;
  private hdrEnvMap: Texture | null = null;
  private season: BiomeSeason = 'winter';
  private isNight = false;

  private terrainMesh: Mesh | null = null;
  private terrainMat: MeshStandardMaterial | null = null;
  private terrainUniforms: TerrainUniforms | null = null;
  private massifMesh: Mesh | null = null;
  private propsGroup = new Group();
  private finishGroup = new Group();

  private snowDeform = new SnowDeformField();
  private snowFX: VolumetricSnowFX;

  private rockMat: MeshStandardMaterial;
  private trunkMat: MeshStandardMaterial;
  private kickerMat: MeshStandardMaterial;
  private flagAssets: SlopeFlagAssets;
  private fabricMaps: FabricPbrMaps | null = null;
  private snowTexLoaded = false;
  private rockTexLoaded = false;
  private texMap: Record<string, Texture> = {};

  private riderRig: RiderRig;
  private activeGlbRider: GlbCharacterInstance | null = null;
  private glbCache = new Map<string, LoadedGlbAsset>();
  private ghostGlb: GlbCharacterInstance | null = null;
  private ghostFallbackBody: Group;
  private ghostBoardMesh: Mesh;
  private activeSkin: RiderSkin;
  private stance: Stance = 'regular';
  private vehicle: VehicleType = 'snowboard';
  private cameraMode: CameraMode = 'chase';
  private envAssets: AlpineEnvAssets | null = null;
  private lastParams: SeedParams | null = null;
  private lastProps: TrackProps | null = null;
  private endlessMode = false;
  private terrainWinStart = START_BUFFER;
  private terrainCols = 92;
  private terrainRows = 270;
  private massifOriginS = 0;
  private endlessChunks = new Map<number, { props: TrackProps; group: Group }>();
  private mergedEndlessProps: TrackProps = {
    rocks: [],
    trees: [],
    stakes: [],
    kickers: [],
    logs: [],
    obstacleRocks: [],
    boostPickups: [],
  };
  private boostVisualGroup = new Group();
  private boostVisualMap = new Map<number, Group>();
  private crystalVisualGroup = new Group();
  private crystalVisualMap = new Map<number, Group>();
  private activeCrystals: JumpCrystalItem[] = [];
  private staticBoostPickups: BoostPickupItem[] = [];
  private activeTrackLen = TRACK_LENGTH;
  private straightMode = false;
  private raceGuideActive = false;
  private offTrackBlend = 0;
  private skinRequestToken = 0;

  private povScratch = new Vector3();

  private ghostGroup = new Group();
  private ghostTrailMesh: Mesh;
  private ghostTrailPos: Float32Array;
  private ghostTrailPts: Vector3[] = [];

  private tmpObj = new Object3D();
  private camPos = new Vector3(0, 4.5, 8);
  private camTarget = new Vector3(0, 0, -20);
  private camLandY = 0;
  private camLandVel = 0;
  private camAccelLag = 0;
  private camBlastShake = 0;
  private prevAirborne = false;
  private currentRoll = 0;
  private currentFov = 56;
  private lastStampS = -999;
  private sunDir = new Vector3(0.84, 0.36, 0.40).normalize();
  private fogColor = new Color(0xc2d5e8);
  private startupTasks: Array<{ label: string; promise: Promise<void> }> = [];

  constructor(canvas: HTMLCanvasElement, initialSkin: RiderSkin) {
    this.activeSkin = initialSkin;
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;

    this.scene = new Scene();
    this.scene.background = this.fogColor;
    this.scene.fog = new FogExp2(0xc2d5e8, 0.0024);

    this.camera = new PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.14, 2800);
    this.scene.add(this.camera);
    this.combatVisuals = new CombatVisuals(this.scene, this.camera);

    // Post-processing pipeline (Render -> Selective Bloom -> Speed/Vignette -> ACES Output)
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(
      new Vector2(window.innerWidth, window.innerHeight),
      0.24, // subtle crisp alpine sun & ice-ghost bloom
      0.55,
      0.94, // threshold strictly above normal snow so only specular glints & holo ghost bloom!
    );
    this.composer.addPass(this.bloomPass);

    this.cinematicPass = new ShaderPass(CINEMATIC_SHADER);
    this.composer.addPass(this.cinematicPass);
    this.composer.addPass(new OutputPass());

    // Dynamic Sky Dome (Per-Slope World Tour Skies + Animated Aurora Borealis + Starry Night!)
    this.skyMat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uSeason: { value: 0 },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uAurora: { value: 0 },
        uSkyHor: { value: new Color(0xd6e3f0) },
        uSkyMid: { value: new Color(0x75abe0) },
        uSkyZen: { value: new Color(0x2e61ad) },
        uSunDir: { value: new Vector3(0.84, 0.36, 0.4).normalize() },
        uSunCol: { value: new Color(0xfff1d6) },
      },
      side: BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new Mesh(new SphereGeometry(2200, 24, 14), this.skyMat);
    this.scene.add(this.skyDome);

    // Real Shadow-Casting Raking Alpine Sun + Cool Mountain Sky Hemisphere Fill + Night Headlamp!
    this.hemiLight = new HemisphereLight(0xdcebf9, 0x4f6787, 0.75);
    this.sunLight = new DirectionalLight(0xfff1d6, 2.35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.camera.left = -SHADOW_BOX;
    this.sunLight.shadow.camera.right = SHADOW_BOX;
    this.sunLight.shadow.camera.top = SHADOW_BOX;
    this.sunLight.shadow.camera.bottom = -SHADOW_BOX;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.target = this.sunTarget;

    this.rimLight = new DirectionalLight(0x9bc4ec, 0.55);
    this.rimLight.position.set(-70, 35, -60);

    // Powerful Alpine Night Headlamp SpotLight sweeping 55 m down the dark slope!
    this.headLamp = new SpotLight(0xeef6ff, 0, 72, Math.PI * 0.28, 0.55, 1.15);
    this.headLamp.target = this.headLampTarget;

    this.scene.add(
      this.hemiLight,
      this.sunLight,
      this.sunTarget,
      this.rimLight,
      this.headLamp,
      this.headLampTarget,
    );

    this.rockMat = new MeshStandardMaterial({
      color: 0x4b5360,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.trunkMat = new MeshStandardMaterial({
      color: 0x4a392c,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.kickerMat = new MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.02,
      envMapIntensity: 0.95,
    });
    this.flagAssets = createSlopeFlagAssets();

    this.scene.add(this.propsGroup);
    this.scene.add(this.finishGroup);
    this.scene.add(this.boostVisualGroup);
    this.scene.add(this.crystalVisualGroup);

    this.wordHuntVisuals = new WordHuntVisuals();
    this.scene.add(this.wordHuntVisuals.root);

    // Sculpted snowboard deck + bindings (hosts the real 49k-tri animated Mixamo human!)
    this.riderRig = new RiderRig(initialSkin);
    this.riderRig.root.traverse((o) => {
      if ((o as Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.scene.add(this.riderRig.root);

    // Volumetric backlit snow powder plumes + wind spindrift!
    this.snowFX = new VolumetricSnowFX(this.sunDir, pr);
    this.scene.add(this.snowFX.plumePoints, this.snowFX.spindriftPoints);

    // Real Skeletal Holographic Ice-Ghost Pacemaker
    this.ghostFallbackBody = new Group();
    const gMat = new MeshBasicMaterial({ color: 0x1eb9eb, transparent: true, opacity: 0.55 });
    const gBody = new Mesh(new BoxGeometry(0.54, 1.38, 0.3), gMat);
    gBody.position.y = 0.88;
    this.ghostFallbackBody.add(gBody);

    this.ghostBoardMesh = new Mesh(
      createSculptedSnowboardGeometry(),
      new MeshBasicMaterial({ color: 0x78ebff, transparent: true, opacity: 0.78 }),
    );
    this.ghostGroup.add(this.ghostFallbackBody, this.ghostBoardMesh);
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);

    const gTrailGeo = new BufferGeometry();
    this.ghostTrailPos = new Float32Array(70 * 2 * 3);
    const gTrailIdx: number[] = [];
    for (let i = 0; i < 69; i++) {
      const a = i * 2;
      gTrailIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    gTrailGeo.setAttribute('position', new BufferAttribute(this.ghostTrailPos, 3));
    gTrailGeo.setIndex(gTrailIdx);
    this.ghostTrailMesh = new Mesh(
      gTrailGeo,
      new MeshBasicMaterial({
        color: 0x35d0ff,
        transparent: true,
        opacity: 0.52,
        side: DoubleSide,
        depthWrite: false,
      }),
    );
    this.ghostTrailMesh.frustumCulled = false;
    this.ghostTrailMesh.visible = false;
    this.scene.add(this.ghostTrailMesh);

    this.loadAssets();
    const initialSkinPromise = this.setSkin(initialSkin);
    this.startupTasks.push({ label: '3D-персонаж Мишель', promise: initialSkinPromise });
    // Preload weapon GLBs & attach cached Michelle rig to bots right after character loads (no double fetch!)
    const weaponsPromise = initialSkinPromise.then(() =>
      this.combatVisuals.ensureAssetsLoaded(this.glbCache),
    );
    this.startupTasks.push({ label: '3D-модели оружия и соперников', promise: weaponsPromise });
  }

  /**
   * Resolves once ALL startup 3D models, HDRI, PBR snow/rock/bark textures, and weapon GLBs are loaded.
   */
  whenReady(onProgress?: (loaded: number, total: number, label: string) => void): Promise<void> {
    const tasks = this.startupTasks;
    const total = tasks.length;
    let loaded = 0;
    return Promise.all(
      tasks.map((t) =>
        t.promise
          .catch(() => {})
          .finally(() => {
            loaded++;
            onProgress?.(loaded, total, t.label);
          }),
      ),
    ).then(() => {});
  }

  private loadAssets(): void {
    const loader = new TextureLoader();
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const loadTex = (path: string, isColor: boolean): Promise<Texture> =>
      new Promise((resolve, reject) => {
        loader.load(
          path,
          (tex) => {
            tex.wrapS = RepeatWrapping;
            tex.wrapT = RepeatWrapping;
            tex.anisotropy = maxAniso;
            if (isColor) tex.colorSpace = SRGBColorSpace;
            resolve(tex);
          },
          undefined,
          reject,
        );
      });

    // 1) Alpine snowy mountain HDRI (IBL lighting + crisp sky + mirror goggles!)
    const pmrem = new PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const hdriPromise = new Promise<void>((resolve) => {
      new RGBELoader().load(
        './assets/hdri/horn-koppe_snow_1k.hdr',
        (hdr) => {
          const envMap = pmrem.fromEquirectangular(hdr).texture;
          hdr.dispose();
          pmrem.dispose();
          this.hdrEnvMap = envMap;
          this.scene.environment = envMap;
          this.applyAtmosphere();
          resolve();
        },
        undefined,
        () => {
          pmrem.dispose();
          resolve();
        },
      );
    });
    this.startupTasks.push({ label: 'HDRI-освещение и небо', promise: hdriPromise });

    // 2) Snow PBR sets (snow_02 packed, snow_03 deep powder)
    const snowPromise = Promise.all([
      loadTex('./assets/textures/snow_02_diff.jpg', true),
      loadTex('./assets/textures/snow_02_nor.jpg', false),
      loadTex('./assets/textures/snow_02_rough.jpg', false),
      loadTex('./assets/textures/snow_03_diff.jpg', true),
      loadTex('./assets/textures/snow_03_nor.jpg', false),
      loadTex('./assets/textures/snow_03_rough.jpg', false),
    ])
      .then(([pD, pN, pR, dD, dN, dR]) => {
        this.texMap.pD = pD;
        this.texMap.pN = pN;
        this.texMap.pR = pR;
        this.texMap.dD = dD;
        this.texMap.dN = dN;
        this.texMap.dR = dR;
        this.snowTexLoaded = true;
        this.bindTerrainTextures();
      })
      .catch(() => {});
    this.startupTasks.push({ label: 'PBR-текстуры снега', promise: snowPromise });

    // 3) Alpine cliff rock PBR
    const rockPromise = Promise.all([
      loadTex('./assets/textures/rock_face_03_diff.jpg', true),
      loadTex('./assets/textures/rock_face_03_nor.jpg', false),
      loadTex('./assets/textures/rock_face_03_rough.jpg', false),
    ])
      .then(([rD, rN, rR]) => {
        this.texMap.rD = rD;
        this.texMap.rN = rN;
        this.texMap.rR = rR;
        this.rockTexLoaded = true;
        this.rockMat.map = rD;
        this.rockMat.normalMap = rN;
        this.rockMat.normalScale.set(1.25, 1.25);
        this.rockMat.roughnessMap = rR;
        this.rockMat.color.set('#b8c1cf');
        this.rockMat.needsUpdate = true;
        this.bindTerrainTextures();
      })
      .catch(() => {});
    this.startupTasks.push({ label: 'Текстуры альпийских скал', promise: rockPromise });

    // 4) Rider Gore-Tex fabric weave PBR
    const fabricPromise = Promise.all([
      loadTex('./assets/textures/fabric_pattern_07_nor.jpg', false),
      loadTex('./assets/textures/fabric_pattern_07_rough.jpg', false),
    ])
      .then(([fN, fR]) => {
        this.fabricMaps = { normalMap: fN, roughnessMap: fR };
        this.riderRig.applyFabricMaps(this.fabricMaps);
        this.activeGlbRider?.applyFabricMaps(this.fabricMaps);
      })
      .catch(() => {});
    this.startupTasks.push({ label: 'Материалы экипировки', promise: fabricPromise });

    // 5) Pine bark PBR
    const barkPromise = Promise.all([
      loadTex('./assets/textures/bark_brown_01_diff.jpg', true),
      loadTex('./assets/textures/bark_brown_01_nor.jpg', false),
      loadTex('./assets/textures/bark_brown_01_rough.jpg', false),
    ])
      .then(([bD, bN, bR]) => {
        this.trunkMat.map = bD;
        this.trunkMat.normalMap = bN;
        this.trunkMat.normalScale.set(1.1, 1.1);
        this.trunkMat.roughnessMap = bR;
        this.trunkMat.color.set('#b8a493');
        this.trunkMat.needsUpdate = true;
      })
      .catch(() => {});
    this.startupTasks.push({ label: 'Текстуры леса', promise: barkPromise });

    // 6) CC0 Quaternius snowy alpine pines & boulders
    const envPromise = loadAlpineEnvAssets()
      .then((assets) => {
        this.envAssets = assets;
        this.applyAtmosphere();
        if (this.lastParams) {
          if (this.endlessMode) {
            for (const [idx, entry] of this.endlessChunks) {
              this.propsGroup.remove(entry.group);
              this.clearGroupSafe(entry.group);
              const rebuilt = this.buildPropsGroup(this.lastParams, entry.props, true);
              this.propsGroup.add(rebuilt);
              this.endlessChunks.set(idx, { props: entry.props, group: rebuilt });
            }
          } else if (this.lastProps) {
            this.rebuildProps(this.lastParams, this.lastProps);
          }
        }
      })
      .catch(() => {});
    this.startupTasks.push({ label: '3D-ёлки и валуны', promise: envPromise });
  }

  private bindTerrainTextures(): void {
    if (!this.terrainUniforms) return;
    const u = this.terrainUniforms;
    if (this.snowTexLoaded) {
      u.uPackedDiff.value = this.texMap.pD;
      u.uPackedNor.value = this.texMap.pN;
      u.uPackedRough.value = this.texMap.pR;
      u.uPowderDiff.value = this.texMap.dD;
      u.uPowderNor.value = this.texMap.dN;
      u.uPowderRough.value = this.texMap.dR;
      u.uHasSnowTex.value = 1.0;

      // Bind real Poly Haven snow_02 PBR maps directly onto snow kickers for seamless mountain realism!
      this.kickerMat.map = this.texMap.pD;
      this.kickerMat.normalMap = this.texMap.pN;
      this.kickerMat.normalScale.set(0.75, 0.75);
      this.kickerMat.roughnessMap = this.texMap.pR;
      this.kickerMat.needsUpdate = true;
    }
    if (this.rockTexLoaded) {
      u.uRockDiff.value = this.texMap.rD;
      u.uRockNor.value = this.texMap.rN;
      u.uRockRough.value = this.texMap.rR;
      u.uHasRockTex.value = 1.0;
    }
  }

  private createPbrTerrainMaterial(
    params: SeedParams,
    endless = false,
    trackLen = TRACK_LENGTH,
    straight = false,
  ): MeshStandardMaterial {
    const uniforms: TerrainUniforms = {
      uAmps: { value: straight ? new Vector4(0, 0, 0, 0) : new Vector4(...params.amps) },
      uFreqs: { value: new Vector4(...params.freqs) },
      uPhases: { value: new Vector4(...params.phases) },
      uTrackLen: { value: endless ? 1e7 : trackLen },
      uPackedInner: { value: straight ? JUMPS_PACKED_INNER : endless ? ENDLESS_PACKED_INNER : PACKED_INNER },
      uPackedOuter: { value: straight ? JUMPS_PACKED_OUTER : endless ? ENDLESS_PACKED_OUTER : PACKED_OUTER },
      uSunDir: { value: this.sunDir.clone() },
      uSeason: { value: this.seasonNum() },
      uNight: { value: this.isNight ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uGroundTint: { value: new Color(params.theme.groundTint) },
      uPowderTint: { value: new Color(params.theme.powderTint) },
      uRockTint: { value: new Color(params.theme.rockTint) },
      uEdgeGuide: { value: new Color(params.theme.edgeGuideColor) },
      uLavaGlow: { value: params.theme.lavaGlow },
      uRaceGuide: { value: this.raceGuideActive ? 1.0 : 0.0 },
      uOffTrack: { value: this.offTrackBlend },
      uDeformTex: { value: this.snowDeform.texture },
      uDeformOrigin: { value: this.snowDeform.origin },
      uDeformWorldSize: { value: DEFORM_WORLD_SIZE },
      uDeformTexel: { value: 1.0 / DEFORM_RES },
      uHasSnowTex: { value: 0.0 },
      uHasRockTex: { value: 0.0 },
      uPackedDiff: { value: null },
      uPackedNor: { value: null },
      uPackedRough: { value: null },
      uPowderDiff: { value: null },
      uPowderNor: { value: null },
      uPowderRough: { value: null },
      uRockDiff: { value: null },
      uRockNor: { value: null },
      uRockRough: { value: null },
    };
    this.terrainUniforms = uniforms;
    this.bindTerrainTextures();

    const mat = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.02,
      envMapIntensity: 0.95,
    });

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          attribute float aWall;
          uniform sampler2D uDeformTex;
          uniform vec2 uDeformOrigin;
          uniform float uDeformWorldSize;
          varying vec3 vCustomWorldPos;
          varying vec3 vCustomWorldNormal;
          varying float vCustomWall;
          varying float vCustomDepth;
          `,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          vec4 wpInit = modelMatrix * vec4(transformed, 1.0);
          vec2 dUv = (wpInit.xz - uDeformOrigin) / uDeformWorldSize + 0.5;
          float inBox = step(0.02, dUv.x) * step(dUv.x, 0.98) * step(0.02, dUv.y) * step(dUv.y, 0.98);
          float hCode = texture2D(uDeformTex, clamp(dUv, 0.0, 1.0)).r;
          // Real 3D vertex displacement: carve down up to -0.34m, lift outer snow lips +0.18m!
          float disp = ((hCode - 0.50196) * 2.0) * 0.32 * inBox * (1.0 - aWall);
          transformed.y += disp;
          vec4 wpFinal = modelMatrix * vec4(transformed, 1.0);
          vCustomWorldPos = wpFinal.xyz;
          vCustomWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
          vCustomWall = aWall;
          vCustomDepth = -(viewMatrix * wpFinal).z;
          `,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform vec4 uAmps;
          uniform vec4 uFreqs;
          uniform vec4 uPhases;
          uniform float uTrackLen;
          uniform float uPackedInner;
          uniform float uPackedOuter;
          uniform vec3 uSunDir;
          uniform float uSeason;
          uniform float uNight;
          uniform float uTime;
          uniform vec3 uGroundTint;
          uniform vec3 uPowderTint;
          uniform vec3 uRockTint;
          uniform vec3 uEdgeGuide;
          uniform float uLavaGlow;
          uniform float uRaceGuide;
          uniform float uOffTrack;
          uniform sampler2D uDeformTex;
          uniform vec2 uDeformOrigin;
          uniform float uDeformWorldSize;
          uniform float uDeformTexel;
          uniform float uHasSnowTex;
          uniform float uHasRockTex;
          uniform sampler2D uPackedDiff;
          uniform sampler2D uPackedNor;
          uniform sampler2D uPackedRough;
          uniform sampler2D uPowderDiff;
          uniform sampler2D uPowderNor;
          uniform sampler2D uPowderRough;
          uniform sampler2D uRockDiff;
          uniform sampler2D uRockNor;
          uniform sampler2D uRockRough;

          varying vec3 vCustomWorldPos;
          varying vec3 vCustomWorldNormal;
          varying float vCustomWall;
          varying float vCustomDepth;

          float centerXAnalytical(float s) {
            float rStart = smoothstep(10.0, 62.0, s);
            float rEnd = 1.0 - smoothstep(uTrackLen - 15.0, uTrackLen + 55.0, s) * 0.7;
            float r = rStart * rEnd;
            float raw =
              uAmps.x * sin(uFreqs.x * s + uPhases.x) +
              uAmps.y * sin(uFreqs.y * s + uPhases.y) +
              uAmps.z * sin(uFreqs.z * s + uPhases.z) +
              uAmps.w * sin(uFreqs.w * s + uPhases.w);
            return raw * r;
          }

          float hashSnow(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          vec3 dualSampleCol(sampler2D t, vec2 a, vec2 b) {
            return mix(texture2D(t, a).rgb, texture2D(t, b).rgb, 0.36);
          }
          vec3 dualSampleNor(sampler2D t, vec2 a, vec2 b) {
            return normalize(mix(texture2D(t, a).rgb * 2.0 - 1.0, texture2D(t, b).rgb * 2.0 - 1.0, 0.35));
          }
          float dualSampleRough(sampler2D t, vec2 a, vec2 b) {
            return mix(texture2D(t, a).r, texture2D(t, b).r, 0.35);
          }
          `,
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
          float kS = -vCustomWorldPos.z;
          float kCx = centerXAnalytical(kS);
          float kU = vCustomWorldPos.x - kCx;
          float kAbsU = abs(kU);
          float kPowder = smoothstep(uPackedInner, uPackedOuter, kAbsU);

          vec3 kNgeom = normalize(vCustomWorldNormal);
          float kSnowCap = smoothstep(0.68, 0.84, kNgeom.y);
          float kRockAmt = clamp(vCustomWall * (1.0 - kSnowCap * 0.86), 0.0, 1.0);
          float kDetailFade = smoothstep(145.0, 18.0, vCustomDepth);

          vec2 kUvSnowA = vec2(kU * 0.24, kS * 0.24);
          vec2 kUvSnowB = vec2(kU * 0.082 + 0.37, kS * 0.082 + 0.19);
          vec2 kUvRockA = vec2(vCustomWorldPos.x * 0.11, vCustomWorldPos.y * 0.11 + vCustomWorldPos.z * 0.08);
          vec2 kUvRockB = vec2(vCustomWorldPos.x * 0.041 + 0.23, vCustomWorldPos.z * 0.041 + vCustomWorldPos.y * 0.03);

          vec3 kAlbPacked = vec3(0.86, 0.88, 0.90) * uGroundTint;
          vec3 kAlbPowder = vec3(0.72, 0.78, 0.86) * uPowderTint;
          vec3 kAlbRock = uRockTint * 0.42;

          if (uHasSnowTex > 0.5) {
            vec3 pD = dualSampleCol(uPackedDiff, kUvSnowA, kUvSnowB);
            vec3 dD = dualSampleCol(uPowderDiff, kUvSnowA * 0.92, kUvSnowB * 1.05);
            kAlbPacked = mix(vec3(0.82, 0.84, 0.86), pD * vec3(1.06, 1.06, 1.04), 0.78) * uGroundTint;
            kAlbPowder = mix(vec3(0.68, 0.74, 0.82), dD * vec3(0.92, 0.95, 1.0), 0.82) * uPowderTint;
          }
          if (uHasRockTex > 0.5 && kRockAmt > 0.01) {
            vec3 rRaw = dualSampleCol(uRockDiff, kUvRockA, kUvRockB);
            float rLum = dot(rRaw, vec3(0.3, 0.59, 0.11));
            kAlbRock = mix(vec3(rLum), rRaw, 0.45) * uRockTint * 1.35;
          }

          vec3 kBaseCol = mix(mix(kAlbPacked, kAlbPowder, kPowder), kAlbRock, kRockAmt);

          // --- Alpine Spring (melting snow + wet meadows) & Summer (vibrant Swiss grass meadows + wildflowers!) ---
          float kGrassBlend = 0.0;
          if (uSeason > 0.01) {
            float mNoise =
              0.5 +
              0.28 * sin(kU * 0.19 + kS * 0.085) +
              0.22 * cos(kU * 0.34 - kS * 0.14 + sin(kS * 0.05) * 1.4);
            // Smooth worn sunlit meadow grass trail down center + lush deep emerald banks outside!
            vec3 kGrassTrack = vec3(0.38, 0.57, 0.22) * (0.86 + 0.22 * sin(kU * 0.45 + kS * 0.25));
            vec3 kGrassBank = vec3(0.20, 0.44, 0.16) * (0.84 + 0.26 * cos(kU * 0.38 - kS * 0.21));
            // Subtle sunlit yellow/white alpine wildflower speckles visible < 45m!
            vec2 kFlCell = floor(vCustomWorldPos.xz * 2.4);
            float kFlRnd = hashSnow(kFlCell);
            float kFlMask = smoothstep(44.0, 8.0, vCustomDepth) * smoothstep(0.955, 0.992, kFlRnd) * (0.35 + 0.65 * kPowder);
            vec3 kFlCol = kFlRnd > 0.976 ? vec3(0.98, 0.88, 0.28) : vec3(0.96, 0.96, 0.92);
            vec3 kMeadowCol = mix(kGrassTrack, kGrassBank, kPowder * 0.85);
            kMeadowCol = mix(kMeadowCol, kFlCol, kFlMask * 0.72);
            // Reuse real snow_02/snow_03 micro-texture contrast as subtle turf grain!
            kMeadowCol *= mix(vec3(0.85), kAlbPacked * 1.12, 0.45);

            // Spring (uSeason=1): patchy alpine thaw! Snow ribbons stay in cooler spots, meadows bloom on sunlit patches!
            float springGrass = smoothstep(0.38, 0.64, mNoise + kPowder * 0.18);
            // Summer (uSeason=2): full vibrant lush alpine meadows everywhere!
            kGrassBlend = uSeason < 1.0
              ? springGrass * uSeason
              : mix(springGrass, 1.0, uSeason - 1.0);
            kGrassBlend *= (1.0 - kRockAmt);

            vec3 kSummerRock = kAlbRock * vec3(1.18, 1.12, 1.02);
            vec3 kNonRock = mix(mix(kAlbPacked, kAlbPowder, kPowder), kMeadowCol, kGrassBlend);
            kBaseCol = mix(kNonRock, mix(kAlbRock, kSummerRock, clamp(uSeason * 0.5, 0.0, 1.0)), kRockAmt);
          }

          // Sample real 3D snow/turf deformation field (carved trench shadow core + ghost cyan frost!)
          vec2 kDUv = (vCustomWorldPos.xz - uDeformOrigin) / uDeformWorldSize + 0.5;
          float kInDeform = step(0.02, kDUv.x) * step(kDUv.x, 0.98) * step(0.02, kDUv.y) * step(kDUv.y, 0.98) * (1.0 - kRockAmt);
          vec4 kDef = texture2D(uDeformTex, clamp(kDUv, 0.0, 1.0));
          float kGroove = kDef.g * kInDeform;
          float kGhostFrost = kDef.b * kInDeform;
          vec3 kGrooveTint = mix(vec3(0.60, 0.72, 0.88), vec3(0.45, 0.38, 0.25), kGrassBlend);
          kBaseCol = mix(kBaseCol, kBaseCol * kGrooveTint, kGroove * 0.55);
          kBaseCol = mix(kBaseCol, vec3(0.18, 0.72, 0.92), kGhostFrost * 0.42);

          // Subtle couloir boundary berm cue + crisp contrast bed under glowing Race neon rails
          float kEdgeBand = exp(-pow((kAbsU - (uPackedInner + 0.65)) / 0.85, 2.0));
          kBaseCol = mix(kBaseCol, kBaseCol * vec3(0.78, 0.85, 0.95), kEdgeBand * 0.35 * (1.0 - kRockAmt));
          if (uRaceGuide > 0.5 && kS > -2.0 && kS < uTrackLen + 6.0) {
            float kRailBed = exp(-pow((kAbsU - (uPackedInner + 0.35)) / 0.52, 2.0));
            vec3 kBedTint = mix(vec3(0.06, 0.42, 0.36), vec3(0.55, 0.06, 0.12), uOffTrack);
            kBaseCol = mix(kBaseCol, kBedTint, kRailBed * 0.72 * (1.0 - kRockAmt));
          }

          float kStartLine = 1.0 - smoothstep(0.4, 0.6, abs(kS - 0.5));
          kBaseCol = mix(kBaseCol, vec3(0.04, 0.06, 0.10), kStartLine * (1.0 - kPowder * 0.7) * 0.72);

          float kFinBand = 1.0 - smoothstep(1.2, 1.4, abs(kS - uTrackLen));
          float kCheck = step(0.5, fract((kU + 20.0) * 0.5)) * step(0.5, fract(kS * 0.5))
                       + (1.0 - step(0.5, fract((kU + 20.0) * 0.5))) * (1.0 - step(0.5, fract(kS * 0.5)));
          vec3 kFinCol = mix(vec3(0.88, 0.88, 0.86), vec3(0.03, 0.05, 0.09), kCheck);
          kBaseCol = mix(kBaseCol, kFinCol, kFinBand * (1.0 - smoothstep(uPackedOuter, uPackedOuter + 2.5, kAbsU)) * 0.88);

          diffuseColor.rgb *= kBaseCol;
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          float roughnessFactor = roughness;
          float kRough = mix(0.36, 0.78, kPowder);
          if (uHasSnowTex > 0.5) {
            float pR = dualSampleRough(uPackedRough, kUvSnowA, kUvSnowB);
            float dR = dualSampleRough(uPowderRough, kUvSnowA * 0.92, kUvSnowB * 1.05);
            kRough = mix(clamp(pR * 0.62, 0.22, 0.76), clamp(dR * 1.05, 0.54, 0.96), kPowder);
          }
          if (uHasRockTex > 0.5 && kRockAmt > 0.01) {
            kRough = mix(kRough, clamp(dualSampleRough(uRockRough, kUvRockA, kUvRockB), 0.60, 0.98), kRockAmt);
          }
          // Freshly carved compressed snow track catches icy specular highlights!
          kRough = mix(kRough, 0.22, kGroove * 0.65);
          roughnessFactor = kRough;
          `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
          // Analytical world tangent basis (ZERO dFdx/dFdy/fwidth!)
          vec3 kUpRef = abs(kNgeom.y) > 0.92 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
          vec3 kT = normalize(cross(kUpRef, kNgeom));
          vec3 kB = normalize(cross(kNgeom, kT));
          vec3 kWorldN = kNgeom;

          if (uHasSnowTex > 0.5) {
            vec3 pN = dualSampleNor(uPackedNor, kUvSnowA, kUvSnowB);
            vec3 dN = dualSampleNor(uPowderNor, kUvSnowA * 0.92, kUvSnowB * 1.05);
            vec3 sN = normalize(mix(pN, dN, kPowder));
            float sStr = mix(0.45, 0.92, kPowder) * kDetailFade * (1.0 - kRockAmt);
            kWorldN = normalize(kT * sN.x * sStr + kB * sN.y * sStr + kNgeom);
          }
          if (uHasRockTex > 0.5 && kRockAmt > 0.01) {
            vec3 rN = dualSampleNor(uRockNor, kUvRockA, kUvRockB);
            vec3 rWorld = normalize(kT * rN.x * 1.25 * kDetailFade + kB * rN.y * 1.25 * kDetailFade + kNgeom);
            kWorldN = normalize(mix(kWorldN, rWorld, kRockAmt));
          }

          // Real 3D carved snow trench normal perturbation from finite differences of uDeformTex!
          if (kInDeform > 0.5) {
            float hL = texture2D(uDeformTex, kDUv - vec2(uDeformTexel, 0.0)).r;
            float hR = texture2D(uDeformTex, kDUv + vec2(uDeformTexel, 0.0)).r;
            float hD = texture2D(uDeformTex, kDUv - vec2(0.0, uDeformTexel)).r;
            float hU = texture2D(uDeformTex, kDUv + vec2(0.0, uDeformTexel)).r;
            vec3 trenchGrad = vec3((hL - hR) * 2.6, 0.0, (hD - hU) * 2.6);
            kWorldN = normalize(kWorldN + trenchGrad);
          }

          normal = normalize((viewMatrix * vec4(kWorldN, 0.0)).xyz);
          `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          #include <emissivemap_fragment>
          // Subtle icy cyan Subsurface Scattering glow on snow shadow terminator (winter/spring snow only!)
          float kNdl = dot(kWorldN, uSunDir);
          float kSnowHere = (1.0 - kRockAmt) * (1.0 - kGrassBlend);
          float kSss = smoothstep(-0.38, 0.16, kNdl) * (1.0 - smoothstep(0.05, 0.65, max(0.0, kNdl))) * kSnowHere;
          totalEmissiveRadiance += vec3(0.03, 0.09, 0.16) * kSss * (0.75 + 0.35 * kPowder) * (1.0 - uNight * 0.7);

          // Journey-style view-dependent HDR snow crystal sparkles (snow surfaces only!)
          float kSparkleFade = smoothstep(46.0, 6.0, vCustomDepth) * smoothstep(-0.04, 0.35, kNdl) * kSnowHere;
          if (kSparkleFade > 0.01) {
            vec3 kV = normalize(cameraPosition - vCustomWorldPos);
            vec3 kH = normalize(uSunDir + kV);
            vec2 kCell = floor(vCustomWorldPos.xz * 3.1);
            float kRnd = hashSnow(kCell);
            vec3 kMicroN = normalize(kWorldN + vec3((kRnd - 0.5) * 0.48, 0.0, (fract(kRnd * 17.3) - 0.5) * 0.48));
            float kGlint = pow(max(0.0, dot(kMicroN, kH)), 150.0) * smoothstep(0.91, 0.99, kRnd);
            totalEmissiveRadiance += mix(vec3(1.5, 1.48, 1.40), vec3(0.8, 1.1, 1.5), uNight) * kGlint * kSparkleFade * (0.85 + 0.5 * kPowder);
          }

          // Luminous guide edges (glow in Night, Arctic Aurora, or Volcanic Ember!)
          float kEdgeGlowAmt = max(uNight * 0.55, uLavaGlow * 0.22);
          if (kEdgeGlowAmt > 0.04) {
            totalEmissiveRadiance += uEdgeGuide * kEdgeBand * kEdgeGlowAmt;
          }

          // Glowing Neon Track-Boundary Rails in Race mode (emerald-cyan inside track -> pulsing red when off-track!)
          if (uRaceGuide > 0.5 && kS > -2.0 && kS < uTrackLen + 6.0) {
            float kRail = exp(-pow((kAbsU - (uPackedInner + 0.35)) / 0.34, 2.0));
            float kHalo = exp(-pow((kAbsU - (uPackedInner + 0.35)) / 1.15, 2.0));
            float kFlow = 0.74 + 0.26 * sin(kS * 0.52 - uTime * 10.5);
            float kWarnPulse = 0.62 + 0.38 * sin(uTime * 16.0);
            vec3 kOkCol = vec3(0.08, 1.45, 0.78);
            vec3 kBadCol = vec3(1.95, 0.14, 0.24);
            vec3 kRailCol = mix(kOkCol * kFlow, kBadCol * kWarnPulse, uOffTrack);
            totalEmissiveRadiance += kRailCol * (kRail * 1.15 + kHalo * 0.26) * (1.0 - kRockAmt * 0.7);
          }

          // Molten glowing lava veins snaking through steep volcanic canyon cliffs!
          if (uLavaGlow > 0.05 && kRockAmt > 0.22) {
            float lCrack = abs(sin(vCustomWorldPos.x * 0.28 + sin(vCustomWorldPos.z * 0.14) * 2.1) * cos(vCustomWorldPos.z * 0.17 + vCustomWorldPos.y * 0.22));
            float lPulse = 0.78 + 0.22 * sin(uTime * 2.6 + vCustomWorldPos.z * 0.09);
            float lMask = smoothstep(0.12, 0.015, lCrack) * smoothstep(0.22, 0.75, kRockAmt);
            totalEmissiveRadiance += vec3(2.8, 0.68, 0.08) * lMask * lPulse * uLavaGlow * (0.85 + 0.45 * uNight);
          }

          // Faint ethereal frost glow along Ghost's carved snow trench
          totalEmissiveRadiance += vec3(0.10, 0.62, 0.95) * kGhostFrost * 0.48;
          `,
        );
    };

    return mat;
  }

  private clearGroupSafe(group: Group): void {
    while (group.children.length > 0) {
      const child = group.children.pop()!;
      if ((child as Group).children?.length > 0) {
        this.clearGroupSafe(child as Group);
      }
      const mesh = child as Mesh;
      if (mesh.isMesh) {
        const isEnvGeo =
          this.envAssets &&
          (this.envAssets.pine1.parts.some((p) => p.geometry === mesh.geometry) ||
            this.envAssets.pine2.parts.some((p) => p.geometry === mesh.geometry) ||
            this.envAssets.rock1.parts.some((p) => p.geometry === mesh.geometry));
        const isEnvMat =
          this.envAssets &&
          (this.envAssets.pine1.parts.some((p) => p.material === mesh.material) ||
            this.envAssets.pine2.parts.some((p) => p.material === mesh.material) ||
            this.envAssets.rock1.parts.some((p) => p.material === mesh.material));
        if (!isEnvGeo && !this.flagAssets.isSharedGeo(mesh.geometry)) {
          mesh.geometry?.dispose();
        }
        if (
          !isEnvMat &&
          mesh.material !== this.rockMat &&
          mesh.material !== this.trunkMat &&
          mesh.material !== this.kickerMat &&
          !this.flagAssets.isSharedMat(mesh.material)
        ) {
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => {
              if (!this.flagAssets.isSharedMat(m)) m.dispose();
            });
          } else {
            mesh.material?.dispose();
          }
        }
      }
    }
  }

  private buildKickerMesh(params: SeedParams, k: KickerItem, endless: boolean): Group {
    const grp = new Group();
    // Natural wind-sculpted backcountry snow kicker:
    // - Wide organic snow-drift apron tapering smoothly into the surrounding mountain snow
    // - Real Poly Haven snow_02 diffuse + normal + roughness PBR textures via world-space UVs
    // - Sloped natural packed-snow landing back-face (NO plastic box cliff!)
    const segS = k.height > 6 ? 28 : 22;
    const segX = 16;
    const halfCore = k.width * 0.5;
    const skirtExt = 2.1 + Math.max(0, k.height - 2.5) * 0.45; // grand drifted snow-skirt proportional to mega-ramp height!
    const halfFull = halfCore + skirtExt;
    const backRunout = 3.2 + Math.max(0, k.height - 2.5) * 0.85; // sweeping monumental packed-snow back drop!
    const totalLen = k.length + backRunout;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const colDeck = new Color(0xeef2f6); // sunlit groomed snow deck
    const colLipDye = new Color(0x8ec2e2); // subtle natural piste-blue lip line (like Natural Selection!)
    const colFlank = new Color(0xc9d9ea); // cool wind-packed drift flank
    const colBack = new Color(0x9fb8d4); // shaded rear snow bank
    const tmpCol = new Color();

    const arr = [k];
    const tLen = this.activeTrackLen;
    const isStraight = this.straightMode;
    const sSample = sampleTerrain(params, k.x, k.sStart, undefined, endless, tLen, isStraight);

    for (let iz = 0; iz <= segS; iz++) {
      const fracTotal = iz / segS;
      const sOff = fracTotal * totalLen;
      const s = k.sStart + sOff;
      const inBack = sOff > k.length;
      const tz = inBack ? 1.0 : sOff / k.length;
      const backT = inBack ? (sOff - k.length) / backRunout : 0;
      const kxCenter = k.xStart !== undefined ? k.xStart + (k.x - k.xStart) * tz : k.x;

      for (let ix = 0; ix <= segX; ix++) {
        const tx = (ix / segX) * 2 - 1;
        const absX = Math.abs(tx) * halfFull;
        const x = kxCenter + tx * halfFull;
        sampleTerrain(params, x, s, sSample, endless, tLen, isStraight);

        // Smooth lateral drift profile: flat groomed deck across |x| <= halfCore, soft snow-drift slope on flanks
        const edgeRatio = Math.max(0, Math.min(1, (absX - (halfCore - 0.35)) / (skirtExt + 0.35)));
        const latMask = 1 - edgeRatio * edgeRatio * (3 - 2 * edgeRatio);

        // Longitudinal height: exact parabolic launch curve up to lip, then smooth natural snow drop behind lip!
        let lift = 0;
        if (!inBack) {
          const ks = sampleKickers(arr, x, s);
          const driftLift = k.height * Math.pow(tz, 1.85) * latMask;
          lift = absX <= halfCore ? ks.liftY : driftLift;
        } else {
          const dropMask = Math.cos(backT * Math.PI * 0.5);
          lift = k.height * dropMask * dropMask * latMask;
        }

        // Subtle organic wind-drift undulation ONLY on outer skirts (never disturbs launch track!)
        const driftNoise =
          edgeRatio > 0.12 && edgeRatio < 0.92
            ? (Math.sin(s * 0.65 + x * 0.8) * 0.08 + Math.cos(s * 1.1 - x * 0.5) * 0.05) * latMask
            : 0;
        // Tuck outer perimeter vertices 7 cm under terrain so ZERO floating seams ever appear
        const perimeterSink = edgeRatio > 0.94 || iz === 0 || iz === segS ? -0.07 : 0;

        const y = sSample.y + lift + driftNoise + perimeterSink;
        positions.push(x, y, -s);
        normals.push(0, 1, 0);
        // World-space snow UVs matching exact scale of terrain snow_02 PBR maps!
        uvs.push(x * 0.24, s * 0.24);

        // Natural alpine snow shading + subtle soft blue piste-dye guide line near takeoff lip
        const lipDye = !inBack && tz > 0.87 && tz < 0.98 && edgeRatio < 0.08 ? 0.32 : 0;
        tmpCol.copy(colDeck).lerp(colFlank, edgeRatio * 0.65);
        if (inBack) {
          tmpCol.lerp(colBack, Math.sin(backT * Math.PI) * 0.68);
        } else if (lipDye > 0) {
          tmpCol.lerp(colLipDye, lipDye);
        }
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }

    const row = segX + 1;
    for (let iz = 0; iz < segS; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new Mesh(geo, this.kickerMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);

    // Sleek backcountry fiberglass slalom marker wands with slim tapered cloth pennants
    const sLip = k.sStart + k.length - 0.4;
    const wandGeo = new CylinderGeometry(0.018, 0.026, 1.85, 6);
    wandGeo.translate(0, 0.92, 0);
    const wandMat = new MeshStandardMaterial({ color: 0x1e2836, roughness: 0.45, metalness: 0.25 });
    const collarGeo = new CylinderGeometry(0.028, 0.028, 0.24, 6);
    collarGeo.translate(0, 1.48, 0);
    const collarMat = new MeshStandardMaterial({ color: 0xd84c2e, roughness: 0.5, metalness: 0.06 });

    const penGeo = new BufferGeometry();
    penGeo.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, 0.14, 0, 0, -0.12, 0, 0.42, 0.03, 0.04]), 3),
    );
    penGeo.computeVertexNormals();
    const penMat = new MeshStandardMaterial({
      color: 0xd94e30,
      roughness: 0.72,
      metalness: 0.02,
      side: DoubleSide,
    });

    for (const side of [-1, 1]) {
      const fx = k.x + side * (halfCore + 0.35);
      const fs = sampleTerrain(params, fx, sLip, undefined, endless, tLen, isStraight);
      const wand = new Mesh(wandGeo, wandMat);
      wand.position.set(fx, fs.y + k.height * 0.72, -sLip);
      wand.rotation.z = side * -0.12;
      wand.castShadow = true;

      const collar = new Mesh(collarGeo, collarMat);
      const pennant = new Mesh(penGeo, penMat);
      pennant.position.set(0, 1.66, 0);
      pennant.scale.x = side;
      wand.add(collar, pennant);
      grp.add(wand);
    }

    return grp;
  }

  private buildLogMesh(lg: LogItem): Group {
    const grp = new Group();
    grp.position.set(lg.x, lg.y + lg.radius * 0.65, -lg.s);
    grp.rotation.y = lg.yaw;

    const trunkGeo = new CylinderGeometry(lg.radius * 0.88, lg.radius * 1.08, lg.length, 9);
    trunkGeo.rotateZ(Math.PI * 0.5);
    const trunk = new Mesh(trunkGeo, this.trunkMat);
    trunk.castShadow = true;
    trunk.receiveShadow = true;

    // Snow blanket crust resting along the top of the fallen timber log
    const snowGeo = new CylinderGeometry(lg.radius * 0.72, lg.radius * 0.86, lg.length * 0.92, 7, 1, false, -Math.PI * 0.45, Math.PI * 0.9);
    snowGeo.rotateZ(Math.PI * 0.5);
    const snowCap = new Mesh(
      snowGeo,
      new MeshStandardMaterial({ color: 0xecf3fa, roughness: 0.58, metalness: 0.02 }),
    );
    snowCap.position.y = lg.radius * 0.24;
    snowCap.receiveShadow = true;

    grp.add(trunk, snowCap);
    return grp;
  }

  private buildPropsGroup(params: SeedParams, props: TrackProps, endless: boolean): Group {
    const grp = new Group();
    const allRocks = props.obstacleRocks.length > 0 ? [...props.rocks, ...props.obstacleRocks] : props.rocks;

    if (this.envAssets) {
      if (allRocks.length > 0) {
        const rockMats: Matrix4[] = [];
        for (let i = 0; i < allRocks.length; i++) {
          const rk = allRocks[i];
          this.tmpObj.position.set(rk.x, rk.y - 0.14, -rk.s);
          this.tmpObj.rotation.set(0.12 * (i % 3), rk.rotY, 0.1 * rk.side);
          this.tmpObj.scale.set(rk.radius * 0.95, rk.height * 0.88, rk.radius * 0.95);
          this.tmpObj.updateMatrix();
          rockMats.push(this.tmpObj.matrix.clone());
        }
        grp.add(buildInstancedAssetGroup(this.envAssets.rock1, rockMats));
      }

      if (props.trees.length > 0) {
        const p1Mats: Matrix4[] = [];
        const p2Mats: Matrix4[] = [];
        for (let i = 0; i < props.trees.length; i++) {
          const tr = props.trees[i];
          const hScale = tr.scale * (0.9 + tr.tint * 0.45);
          this.tmpObj.position.set(tr.x, tr.y - 0.35, -tr.s);
          this.tmpObj.rotation.set(0, tr.rotY, 0);
          this.tmpObj.scale.set(tr.scale * 1.1, hScale * 1.1, tr.scale * 1.1);
          this.tmpObj.updateMatrix();
          if (i % 2 === 0) p1Mats.push(this.tmpObj.matrix.clone());
          else p2Mats.push(this.tmpObj.matrix.clone());
        }
        if (p1Mats.length > 0) grp.add(buildInstancedAssetGroup(this.envAssets.pine1, p1Mats));
        if (p2Mats.length > 0) grp.add(buildInstancedAssetGroup(this.envAssets.pine2, p2Mats));
      }
    } else {
      if (allRocks.length > 0) {
        const rockGeo = createDisplacedBoulderGeometry();
        const rockInst = new InstancedMesh(rockGeo, this.rockMat, allRocks.length);
        rockInst.castShadow = true;
        rockInst.receiveShadow = true;
        for (let i = 0; i < allRocks.length; i++) {
          const rk = allRocks[i];
          this.tmpObj.position.set(rk.x, rk.y + rk.height * 0.22, -rk.s);
          this.tmpObj.rotation.set(0.18 * (i % 3), rk.rotY, 0.14 * rk.side);
          this.tmpObj.scale.set(rk.radius, rk.height, rk.radius * 0.9);
          this.tmpObj.updateMatrix();
          rockInst.setMatrixAt(i, this.tmpObj.matrix);
        }
        rockInst.instanceMatrix.needsUpdate = true;
        grp.add(rockInst);
      }

      const treeCount = props.trees.length;
      if (treeCount > 0) {
        const trunkGeo = new CylinderGeometry(0.16, 0.26, 2.2, 7);
        trunkGeo.translate(0, 1.0, 0);
        const trunkInst = new InstancedMesh(trunkGeo, this.trunkMat, treeCount);
        trunkInst.castShadow = true;
        trunkInst.receiveShadow = true;
        const boughMat = new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.88,
          metalness: 0.02,
          flatShading: true,
        });
        const tier1Geo = createRuffledConiferTier(1.95, 2.8, 10);
        const tier2Geo = createRuffledConiferTier(1.48, 2.6, 10);
        const tier3Geo = createRuffledConiferTier(0.95, 2.3, 9);
        const tier1Inst = new InstancedMesh(tier1Geo, boughMat, treeCount);
        const tier2Inst = new InstancedMesh(tier2Geo, boughMat, treeCount);
        const tier3Inst = new InstancedMesh(tier3Geo, boughMat, treeCount);
        for (const inst of [tier1Inst, tier2Inst, tier3Inst]) {
          inst.castShadow = true;
          inst.receiveShadow = true;
        }
        for (let i = 0; i < treeCount; i++) {
          const tr = props.trees[i];
          const hScale = tr.scale * (0.92 + tr.tint * 0.42);
          const baseY = tr.y - 0.3;
          this.tmpObj.position.set(tr.x, baseY, -tr.s);
          this.tmpObj.rotation.set(0, tr.rotY, 0);
          this.tmpObj.scale.set(tr.scale, hScale, tr.scale);
          this.tmpObj.updateMatrix();
          trunkInst.setMatrixAt(i, this.tmpObj.matrix);
          this.tmpObj.position.set(tr.x, baseY + 1.05 * hScale, -tr.s);
          this.tmpObj.updateMatrix();
          tier1Inst.setMatrixAt(i, this.tmpObj.matrix);
          this.tmpObj.position.set(tr.x, baseY + 2.65 * hScale, -tr.s);
          this.tmpObj.rotation.set(0, tr.rotY + 0.55, 0);
          this.tmpObj.updateMatrix();
          tier2Inst.setMatrixAt(i, this.tmpObj.matrix);
          this.tmpObj.position.set(tr.x, baseY + 4.1 * hScale, -tr.s);
          this.tmpObj.rotation.set(0, tr.rotY + 1.15, 0);
          this.tmpObj.updateMatrix();
          tier3Inst.setMatrixAt(i, this.tmpObj.matrix);
        }
        trunkInst.instanceMatrix.needsUpdate = true;
        tier1Inst.instanceMatrix.needsUpdate = true;
        tier2Inst.instanceMatrix.needsUpdate = true;
        tier3Inst.instanceMatrix.needsUpdate = true;
        grp.add(trunkInst, tier1Inst, tier2Inst, tier3Inst);
      }
    }

    // Branded Alpine Snowboard Competition Feather Flags ("STARPETS" wind-flutter banners!)
    if (props.stakes.length > 0) {
      const poleInst = new InstancedMesh(this.flagAssets.poleGeo, this.flagAssets.poleMat, props.stakes.length);
      poleInst.castShadow = true;
      poleInst.receiveShadow = true;

      const blueMatrices: Matrix4[] = [];
      const apexMatrices: Matrix4[] = [];

      for (let i = 0; i < props.stakes.length; i++) {
        const st = props.stakes[i];
        // Keep banners outside the track while BOTH left & right flags face +Z toward the rider (zero mirrored text!)
        const posX = st.side < 0 ? st.x - 0.85 : st.x + 0.05;
        const yaw = st.side < 0 ? 0.24 : -0.24;
        const sc = st.isInnerApex ? 1.12 : 1.0;

        this.tmpObj.position.set(posX, st.y - 0.1, -st.s);
        this.tmpObj.rotation.set(0, yaw, st.tiltX * 0.65);
        this.tmpObj.scale.set(sc, sc, sc);
        this.tmpObj.updateMatrix();

        poleInst.setMatrixAt(i, this.tmpObj.matrix);
        if (st.isInnerApex) apexMatrices.push(this.tmpObj.matrix.clone());
        else blueMatrices.push(this.tmpObj.matrix.clone());
      }
      poleInst.instanceMatrix.needsUpdate = true;
      grp.add(poleInst);

      if (blueMatrices.length > 0) {
        const blueInst = new InstancedMesh(
          this.flagAssets.clothGeo,
          this.flagAssets.blueFlagMat,
          blueMatrices.length,
        );
        blueInst.castShadow = true;
        blueInst.receiveShadow = true;
        for (let i = 0; i < blueMatrices.length; i++) blueInst.setMatrixAt(i, blueMatrices[i]);
        blueInst.instanceMatrix.needsUpdate = true;
        grp.add(blueInst);
      }

      if (apexMatrices.length > 0) {
        const apexInst = new InstancedMesh(
          this.flagAssets.clothGeo,
          this.flagAssets.apexFlagMat,
          apexMatrices.length,
        );
        apexInst.castShadow = true;
        apexInst.receiveShadow = true;
        for (let i = 0; i < apexMatrices.length; i++) apexInst.setMatrixAt(i, apexMatrices[i]);
        apexInst.instanceMatrix.needsUpdate = true;
        grp.add(apexInst);
      }
    }

    // Sculpted 3D snow kickers / ramps
    for (let i = 0; i < props.kickers.length; i++) {
      grp.add(this.buildKickerMesh(params, props.kickers[i], endless));
    }

    // Fallen alpine timber logs
    for (let i = 0; i < props.logs.length; i++) {
      grp.add(this.buildLogMesh(props.logs[i]));
    }

    return grp;
  }

  private rebuildProps(params: SeedParams, props: TrackProps): void {
    this.clearGroupSafe(this.propsGroup);
    this.propsGroup.add(this.buildPropsGroup(params, props, false));
  }

  private fillTerrainWindow(params: SeedParams, sStart: number, sEnd: number, endless: boolean): void {
    if (!this.terrainMesh) return;
    const cols = this.terrainCols;
    const rows = this.terrainRows;
    const geo = this.terrainMesh.geometry;
    const posAttr = geo.getAttribute('position') as BufferAttribute;
    const norAttr = geo.getAttribute('normal') as BufferAttribute;
    const wallAttr = geo.getAttribute('aWall') as BufferAttribute;
    const positions = posAttr.array as Float32Array;
    const normals = norAttr.array as Float32Array;
    const walls = wallAttr.array as Float32Array;

    const tLen = this.activeTrackLen;
    const isStraight = this.straightMode;
    const isOpenVista = isStraight || Boolean(params.openWorld);
    const halfW = isOpenVista ? 185 : HALF_MESH_WIDTH;
    const sample = sampleTerrain(params, 0, 0, undefined, endless, tLen, isStraight);
    let vi = 0;
    for (let r = 0; r <= rows; r++) {
      const rs = r / rows;
      const s = sStart + rs * (sEnd - sStart);
      const cx = centerX(params, s, endless, tLen, isStraight);
      for (let c = 0; c <= cols; c++) {
        const tc = (c / cols) * 2 - 1;
        const u = Math.sign(tc) * (0.42 * Math.abs(tc) + 0.58 * tc * tc) * halfW;
        const x = cx + u;
        sampleTerrain(params, x, s, sample, endless, tLen, isStraight);

        positions[vi * 3 + 0] = x;
        positions[vi * 3 + 1] = sample.y;
        positions[vi * 3 + 2] = -s;

        const nx = -sample.dhdx;
        const ny = 1.0;
        const nz = sample.dhds;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        normals[vi * 3 + 0] = nx * invLen;
        normals[vi * 3 + 1] = ny * invLen;
        normals[vi * 3 + 2] = nz * invLen;

        walls[vi] = sample.wallBlend;
        vi++;
      }
    }
    posAttr.needsUpdate = true;
    norAttr.needsUpdate = true;
    wallAttr.needsUpdate = true;
    geo.computeBoundingSphere();
  }

  private refreshMergedEndlessProps(): void {
    const m = this.mergedEndlessProps;
    m.rocks.length = 0;
    m.trees.length = 0;
    m.stakes.length = 0;
    m.kickers.length = 0;
    m.logs.length = 0;
    m.obstacleRocks.length = 0;
    m.boostPickups.length = 0;
    for (const entry of this.endlessChunks.values()) {
      m.rocks.push(...entry.props.rocks);
      m.trees.push(...entry.props.trees);
      m.kickers.push(...entry.props.kickers);
      m.logs.push(...entry.props.logs);
      m.obstacleRocks.push(...entry.props.obstacleRocks);
      m.boostPickups.push(...entry.props.boostPickups);
    }
  }

  private buildBoostPickupVisual(): Group {
    const grp = new Group();
    // Glowing electric-cyan Nitro ring + vertical beacon + spinning twin turbo core!
    const ring = new Mesh(
      new TorusGeometry(0.72, 0.06, 8, 22),
      new MeshBasicMaterial({ color: 0x00e5ff }),
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = -0.38;

    const beacon = new Mesh(
      new CylinderGeometry(0.24, 0.56, 4.4, 10, 1, true),
      new MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.16,
        side: DoubleSide,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    beacon.position.y = 1.6;

    const core = new Mesh(
      new OctahedronGeometry(0.42, 0),
      new MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x00c8ff,
        emissiveIntensity: 1.4,
        roughness: 0.15,
        metalness: 0.75,
      }),
    );
    core.scale.set(0.85, 1.35, 0.85);
    core.name = 'core';

    grp.add(ring, beacon, core);
    this.boostVisualGroup.add(grp);
    return grp;
  }

  private clearBoostVisuals(): void {
    for (const g of this.boostVisualMap.values()) {
      this.boostVisualGroup.remove(g);
    }
    this.boostVisualMap.clear();
  }

  private buildCrystalVisual(tier: 0 | 1 | 2): Group {
    const grp = new Group();
    const isGold = tier === 2;
    const isMag = tier === 1;
    const colHex = isGold ? 0xfff04d : isMag ? 0xff5ce6 : 0x3ef7ff;
    const emHex = isGold ? 0xffa600 : isMag ? 0xd91aff : 0x00c8ff;
    const sc = isGold ? 1.32 : isMag ? 1.12 : 0.96;

    const shard = new Mesh(
      new OctahedronGeometry(0.56 * sc, 0),
      new MeshStandardMaterial({
        color: colHex,
        emissive: emHex,
        emissiveIntensity: 1.45,
        roughness: 0.12,
        metalness: 0.55,
      }),
    );
    shard.scale.set(0.75, 1.55, 0.75);
    shard.name = 'shard';

    const halo = new Mesh(
      new TorusGeometry(0.92 * sc, 0.045, 7, 22),
      new MeshBasicMaterial({
        color: colHex,
        transparent: true,
        opacity: 0.72,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.name = 'halo';

    grp.add(shard, halo);
    this.crystalVisualGroup.add(grp);
    return grp;
  }

  private clearCrystalVisuals(): void {
    for (const g of this.crystalVisualMap.values()) {
      this.crystalVisualGroup.remove(g);
    }
    this.crystalVisualMap.clear();
  }

  /**
   * Streams infinite Endless terrain window, 180 m prop chunks, and surrounding alpine massif!
   */
  updateEndlessStream(params: SeedParams, currentS: number): TrackProps {
    if (!this.endlessMode) return this.lastProps ?? this.mergedEndlessProps;

    // 1) Slide playable 580 m terrain mesh forward in-place (zero GPU reallocation!)
    if (currentS > this.terrainWinStart + 150) {
      this.terrainWinStart = Math.floor((currentS - 50) / 100) * 100;
      this.fillTerrainWindow(params, this.terrainWinStart, this.terrainWinStart + 580, true);
    }

    // 2) Keep surrounding 2.4 km alpine mountain massif centered ahead forever!
    if (currentS > this.massifOriginS + 380) {
      this.massifOriginS = Math.floor(currentS / 350) * 350;
      if (this.massifMesh) {
        this.massifMesh.geometry.dispose();
        (this.massifMesh.material as ShaderMaterial).dispose();
        this.scene.remove(this.massifMesh);
      }
      this.massifMesh = createAlpineMassifMesh(
        params,
        this.sunDir,
        this.fogColor,
        this.massifOriginS,
        true,
        this.seasonNum(),
        this.isNight ? 1 : 0,
        Boolean(params.openWorld),
      );
      this.scene.add(this.massifMesh);
    }

    // 3) Stream 180 m prop chunks [curChunk - 1 .. curChunk + 2]
    const curChunk = Math.max(0, Math.floor(currentS / ENDLESS_CHUNK_LEN));
    const minChunk = Math.max(0, curChunk - 1);
    const maxChunk = curChunk + 2;
    let changed = false;

    for (const [idx, entry] of this.endlessChunks) {
      if (idx < minChunk || idx > maxChunk) {
        this.propsGroup.remove(entry.group);
        this.clearGroupSafe(entry.group);
        this.endlessChunks.delete(idx);
        changed = true;
      }
    }
    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (!this.endlessChunks.has(idx)) {
        const chunkProps = generateEndlessChunk(params, idx);
        const group = this.buildPropsGroup(params, chunkProps, true);
        this.propsGroup.add(group);
        this.endlessChunks.set(idx, { props: chunkProps, group });
        changed = true;
      }
    }
    if (changed) {
      this.refreshMergedEndlessProps();
    }
    return this.mergedEndlessProps;
  }

  buildTrack(
    params: SeedParams,
    props: TrackProps,
    endless = false,
    trackLen = TRACK_LENGTH,
    straight = false,
  ): void {
    this.lastParams = params;
    this.lastProps = props;
    this.endlessMode = endless;
    this.activeTrackLen = trackLen;
    this.straightMode = straight;
    this.activeCrystals = props.crystals ?? [];
    this.staticBoostPickups = endless ? [] : props.boostPickups;
    this.massifOriginS = 0;

    if (this.terrainMesh) {
      this.terrainMesh.geometry.dispose();
      this.terrainMat?.dispose();
      this.scene.remove(this.terrainMesh);
      this.terrainMesh = null;
      this.terrainMat = null;
      this.terrainUniforms = null;
    }
    if (this.massifMesh) {
      this.massifMesh.geometry.dispose();
      (this.massifMesh.material as ShaderMaterial).dispose();
      this.scene.remove(this.massifMesh);
      this.massifMesh = null;
    }
    this.clearGroupSafe(this.finishGroup);
    this.clearGroupSafe(this.propsGroup);
    this.clearBoostVisuals();
    this.clearCrystalVisuals();
    this.endlessChunks.clear();

    // Rolling 580 m dense window for Endless mode; full couloir for Race (720 m) & Big-Air Jumps (930 m)
    this.terrainCols = 92;
    this.terrainRows = endless ? 200 : trackLen > 800 ? 320 : 270;
    this.terrainWinStart = START_BUFFER;
    const sEnd = endless ? START_BUFFER + 580 : trackLen + END_BUFFER;

    const vertCount = (this.terrainCols + 1) * (this.terrainRows + 1);
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const walls = new Float32Array(vertCount);
    const indices: number[] = [];
    const stride = this.terrainCols + 1;
    for (let r = 0; r < this.terrainRows; r++) {
      for (let c = 0; c < this.terrainCols; c++) {
        const a = r * stride + c;
        const b = a + 1;
        const d = a + stride;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setAttribute('normal', new BufferAttribute(normals, 3));
    geo.setAttribute('aWall', new BufferAttribute(walls, 1));
    geo.setIndex(indices);

    this.terrainMat = this.createPbrTerrainMaterial(params, endless, trackLen, straight);
    this.terrainMesh = new Mesh(geo, this.terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);
    this.fillTerrainWindow(params, this.terrainWinStart, sEnd, endless);

    // Massive 360-degree ridged-multifractal Alpine Mountain Massif (distant panoramic horizon in Open-World modes!)
    const isOpenVista = straight || Boolean(params.openWorld);
    this.massifMesh = createAlpineMassifMesh(
      params,
      this.sunDir,
      this.fogColor,
      0,
      endless,
      this.seasonNum(),
      this.isNight ? 1 : 0,
      isOpenVista,
      trackLen,
    );
    this.scene.add(this.massifMesh);
    this.applyAtmosphere();

    if (endless) {
      this.updateEndlessStream(params, 0);
    } else {
      this.rebuildProps(params, props);

      // Branded STARPETS SNOWGAMES Finish Arch (Race & Big-Air Jumps modes!)
      const archHalfW = straight ? 14.5 : 9.0;
      const finCx = centerX(params, trackLen, false, trackLen, straight);
      const finLeft = sampleTerrain(params, finCx - archHalfW, trackLen, undefined, false, trackLen, straight);
      const finRight = sampleTerrain(params, finCx + archHalfW, trackLen, undefined, false, trackLen, straight);
      const postMat = new MeshStandardMaterial({ color: 0x0e2a66, roughness: 0.42, metalness: 0.35 });
      const beamMats = [
        postMat,
        postMat,
        postMat,
        postMat,
        this.flagAssets.finishBannerMat,
        this.flagAssets.finishBannerMat,
      ];

      const pL = new Mesh(new BoxGeometry(1.1, 9.5, 1.1), postMat);
      pL.position.set(finCx - archHalfW, finLeft.y + 4.4, -trackLen);
      const pR = new Mesh(new BoxGeometry(1.1, 9.5, 1.1), postMat);
      pR.position.set(finCx + archHalfW, finRight.y + 4.4, -trackLen);
      const beamY = Math.max(finLeft.y, finRight.y) + 7.9;
      const beam = new Mesh(new BoxGeometry(archHalfW * 2 + 1.2, 2.5, 0.9), beamMats);
      beam.position.set(finCx, beamY, -trackLen);
      for (const m of [pL, pR, beam]) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      this.finishGroup.add(pL, pR, beam);
    }
  }

  private seasonNum(): number {
    return this.season === 'winter' ? 0 : this.season === 'spring' ? 1 : 2;
  }

  setRaceBoundaryFeedback(active: boolean, offTrack: boolean, dt: number): void {
    this.raceGuideActive = active;
    const target = active && offTrack ? 1.0 : 0.0;
    this.offTrackBlend += (target - this.offTrackBlend) * Math.min(1, dt * 14.0);
    if (this.terrainUniforms) {
      this.terrainUniforms.uRaceGuide.value = active ? 1.0 : 0.0;
      this.terrainUniforms.uOffTrack.value = this.offTrackBlend;
    }
  }

  setEnvironment(season: BiomeSeason, night: boolean): void {
    this.season = season;
    this.isNight = night;
    this.applyAtmosphere();
  }

  private applyAtmosphere(): void {
    const sVal = this.seasonNum();
    const nVal = this.isNight ? 1.0 : 0.0;
    const theme = this.lastParams?.theme;

    // 1) Update Sky Dome, Terrain, Massif & Volumetric Spray uniforms with Slope World-Tour Theme!
    this.skyMat.uniforms.uSeason.value = sVal;
    this.skyMat.uniforms.uNight.value = nVal;
    if (theme) {
      this.skyMat.uniforms.uAurora.value = theme.aurora;
      this.skyMat.uniforms.uSkyHor.value.setHex(theme.skyHor);
      this.skyMat.uniforms.uSkyMid.value.setHex(theme.skyMid);
      this.skyMat.uniforms.uSkyZen.value.setHex(theme.skyZen);
      this.skyMat.uniforms.uSunCol.value.setHex(theme.sunColor);
    }
    if (this.terrainUniforms) {
      this.terrainUniforms.uSeason.value = sVal;
      this.terrainUniforms.uNight.value = nVal;
      if (theme) {
        this.terrainUniforms.uGroundTint.value.setHex(theme.groundTint);
        this.terrainUniforms.uPowderTint.value.setHex(theme.powderTint);
        this.terrainUniforms.uRockTint.value.setHex(theme.rockTint);
        this.terrainUniforms.uEdgeGuide.value.setHex(theme.edgeGuideColor);
        this.terrainUniforms.uLavaGlow.value = theme.lavaGlow;
      }
    }
    if (this.massifMesh) {
      const mMat = this.massifMesh.material as ShaderMaterial;
      mMat.uniforms.uSeason.value = sVal;
      mMat.uniforms.uNight.value = nVal;
      if (theme) {
        mMat.uniforms.uRockTint.value.setHex(theme.rockTint);
        mMat.uniforms.uSnowTint.value.setHex(theme.groundTint);
        mMat.uniforms.uLavaGlow.value = theme.lavaGlow;
      }
    }
    this.snowFX.setAtmosphere(sVal, nVal);
    this.flagAssets.setNight(this.isNight);

    // 2) Fog, Background & HDRI IBL Environment (lighter haze in Open-World modes so distant vistas & ramps shine!)
    const fogMult = this.straightMode ? 0.38 : this.lastParams?.openWorld ? 0.46 : 1.0;
    if (this.isNight) {
      this.fogColor.setHex(theme?.lavaGlow ? 0x1a0e16 : theme?.aurora ? 0x091d2e : 0x0b1526);
      this.scene.fog = new FogExp2(this.fogColor.getHex(), 0.0034 * fogMult);
      this.scene.background = this.fogColor;
      this.skyDome.visible = true;
      this.scene.environmentIntensity = 0.26;
      this.renderer.toneMappingExposure = 1.04;
      this.bloomPass.strength = theme?.lavaGlow || theme?.aurora ? 0.44 : 0.36;
      this.bloomPass.threshold = 0.76;
    } else if (theme && !theme.useHdriSky) {
      // Custom dramatic World Tour sky (Red-Rock Sunset, Volcanic Ember, Arctic Aurora, Fuji Sakura!)
      this.fogColor.setHex(theme.fogColor);
      if (this.season === 'summer') {
        this.fogColor.lerp(new Color(0xa8d2f0), 0.28);
      }
      this.scene.fog = new FogExp2(this.fogColor.getHex(), theme.fogDensity * fogMult);
      this.scene.background = this.fogColor;
      this.skyDome.visible = true;
      this.scene.environmentIntensity = theme.aurora > 0.5 || theme.lavaGlow > 0.5 ? 0.62 : 0.88;
      this.renderer.toneMappingExposure = theme.aurora > 0.5 ? 1.06 : 0.98;
      this.bloomPass.strength = theme.lavaGlow > 0.5 || theme.aurora > 0.5 ? 0.36 : 0.25;
      this.bloomPass.threshold = theme.lavaGlow > 0.5 || theme.aurora > 0.5 ? 0.8 : 0.9;
    } else if (this.season === 'summer') {
      this.fogColor.setHex(0xa8d2f0);
      this.scene.fog = new FogExp2(0xa8d2f0, 0.0018 * fogMult);
      this.scene.background = this.fogColor;
      this.skyDome.visible = true;
      this.scene.environmentIntensity = 0.92;
      this.renderer.toneMappingExposure = 0.98;
      this.bloomPass.strength = 0.2;
      this.bloomPass.threshold = 0.95;
    } else if (this.season === 'spring') {
      this.fogColor.setHex(0xb8d4ea);
      this.scene.fog = new FogExp2(0xb8d4ea, 0.0021 * fogMult);
      this.scene.background = this.fogColor;
      this.skyDome.visible = true;
      this.scene.environmentIntensity = 0.95;
      this.renderer.toneMappingExposure = 0.97;
      this.bloomPass.strength = 0.22;
      this.bloomPass.threshold = 0.94;
    } else {
      // Classic sunlit Chamonix Winter Day with real alpine HDRI backdrop
      this.fogColor.setHex(0xc2d5e8);
      this.scene.fog = new FogExp2(0xc2d5e8, 0.0023 * fogMult);
      if (this.hdrEnvMap) {
        this.scene.background = this.hdrEnvMap;
        this.scene.backgroundBlurriness = 0.04;
        this.scene.backgroundIntensity = 0.85;
        this.skyDome.visible = false;
      } else {
        this.scene.background = this.fogColor;
        this.skyDome.visible = true;
      }
      this.scene.environmentIntensity = 1.0;
      this.renderer.toneMappingExposure = 0.95;
      this.bloomPass.strength = 0.24;
      this.bloomPass.threshold = 0.94;
    }
    if (this.massifMesh) {
      (this.massifMesh.material as ShaderMaterial).uniforms.uFogColor.value.copy(this.fogColor);
    }

    // 3) Sun / Moon Directional Light, Hemisphere Fill & Night Rider Headlamp!
    if (this.isNight) {
      this.sunDir.set(-0.36, 0.45, -0.81).normalize();
      this.sunLight.color.setHex(theme?.aurora ? 0x6ef7d2 : theme?.lavaGlow ? 0xff8c66 : 0x6e9eff);
      this.sunLight.intensity = 0.9;
      this.hemiLight.color.setHex(theme?.aurora ? 0x265c6b : 0x1f355c);
      this.hemiLight.groundColor.setHex(theme?.lavaGlow ? 0x2e120e : 0x0b1220);
      this.hemiLight.intensity = 0.58;
      this.rimLight.color.setHex(theme?.aurora ? 0x42ffb8 : theme?.lavaGlow ? 0xff5a26 : 0x3a64a8);
      this.rimLight.intensity = 0.48;
      this.headLamp.intensity = 22.0;
    } else if (theme && !theme.useHdriSky) {
      this.sunDir.set(theme.sunDir[0], theme.sunDir[1], theme.sunDir[2]).normalize();
      this.sunLight.color.setHex(theme.sunColor);
      this.sunLight.intensity = theme.aurora > 0.5 ? 1.85 : theme.lavaGlow > 0.5 ? 2.1 : 2.55;
      this.hemiLight.color.setHex(theme.hemiSky);
      this.hemiLight.groundColor.setHex(theme.hemiGround);
      this.hemiLight.intensity = 0.84;
      this.rimLight.color.setHex(theme.rimColor);
      this.rimLight.intensity = 0.62;
      this.headLamp.intensity = 0;
    } else if (this.season === 'summer') {
      this.sunDir.set(0.62, 0.64, 0.45).normalize();
      this.sunLight.color.setHex(0xfff4d6);
      this.sunLight.intensity = 2.55;
      this.hemiLight.color.setHex(0x9bd0ff);
      this.hemiLight.groundColor.setHex(0x3a592b);
      this.hemiLight.intensity = 0.88;
      this.rimLight.color.setHex(0xbfe0ff);
      this.rimLight.intensity = 0.48;
      this.headLamp.intensity = 0;
    } else if (this.season === 'spring') {
      this.sunDir.set(0.76, 0.48, 0.44).normalize();
      this.sunLight.color.setHex(0xfff2d8);
      this.sunLight.intensity = 2.45;
      this.hemiLight.color.setHex(0xc8e4fb);
      this.hemiLight.groundColor.setHex(0x415b3a);
      this.hemiLight.intensity = 0.82;
      this.rimLight.color.setHex(0xa8cef0);
      this.rimLight.intensity = 0.52;
      this.headLamp.intensity = 0;
    } else {
      this.sunDir.set(0.84, 0.36, 0.4).normalize();
      this.sunLight.color.setHex(0xfff1d6);
      this.sunLight.intensity = 2.35;
      this.hemiLight.color.setHex(0xdcebf9);
      this.hemiLight.groundColor.setHex(0x4f6787);
      this.hemiLight.intensity = 0.75;
      this.rimLight.color.setHex(0x9bc4ec);
      this.rimLight.intensity = 0.55;
      this.headLamp.intensity = 0;
    }
    this.skyMat.uniforms.uSunDir.value.copy(this.sunDir);
    if (this.terrainUniforms) this.terrainUniforms.uSunDir.value.copy(this.sunDir);
    if (this.massifMesh) (this.massifMesh.material as ShaderMaterial).uniforms.uSunDir.value.copy(this.sunDir);

    // 4) Seasonal + Slope-Tinted Kicker Ramp Material & Rock Boulder Tint
    if (this.season === 'summer') {
      this.kickerMat.color.setHex(0x6da04a);
    } else if (this.season === 'spring') {
      this.kickerMat.color.setHex(0xd2e4cc);
    } else {
      this.kickerMat.color.setHex(theme ? theme.groundTint : 0xffffff);
    }
    this.kickerMat.needsUpdate = true;

    if (theme) {
      this.rockMat.color.setHex(theme.rockTint).lerp(new Color(0xffffff), 0.18);
      this.rockMat.needsUpdate = true;
    }

    // 5) Retint Trees & Boulders cleanly per Slope Biome + Season (Sakura pink blossoms on Fuji, terracotta on Red-Rock!)
    if (this.envAssets) {
      const tMode = theme?.treeMode ?? 'alpine';
      for (const part of this.envAssets.rock1.parts) {
        const mat = part.material as MeshStandardMaterial;
        if (!mat || !mat.isMeshStandardMaterial) continue;
        if (!mat.userData.origColor) mat.userData.origColor = mat.color.clone();
        if (theme) {
          mat.color.setHex(theme.rockTint).lerp(new Color(0xffffff), 0.22);
        } else {
          mat.color.copy(mat.userData.origColor as Color);
        }
      }
      for (const treeAsset of [this.envAssets.pine1, this.envAssets.pine2]) {
        for (const part of treeAsset.parts) {
          const mat = part.material as MeshStandardMaterial;
          if (!mat || !mat.isMeshStandardMaterial) continue;
          const nm = (mat.name || '').toLowerCase();
          if (nm.includes('bark') || nm.includes('trunk') || nm.includes('wood')) continue;
          if (!mat.userData.origColor) mat.userData.origColor = mat.color.clone();
          const isSnowPart =
            nm.includes('snow') || ((mat.userData.origColor as Color).r > 0.7 && (mat.userData.origColor as Color).b > 0.7);
          if (tMode === 'sakura') {
            // Iconic Japanese Cherry Blossom pink crowns!
            mat.color.setHex(isSnowPart ? 0xffc7de : 0xe37da8);
          } else if (tMode === 'desert') {
            mat.color.setHex(isSnowPart ? 0xd98f5c : 0x5c6932);
          } else if (tMode === 'volcanic') {
            mat.color.setHex(isSnowPart ? 0x7e8794 : 0x262d36);
          } else if (this.season === 'summer') {
            mat.color.setHex(isSnowPart ? 0x28562b : 0x1d4722);
          } else if (this.season === 'spring') {
            mat.color.setHex(isSnowPart ? 0x6c9c72 : 0x224a2b);
          } else {
            mat.color.copy(mat.userData.origColor as Color);
          }
        }
      }
    }
  }

  private detachGlbRider(): void {
    if (this.activeGlbRider) {
      this.riderRig.boardPivot.remove(this.activeGlbRider.container);
      this.activeGlbRider.dispose();
      this.activeGlbRider = null;
    }
    if (this.ghostGlb) {
      this.ghostGroup.remove(this.ghostGlb.container);
      this.ghostGlb.dispose();
      this.ghostGlb = null;
    }
    this.ghostFallbackBody.visible = true;
    this.riderRig.setBodyVisible(true);
  }

  private activeGlbUrl: string | null = null;

  private attachGlbAsset(asset: LoadedGlbAsset, skin: RiderSkin): void {
    this.detachGlbRider();
    this.activeGlbUrl = asset.url;
    const riderInst = new GlbCharacterInstance(asset, skin, false, this.stance);
    // Feet sit cleanly inside the slim 2.2 cm sculpted bindings directly on top of the snowboard deck!
    riderInst.container.position.set(0, 0.024, 0);
    this.riderRig.boardPivot.add(riderInst.container);
    this.activeGlbRider = riderInst;
    this.riderRig.setBodyVisible(false);

    const ghostInst = new GlbCharacterInstance(asset, skin, true, this.stance);
    ghostInst.container.position.set(0, 0.024, 0);
    this.ghostGroup.add(ghostInst.container);
    this.ghostGlb = ghostInst;
    this.ghostFallbackBody.visible = false;
  }

  setVehicle(v: VehicleType): void {
    this.vehicle = v;
    this.riderRig.setVehicle(v);
  }

  setStance(stance: Stance): void {
    this.stance = stance;
    this.riderRig.setStance(stance);
    this.activeGlbRider?.setStance(stance);
    this.ghostGlb?.setStance(stance);
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    const hideBodyInPov = mode === 'pov';
    if (this.activeGlbRider) this.activeGlbRider.container.visible = !hideBodyInPov;
  }

  async loadCustomGlbFile(file: File): Promise<string> {
    const token = ++this.skinRequestToken;
    const asset = await loadGlbAssetFromFile(file);
    if (token !== this.skinRequestToken) return file.name;
    this.attachGlbAsset(asset, this.activeSkin);
    if (this.cameraMode === 'pov' && this.activeGlbRider) {
      this.activeGlbRider.container.visible = false;
    }
    return file.name;
  }

  setSkin(skin: RiderSkin): Promise<void> {
    this.activeSkin = skin;
    const token = ++this.skinRequestToken;
    this.riderRig.applySkin(skin);

    if (!skin.glbUrl) {
      this.activeGlbUrl = null;
      this.detachGlbRider();
      return Promise.resolve();
    }

    const url = skin.glbUrl;
    // Fast re-tint ONLY if the exact same GLB file is already mounted (e.g. switching colorways!)
    if (this.activeGlbRider && this.activeGlbUrl === url) {
      this.activeGlbRider.applySkin(skin);
      return Promise.resolve();
    }

    const cached = this.glbCache.get(url);
    if (cached) {
      this.attachGlbAsset(cached, skin);
      return Promise.resolve();
    }

    return loadGlbAsset(url)
      .then((asset) => {
        this.glbCache.set(url, asset);
        if (token === this.skinRequestToken) {
          this.attachGlbAsset(asset, skin);
          if (this.cameraMode === 'pov' && this.activeGlbRider) {
            this.activeGlbRider.container.visible = false;
          }
        }
      })
      .catch((err) => {
        console.warn('GLB skin load fallback:', err);
        if (token === this.skinRequestToken) this.detachGlbRider();
      });
  }

  resetTrails(state: SimState): void {
    const wx = state.x;
    const wy = state.y;
    const wz = -state.s;

    this.snowDeform.clear(wx, wz);
    this.snowDeform.flush();
    this.snowFX.reset();
    this.lastStampS = -999;
    this.prevAirborne = false;
    this.camLandY = 0;
    this.camLandVel = 0;
    this.camAccelLag = 0;

    this.ghostTrailPts.length = 0;
    this.ghostTrailMesh.geometry.setDrawRange(0, 0);
    this.ghostTrailMesh.visible = false;

    this.camPos.set(wx, wy + 5.2, wz + 10.2);
    this.camTarget.set(wx, wy + 0.6, wz - 18);
    this.currentRoll = 0;
    this.currentFov = 56;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.snowFX.setPixelRatio(pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  getCameraAim(outOrigin: Vector3, outDir: Vector3): void {
    this.camera.updateMatrixWorld();
    outOrigin.copy(this.camera.position);
    this.camera.getWorldDirection(outDir);
  }

  emitLetterBurst(wx: number, wy: number, wz: number): void {
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2;
      const elev = (Math.random() - 0.2) * 5.5;
      this.snowFX.emitPlume(
        wx + Math.cos(a) * 0.4,
        wy + (Math.random() - 0.5) * 0.5,
        wz + Math.sin(a) * 0.4,
        Math.cos(a) * (4.5 + Math.random() * 4.5),
        2.5 + elev,
        Math.sin(a) * (4.5 + Math.random() * 4.5),
        0.55,
        2.2,
        0.7,
        0.72,
        0,
      );
    }
  }

  updateAndRender(
    state: SimState,
    params: SeedParams,
    ghostPos: { s: number; x: number; heading: number; bank: number; speed: number; done: boolean } | null,
    dt: number,
    isTitleView: boolean,
    combatState?: CombatState,
    aimNdcX = 0,
    aimNdcY = 0,
    wordHuntState?: WordHuntState,
  ): void {
    const wx = state.x;
    const wy = state.y;
    const wz = -state.s;

    const slopePitch = Math.atan2(state.groundSlopeS, 1);
    const slopeRoll = Math.atan2(state.groundSlopeX, 1);
    const effectiveBank = isTitleView ? 0.2 * Math.sin(performance.now() * 0.00075) : state.bank;
    const tNow = isTitleView ? performance.now() * 0.001 : state.time;

    // 1) Update moving texel-snapped Directional Shadow Frustum around rider (~5 cm/px!)
    const texelWorld = (SHADOW_BOX * 2) / SHADOW_MAP_SIZE;
    const snapX = Math.round(wx / texelWorld) * texelWorld;
    const snapY = Math.round(wy / texelWorld) * texelWorld;
    const snapZ = Math.round((wz - 14) / texelWorld) * texelWorld;
    this.sunTarget.position.set(snapX, snapY, snapZ);
    this.sunLight.position.set(
      snapX + this.sunDir.x * 110,
      snapY + this.sunDir.y * 110,
      snapZ + this.sunDir.z * 110,
    );

    // Keep Sky Dome centered on camera & animate Aurora Borealis / Volcanic Lava pulse!
    this.skyDome.position.copy(this.camera.position);
    this.skyMat.uniforms.uTime.value = tNow;
    this.flagAssets.uFlagTime.value = tNow;
    if (this.terrainUniforms) {
      this.terrainUniforms.uTime.value = tNow;
    }
    if (this.isNight) {
      const lookX = wx + Math.sin(state.heading) * 34;
      const lookS = state.s + Math.cos(state.heading) * 34;
      const aheadY = sampleTerrain(params, lookX, lookS, undefined, this.endlessMode).y;
      this.headLamp.position.set(wx, wy + 2.35, wz + 0.6);
      this.headLampTarget.position.set(lookX, aheadY + 0.2, -lookS);
    }

    // Show rider on Menu/Pause orbit even when POV camera is selected
    const hideBody = !isTitleView && this.cameraMode === 'pov';
    if (this.activeGlbRider) this.activeGlbRider.container.visible = !hideBody;

    // 2) Update Rider Rig + Clothed Mixamo Skeleton Kinematics (with Air Spins, Flips & Indy Grab!)
    this.riderRig.root.position.set(wx, wy, wz);
    this.riderRig.updatePose(
      state.heading,
      effectiveBank,
      state.slipAngle,
      state.speed,
      state.latG,
      state.airborne,
      slopePitch,
      slopeRoll,
      tNow,
      isTitleView ? 0 : state.airSpin,
      isTitleView ? 0 : state.airFlip,
      isTitleView ? 0 : state.grabAmount,
      isTitleView ? 0 : state.airTime,
      isTitleView ? 0 : state.vy,
    );

    if (this.activeGlbRider) {
      this.activeGlbRider.update(
        dt,
        effectiveBank,
        isTitleView ? 14 : state.speed,
        state.latG,
        state.airborne,
        tNow,
        this.stance,
        isTitleView ? 0 : state.tuckAmount,
        isTitleView ? 0 : state.slipFactor,
        isTitleView ? 0 : state.edgeSwitchPop,
        isTitleView ? 0 : state.powderRatio,
        isTitleView ? 0 : state.grabAmount,
        this.vehicle,
      );
    }

    // 3) Stamp REAL 3D Snow Deformation Trench underneath the carving snowboard!
    this.snowDeform.recenter(wx, wz - 8);
    if (!isTitleView && !state.airborne && state.speed > 1.5 && Math.abs(state.s - this.lastStampS) > 0.22) {
      this.lastStampS = state.s;
      this.snowDeform.stampBoard(wx, wz, state.heading, state.bank, state.slipFactor, state.powderRatio, false);
    }
    if (ghostPos && !ghostPos.done) {
      this.snowDeform.stampBoard(ghostPos.x, -ghostPos.s, ghostPos.heading, ghostPos.bank, 0.2, 0, true);
    }
    this.snowDeform.flush();

    // 4) Emit Volumetric Sunlit Snow Powder Plumes!
    const justLanded = this.prevAirborne && !state.airborne;
    this.prevAirborne = state.airborne;

    if (!isTitleView && !state.airborne && state.speed > 5) {
      const side = state.bank >= 0 ? -1 : 1;
      const intensity = Math.abs(state.bank) * 0.85 + state.slipFactor * 1.45 + state.powderRatio * 1.65;
      const count = Math.min(5, Math.floor(intensity * (state.speed / 15) + 0.45));
      for (let k = 0; k < count; k++) {
        const outSpd = 1.6 + Math.random() * (2.6 + state.slipFactor * 3.4 + state.powderRatio * 2.5);
        this.snowFX.emitPlume(
          wx + side * (0.28 + Math.random() * 0.35),
          wy + 0.14 + Math.random() * 0.15,
          wz + 0.35 + Math.random() * 0.55,
          side * outSpd + (Math.random() - 0.5) * 1.2,
          0.9 + Math.random() * (1.8 + state.powderRatio * 2.1 + state.slipFactor * 1.4),
          1.2 + Math.random() * 2.4,
          0.35 + state.powderRatio * 0.28,
          1.55 + state.powderRatio * 1.45 + state.slipFactor * 0.9,
          0.55 + Math.random() * 0.55,
          Math.min(0.62, 0.24 + state.powderRatio * 0.26 + state.slipFactor * 0.22),
          0,
        );
      }
    }
    // Dramatic billowed cloud burst on landing!
    if (justLanded && !isTitleView) {
      this.camLandVel = -4.2;
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        this.snowFX.emitPlume(
          wx + Math.cos(a) * 0.45,
          wy + 0.15,
          wz + Math.sin(a) * 0.45,
          Math.cos(a) * (3.2 + Math.random() * 2.0),
          1.2 + Math.random() * 1.8,
          Math.sin(a) * (3.2 + Math.random() * 2.0),
          0.45,
          2.2,
          0.75 + Math.random() * 0.35,
          0.52,
          0,
        );
      }
    }
    // Dark granite dust burst on rock graze
    if (state.time - state.lastRockHitTime < 0.16 && !isTitleView) {
      for (let k = 0; k < 4; k++) {
        this.snowFX.emitPlume(
          wx + (Math.random() - 0.5) * 0.6,
          wy + 0.45,
          wz,
          (Math.random() - 0.5) * 6.5,
          2.4 + Math.random() * 2.8,
          (Math.random() - 0.5) * 5.0,
          0.32,
          1.4,
          0.55,
          0.62,
          1,
        );
      }
    }
    // Nitro Shift Afterburner jet snow plumes blasting behind the snowboard tail!
    if (!isTitleView && state.boostActive) {
      for (let k = 0; k < 4; k++) {
        this.snowFX.emitPlume(
          wx + (Math.random() - 0.5) * 0.45,
          wy + 0.25 + Math.random() * 0.25,
          wz + 0.8 + Math.random() * 0.6,
          (Math.random() - 0.5) * 2.4,
          0.8 + Math.random() * 1.4,
          4.5 + Math.random() * 4.5,
          0.45,
          2.1,
          0.42,
          0.55,
          0,
        );
      }
    }
    this.snowFX.update(dt, wx, wy + 2, wz - 6, isTitleView ? 0 : state.speed);

    // Sync spinning electric-cyan Nitro Boost pickups in Endless, Bot Chase & Big-Air Jumps modes!
    const activeBoosts = new Set<number>();
    const boostList = this.endlessMode ? this.mergedEndlessProps.boostPickups : this.staticBoostPickups;
    for (let i = 0; i < boostList.length; i++) {
      const bp = boostList[i];
      if (bp.collected) continue;
      activeBoosts.add(bp.id);
      let grp = this.boostVisualMap.get(bp.id);
      if (!grp) {
        grp = this.buildBoostPickupVisual();
        this.boostVisualMap.set(bp.id, grp);
      }
      grp.position.set(bp.x, bp.y + Math.sin(tNow * 3.8 + bp.id) * 0.2, -bp.s);
      const core = grp.getObjectByName('core');
      if (core) core.rotation.y = tNow * 3.4 + bp.id;
    }
    for (const [id, grp] of this.boostVisualMap) {
      if (!activeBoosts.has(id)) {
        this.boostVisualGroup.remove(grp);
        this.boostVisualMap.delete(id);
      }
    }

    // Sync glowing floating 3D Air Crystals along kicker jump trajectories (Big-Air Jumps mode!)
    const activeCrystalIds = new Set<number>();
    for (let i = 0; i < this.activeCrystals.length; i++) {
      const cr = this.activeCrystals[i];
      if (cr.collected) continue;
      activeCrystalIds.add(cr.id);
      let grp = this.crystalVisualMap.get(cr.id);
      if (!grp) {
        grp = this.buildCrystalVisual(cr.tier);
        this.crystalVisualMap.set(cr.id, grp);
      }
      grp.position.set(cr.x, cr.y + Math.sin(tNow * 3.4 + cr.id * 0.7) * 0.22, -cr.s);
      const shard = grp.getObjectByName('shard');
      const halo = grp.getObjectByName('halo');
      if (shard) shard.rotation.y = tNow * 2.8 + cr.id * 0.5;
      if (halo) {
        halo.rotation.x = tNow * 1.6 + cr.id;
        halo.rotation.y = -tNow * 2.2 + cr.id;
      }
    }
    for (const [id, grp] of this.crystalVisualMap) {
      if (!activeCrystalIds.has(id)) {
        this.crystalVisualGroup.remove(grp);
        this.crystalVisualMap.delete(id);
      }
    }

    // 5.5) Glowing Rotating 3D Word Hunt Letters ("STARPETS SNOWGAMES") in Free-Ride mode!
    this.wordHuntVisuals.update(isTitleView ? undefined : wordHuntState, tNow);

    // 6) Combat Bots, Glowing Weapon Pickups, Projectiles, Explosions & 3D FPS Viewmodel!
    if (combatState) {
      this.combatVisuals.update(
        combatState,
        state,
        dt,
        tNow,
        !isTitleView && this.cameraMode === 'pov' && combatState.activeWeapon !== null,
        this.glbCache,
      );
      // Emit snowy blast plumes & trigger cinematic explosion camera shake!
      for (let i = 0; i < combatState.blasts.length; i++) {
        const b = combatState.blasts[i];
        if (b.age < 0.06) {
          const distToCam = Math.hypot(b.x - wx, b.z - wz);
          const prox = Math.max(0, 1 - distToCam / 85);
          this.camBlastShake = Math.max(this.camBlastShake, 0.25 + prox * 0.95);
          for (let k = 0; k < 14; k++) {
            const a = (k / 14) * Math.PI * 2;
            this.snowFX.emitPlume(
              b.x + Math.cos(a) * 0.9,
              b.y + 0.4,
              b.z + Math.sin(a) * 0.9,
              Math.cos(a) * (7 + Math.random() * 7),
              4.5 + Math.random() * 6.5,
              Math.sin(a) * (7 + Math.random() * 7),
              0.75,
              3.8,
              0.9,
              0.68,
              k % 3 === 0 ? 1 : 0,
            );
          }
        }
      }
    }

    // 7) Real Skeletal Holographic Ice-Ghost Pacemaker
    if (ghostPos && !ghostPos.done) {
      const gs = sampleTerrain(params, ghostPos.x, ghostPos.s);
      const gSlopePitch = Math.atan2(gs.dhds, 1);
      const gSlopeRoll = Math.atan2(gs.dhdx, 1);
      this.ghostGroup.visible = true;
      this.ghostGroup.position.set(ghostPos.x, gs.y, -ghostPos.s);
      this.ghostGroup.rotation.set(0, -ghostPos.heading, 0);
      this.ghostBoardMesh.rotation.set(
        gSlopePitch * Math.cos(ghostPos.heading),
        0,
        gSlopeRoll * 0.55 - ghostPos.bank * 0.72,
      );

      if (this.ghostGlb) {
        const gTuck = Math.abs(ghostPos.bank) < 0.25 ? Math.max(0, Math.min(1, (ghostPos.speed - 14) / 18)) : 0;
        this.ghostGlb.update(dt, ghostPos.bank, ghostPos.speed, ghostPos.bank * 1.4, false, tNow, this.stance, gTuck, 0, 0, 0);
      }

      const lastG = this.ghostTrailPts[this.ghostTrailPts.length - 1];
      if (!lastG || Math.abs(-ghostPos.s - lastG.z) > 1.2) {
        this.ghostTrailPts.push(new Vector3(ghostPos.x, gs.y + 0.14, -ghostPos.s));
        if (this.ghostTrailPts.length > 70) this.ghostTrailPts.shift();
        for (let i = 0; i < this.ghostTrailPts.length; i++) {
          const gp = this.ghostTrailPts[i];
          const hw = 0.22 * (i / Math.max(1, this.ghostTrailPts.length));
          const b = i * 6;
          this.ghostTrailPos[b + 0] = gp.x - hw;
          this.ghostTrailPos[b + 1] = gp.y;
          this.ghostTrailPos[b + 2] = gp.z;
          this.ghostTrailPos[b + 3] = gp.x + hw;
          this.ghostTrailPos[b + 4] = gp.y;
          this.ghostTrailPos[b + 5] = gp.z;
        }
        this.ghostTrailMesh.geometry.attributes.position.needsUpdate = true;
        this.ghostTrailMesh.geometry.setDrawRange(0, Math.max(0, (this.ghostTrailPts.length - 1) * 6));
        this.ghostTrailMesh.visible = true;
      }
    } else {
      this.ghostGroup.visible = false;
      this.ghostTrailMesh.visible = false;
    }

    // 7) Visceral Elastic Spring-Arm Camera (strong acceleration pull-back & 52->84 deg FOV surge!)
    this.camBlastShake *= Math.exp(-7.5 * dt);
    this.camLandVel += (-62 * this.camLandY - 12 * this.camLandVel) * dt;
    this.camLandY = Math.max(-0.55, Math.min(0.25, this.camLandY + this.camLandVel * dt));

    // Elastic rubber-band lag: accelerating & Shift Nitro pull rider dynamically ahead!
    const targetAccelLag = isTitleView
      ? 0
      : Math.max(-0.9, Math.min(3.2, state.accel * 0.28 + state.edgeSwitchPop * 0.65 + state.boostVisual * 1.45));
    this.camAccelLag += (targetAccelLag - this.camAccelLag) * Math.min(1, dt * 6.5);

    const speedNorm = Math.max(0, Math.min(1.25, (state.speed - 12) / 26));
    this.cinematicPass.uniforms.uSpeedNorm.value = isTitleView
      ? 0
      : Math.min(1.55, speedNorm * 1.15 + Math.max(0, state.accel) * 0.045 + state.boostVisual * 0.45);

    const isEndless = this.endlessMode;
    if (isTitleView) {
      const ang = performance.now() * 0.00034;
      const titleX = wx + Math.sin(ang) * 3.8;
      const titleZ = wz + 4.35 + Math.cos(ang) * 0.85;
      const titleGround = sampleTerrain(params, titleX, Math.max(0, -titleZ), undefined, isEndless).y;
      const titleY = Math.max(wy + 1.85, titleGround + 1.35);
      this.camera.position.set(titleX, titleY, titleZ);
      // Frame Michelle cleanly in the wide-open center 3D stage above the bottom START button!
      this.camera.lookAt(wx, wy + 0.88, wz - 0.45);
      this.camera.rotation.z = 0;
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
    } else if (this.cameraMode === 'pov') {
      if (this.activeGlbRider) {
        this.activeGlbRider.getHelmetPovWorld(this.povScratch);
      } else {
        this.povScratch.set(wx, wy + 1.68, wz - 0.15);
      }
      const shake = (0.014 * speedNorm * speedNorm + state.powderRatio * 0.055 + state.slipFactor * 0.03) + this.camBlastShake * 0.14;
      const jx = (Math.random() - 0.5) * shake;
      const jy = (Math.random() - 0.5) * shake + this.camLandY * 0.45;
      this.camera.position.set(this.povScratch.x + jx, this.povScratch.y + jy, this.povScratch.z - 0.12);

      const lookS = state.s + 24;
      const hasWeapon = Boolean(combatState?.active && combatState.activeWeapon);
      const aimOffX = aimNdcX * (hasWeapon ? 11.5 : 7.5);
      const aimOffY = -aimNdcY * (hasWeapon ? 4.8 : 3.0);
      const lookX = wx + Math.sin(state.heading) * 14 + state.bank * (hasWeapon ? 2.0 : 3.6) + aimOffX;
      const ahead = sampleTerrain(params, lookX, lookS, undefined, isEndless);
      this.camera.lookAt(lookX, ahead.y + (hasWeapon ? 1.05 : 0.6) + aimOffY, -lookS);
      const targetPovRoll = -state.bank * (hasWeapon ? 0.09 : 0.19);
      this.currentRoll += (targetPovRoll - this.currentRoll) * Math.min(1, dt * 6.0);
      this.camera.rotation.z += this.currentRoll;
      const targetFov = (hasWeapon ? 70 : 74) + speedNorm * (hasWeapon ? 12 : 18) + Math.max(0, state.accel) * 0.7 + state.boostVisual * 9;
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 6);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    } else {
      const isDrone = this.cameraMode === 'drone';
      const airZoom = this.straightMode ? Math.min(7.5, Math.max(0, state.airHeight - 4) * 0.16) : 0;
      // Drone: closer & higher overhead tracking shot; Chase: low-slung visceral speed cam (expands cinematically in mega-air!)
      const followBack = isDrone
        ? 3.7 + speedNorm * 0.75 + this.camAccelLag * 0.45 + airZoom * 0.65
        : 6.1 + speedNorm * 1.45 + this.camAccelLag + airZoom;
      const followUp = isDrone
        ? 4.7 + state.airHeight * 0.35 - state.tuckAmount * 0.14
        : 2.65 + state.airHeight * (this.straightMode ? 0.78 : 0.24) - state.tuckAmount * 0.28;
      const lateralSwing = isDrone
        ? Math.sin(tNow * 0.48) * 1.5 - state.bank * 1.1
        : -state.bank * 1.25;

      const cxAhead = centerX(params, state.s + (isDrone ? 8 : 14), isEndless, this.activeTrackLen, this.straightMode);
      const desiredX = isDrone
        ? wx * 0.92 + cxAhead * 0.08 + lateralSwing
        : wx * 0.86 + cxAhead * 0.14 + lateralSwing;
      const desiredZ = wz + followBack;

      // Sample REAL snow height at the camera's own (x, s) so steep couloir walls NEVER bury the camera!
      const desiredCamS = Math.max(0, -desiredZ);
      const desiredCamGround = sampleTerrain(params, desiredX, desiredCamS, undefined, isEndless, this.activeTrackLen, this.straightMode).y;
      const desiredY = Math.max(
        state.groundY + followUp + state.airHeight * (this.straightMode ? 0.22 : 0.35) + this.camLandY,
        desiredCamGround + (isDrone ? 2.8 : 1.75),
      );

      const camSmooth = Math.min(1, dt * (isDrone ? 7.5 : 6.4));
      this.camPos.x += (desiredX - this.camPos.x) * camSmooth;
      this.camPos.y += (desiredY - this.camPos.y) * Math.min(1, dt * (isDrone ? 9.5 : 7.5));
      this.camPos.z += (desiredZ - this.camPos.z) * Math.min(1, dt * 11.0);

      // Hard terrain-clearance clamp at the actual smoothed camera position AND midpoint to rider
      const actualCamS = Math.max(0, -this.camPos.z);
      const actualCamGround = sampleTerrain(params, this.camPos.x, actualCamS, undefined, isEndless, this.activeTrackLen, this.straightMode).y;
      const midS = Math.max(0, (actualCamS + state.s) * 0.5);
      const midGround = sampleTerrain(params, (this.camPos.x + wx) * 0.5, midS, undefined, isEndless, this.activeTrackLen, this.straightMode).y;
      const minSafeY = Math.max(
        actualCamGround + (isDrone ? 2.35 : 1.4),
        midGround + (isDrone ? 1.4 : 0.8),
      );
      if (this.camPos.y < minSafeY) {
        this.camPos.y = minSafeY;
      }

      // Subtle high-speed snow vibration + heavy powder/skid rumble + explosion shockwave shake!
      const shake =
        (isDrone ? 0.45 : 1.0) * (0.022 * speedNorm * speedNorm + state.powderRatio * 0.095 + state.slipFactor * 0.055) +
        this.camBlastShake * 0.24;
      const jx = (Math.random() - 0.5) * shake;
      const jy = (Math.random() - 0.5) * shake;

      const targetX = isDrone
        ? wx + Math.sin(state.heading) * 2.6 + state.bank * 0.72
        : wx + Math.sin(state.heading) * 6.0 + (cxAhead - wx) * 0.26 + state.bank * 1.35;
      const targetS = state.s + (isDrone ? 7.5 : 20);
      const aheadSample = sampleTerrain(params, targetX, targetS, undefined, isEndless, this.activeTrackLen, this.straightMode);
      const desiredTargetY = isDrone
        ? wy * 0.55 + (aheadSample.y + 0.5) * 0.45 + 0.65
        : this.straightMode && state.airHeight > 3
          ? wy * 0.72 + (aheadSample.y + 1.0) * 0.28
          : aheadSample.y + 1.0;

      this.camTarget.x += (targetX - this.camTarget.x) * Math.min(1, dt * 8.2);
      this.camTarget.y += (desiredTargetY - this.camTarget.y) * Math.min(1, dt * 9.0);
      this.camTarget.z += (-targetS - this.camTarget.z) * Math.min(1, dt * 13.0);

      // Speed + acceleration + Shift Nitro FOV surge!
      const targetFov = isDrone
        ? Math.min(82, 58 + speedNorm * 14 + Math.max(0, state.accel) * 0.65 + state.boostVisual * 8)
        : Math.min(94, 52 + speedNorm * 27 + Math.max(0, state.accel) * 1.15 + state.boostVisual * 10);
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 5.5);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();

      this.camera.position.set(this.camPos.x + jx, this.camPos.y + jy, this.camPos.z);
      this.camera.lookAt(this.camTarget);
      const targetRoll = -state.bank * (isDrone ? 0.09 : 0.16);
      this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, dt * 5.8);
      this.camera.rotation.z += this.currentRoll;
    }

    this.composer.render();
  }
}
