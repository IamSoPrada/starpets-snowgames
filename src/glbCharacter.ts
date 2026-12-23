/**
 * Universal clothed-human GLB snowboarder rig (`vanguard.glb`, `michelle.glb`, or any user-dropped Mixamo GLB).
 *
 * Key engineering:
 * - Auto-normalizes height to 1.78 m, grounds feet to y = 0, AND auto-detects facing direction
 *   (LeftUpLeg vs RightUpLeg X check -> flips 180° Y if model faces -Z like Vanguard!).
 * - Runs embedded AnimationMixer (`Idle` breathing!) cleanly, then applies hierarchical
 *   character-world-space snowboarding kinematics (refreshing matrixWorld at each hierarchy tier!)
 *   so knees, hips, heel/toe edge shift, downhill speed tuck, carve reach, midair grab & landing
 *   compression work identically across ANY Mixamo/glTF bone roll convention!
 * - Clones the exact clothed human for the glowing HDR Fresnel Holographic Ice-Ghost.
 */

import {
  AdditiveBlending,
  AnimationClip,
  Bone,
  Box3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  ShaderMaterial,
  SkinnedMesh,
  Texture,
  TorusGeometry,
  Vector3,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { VehicleType } from './rider.ts';
import type { RiderSkin } from './skins.ts';

export type Stance = 'regular' | 'goofy';

const HOLO_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HOLO_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uRimColor;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - abs(dot(N, V)), 2.15);
  float scan = 0.80 + 0.20 * sin(vWorldPos.y * 18.0 - uTime * 7.5);
  float pulse = 0.92 + 0.08 * sin(uTime * 3.2 + vWorldPos.y * 3.5);
  vec3 col = mix(uCoreColor * 0.55, uRimColor * 1.75, fresnel) * scan * pulse;
  float alpha = clamp((0.18 + fresnel * 0.78) * scan, 0.14, 0.92);
  gl_FragColor = vec4(col, alpha);
}
`;

export interface LoadedGlbAsset {
  scene: Object3D;
  animations: AnimationClip[];
  url: string;
}

export interface FabricPbrMaps {
  normalMap: Texture;
  roughnessMap: Texture;
}

interface RigBones {
  hips?: Bone;
  spine?: Bone;
  spine1?: Bone;
  spine2?: Bone;
  neck?: Bone;
  head?: Bone;
  upperArmL?: Bone;
  lowerArmL?: Bone;
  handL?: Bone;
  upperArmR?: Bone;
  lowerArmR?: Bone;
  handR?: Bone;
  upperLegL?: Bone;
  lowerLegL?: Bone;
  footL?: Bone;
  upperLegR?: Bone;
  lowerLegR?: Bone;
  footR?: Bone;
}

const BONE_ALIASES: Record<keyof RigBones, string[]> = {
  hips: ['mixamorigHips', 'mixamorig:Hips', 'Hips', 'pelvis'],
  spine: ['mixamorigSpine', 'mixamorig:Spine', 'Abdomen', 'Spine'],
  spine1: ['mixamorigSpine1', 'mixamorig:Spine1', 'Torso', 'Spine1'],
  spine2: ['mixamorigSpine2', 'mixamorig:Spine2', 'Chest', 'Spine2'],
  neck: ['mixamorigNeck', 'mixamorig:Neck', 'Neck'],
  head: ['mixamorigHead', 'mixamorig:Head', 'Head'],
  upperArmL: ['mixamorigLeftArm', 'mixamorig:LeftArm', 'UpperArm.L', 'LeftArm'],
  lowerArmL: ['mixamorigLeftForeArm', 'mixamorig:LeftForeArm', 'LowerArm.L', 'LeftForeArm'],
  handL: ['mixamorigLeftHand', 'mixamorig:LeftHand', 'Hand.L', 'LeftHand'],
  upperArmR: ['mixamorigRightArm', 'mixamorig:RightArm', 'UpperArm.R', 'RightArm'],
  lowerArmR: ['mixamorigRightForeArm', 'mixamorig:RightForeArm', 'LowerArm.R', 'RightForeArm'],
  handR: ['mixamorigRightHand', 'mixamorig:RightHand', 'Hand.R', 'RightHand'],
  upperLegL: ['mixamorigLeftUpLeg', 'mixamorig:LeftUpLeg', 'UpperLeg.L', 'LeftUpLeg'],
  lowerLegL: ['mixamorigLeftLeg', 'mixamorig:LeftLeg', 'LowerLeg.L', 'LeftLeg'],
  footL: ['mixamorigLeftFoot', 'mixamorig:LeftFoot', 'Foot.L', 'LeftFoot'],
  upperLegR: ['mixamorigRightUpLeg', 'mixamorig:RightUpLeg', 'UpperLeg.R', 'RightUpLeg'],
  lowerLegR: ['mixamorigRightLeg', 'mixamorig:RightLeg', 'LowerLeg.R', 'RightLeg'],
  footR: ['mixamorigRightFoot', 'mixamorig:RightFoot', 'Foot.R', 'RightFoot'],
};

const _qWorld = new Quaternion();
const _qParent = new Quaternion();
const _qParentInv = new Quaternion();
const _qLocal = new Quaternion();
const _qRootInv = new Quaternion();
const _vAxis = new Vector3();
const _vTmp1 = new Vector3();
const _vTmp2 = new Vector3();
const _vScale = new Vector3();

function findBones(root: Object3D): RigBones {
  const byName = new Map<string, Bone>();
  root.traverse((obj) => {
    if ((obj as Bone).isBone || obj.type === 'Bone') {
      byName.set(obj.name, obj as Bone);
    }
  });
  const out: RigBones = {};
  (Object.keys(BONE_ALIASES) as Array<keyof RigBones>).forEach((k) => {
    for (const nm of BONE_ALIASES[k]) {
      const b = byName.get(nm);
      if (b) {
        out[k] = b;
        break;
      }
    }
  });
  return out;
}

/**
 * Rotates a bone around an axis expressed in `charRoot` canonical space:
 * +X = character's LEFT (nose in Regular), +Y = UP, +Z = CHEST/FACE FORWARD (toe-side in Regular).
 * Works cleanly across ANY glTF/Blender/Mixamo bone roll convention!
 */
function rotateBoneInCharSpace(
  bone: Bone | undefined,
  charRoot: Object3D,
  ax: number,
  ay: number,
  az: number,
  angleRad: number,
): void {
  if (!bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  charRoot.getWorldQuaternion(_qRootInv).invert();
  bone.parent.getWorldQuaternion(_qParent).premultiply(_qRootInv);
  _qParentInv.copy(_qParent).invert();

  _vAxis.set(ax, ay, az).normalize();
  _qWorld.setFromAxisAngle(_vAxis, angleRad);
  _qLocal.copy(_qParentInv).multiply(_qWorld).multiply(_qParent);
  bone.quaternion.premultiply(_qLocal);
}

/**
 * Translates Hips in canonical character space (+X left, +Y up, +Z forward) in METERS,
 * automatically converting through Hips' parent world rotation and scale (e.g. 0.01 cm rigs!).
 */
function shiftBoneMetersInCharSpace(
  bone: Bone | undefined,
  charRoot: Object3D,
  restLocalPos: Vector3,
  dxM: number,
  dyM: number,
  dzM: number,
): void {
  if (!bone || !bone.parent) return;
  charRoot.getWorldQuaternion(_qRootInv).invert();
  bone.parent.getWorldQuaternion(_qParent).premultiply(_qRootInv);
  _qParentInv.copy(_qParent).invert();
  bone.parent.getWorldScale(_vScale);
  const rootScale = new Vector3();
  charRoot.getWorldScale(rootScale);

  const sx = Math.max(1e-5, _vScale.x / Math.max(1e-5, rootScale.x));
  const sy = Math.max(1e-5, _vScale.y / Math.max(1e-5, rootScale.y));
  const sz = Math.max(1e-5, _vScale.z / Math.max(1e-5, rootScale.z));

  _vTmp1.set(dxM, dyM, dzM).applyQuaternion(_qParentInv);
  bone.position.set(
    restLocalPos.x + _vTmp1.x / sx,
    restLocalPos.y + _vTmp1.y / sy,
    restLocalPos.z + _vTmp1.z / sz,
  );
}

export class GlbCharacterInstance {
  readonly container = new Group(); // canonical space before stance turn
  readonly stancePivot = new Group();
  readonly alignPivot = new Group(); // auto-faces character strictly +Z with Left leg at +X!
  readonly modelRoot: Object3D;

  private bones: RigBones;
  private holoMaterials: ShaderMaterial[] = [];
  private bodyMaterials: MeshStandardMaterial[] = [];
  private visorMaterials: MeshPhysicalMaterial[] = [];
  private isGhost: boolean;

  private restHipPos = new Vector3();
  private restModelX = 0;
  private restModelY = 0;
  private restModelZ = 0;
  private restFootX = 0;
  private restFootY = 0.11;
  private restFootZ = 0;
  private restBoneQuats = new Map<Bone, Quaternion>();

  private skiPoleL: Group;
  private skiPoleR: Group;
  private activeVehicle: VehicleType = 'snowboard';

  // Dynamic spring-mass landing & smoothed state
  private prevAirborne = false;
  private landSquat = 0;
  private landVel = 0;
  private smoothedBank = 0;
  private smoothedTuck = 0;
  private smoothedSlip = 0;

  constructor(
    asset: LoadedGlbAsset,
    skin: RiderSkin,
    isGhost: boolean,
    stance: Stance = 'regular',
  ) {
    this.isGhost = isGhost;
    this.modelRoot = cloneSkinned(asset.scene);
    this.alignPivot.add(this.modelRoot);
    this.stancePivot.add(this.alignPivot);
    this.container.add(this.stancePivot);
    this.container.updateMatrixWorld(true);

    // 1) Auto-normalize height to 1.78 m and ground feet to y = 0
    const box = new Box3().setFromObject(this.modelRoot);
    const size = new Vector3();
    box.getSize(size);
    const normScale = size.y > 0.001 ? 1.78 / size.y : 1.0;
    this.modelRoot.scale.multiplyScalar(normScale);
    this.container.updateMatrixWorld(true);

    const box2 = new Box3().setFromObject(this.modelRoot);
    const center2 = new Vector3();
    box2.getCenter(center2);
    this.modelRoot.position.x -= center2.x;
    this.modelRoot.position.z -= center2.z;
    this.modelRoot.position.y -= box2.min.y;
    this.container.updateMatrixWorld(true);

    // 2) Auto-detect facing direction: ensure LeftUpLeg is strictly at +X (character faces +Z)!
    this.bones = findBones(this.modelRoot);
    if (this.bones.upperLegL && this.bones.upperLegR) {
      this.bones.upperLegL.getWorldPosition(_vTmp1);
      this.bones.upperLegR.getWorldPosition(_vTmp2);
      if (_vTmp1.x < _vTmp2.x) {
        // Model faces -Z (e.g. Vanguard / Soldier.glb) -> flip 180 deg so +Z is face forward!
        this.alignPivot.rotation.y = Math.PI;
        this.container.updateMatrixWorld(true);
      }
    }

    // 3) Snapshot clean bind T-pose & exact foot anchor inside container space for 100% binding foot-lock!
    this.restModelX = this.modelRoot.position.x;
    this.restModelY = this.modelRoot.position.y;
    this.restModelZ = this.modelRoot.position.z;
    if (this.bones.footL && this.bones.footR) {
      this.bones.footL.getWorldPosition(_vTmp1);
      this.bones.footR.getWorldPosition(_vTmp2);
      this.container.worldToLocal(_vTmp1);
      this.container.worldToLocal(_vTmp2);
      this.restFootX = (_vTmp1.x + _vTmp2.x) * 0.5;
      this.restFootY = (_vTmp1.y + _vTmp2.y) * 0.5;
      this.restFootZ = (_vTmp1.z + _vTmp2.z) * 0.5;
    }
    if (this.bones.hips) {
      this.restHipPos.copy(this.bones.hips.position);
    }
    this.modelRoot.traverse((o) => {
      if ((o as Bone).isBone || o.type === 'Bone') {
        this.restBoneQuats.set(o as Bone, o.quaternion.clone());
      }
    });

    // 4) Configure authentic PBR materials (preserving real textures!) OR Holographic Ice-Ghost shader
    this.modelRoot.traverse((obj) => {
      if ((obj as Mesh).isMesh || (obj as SkinnedMesh).isSkinnedMesh) {
        const mesh = obj as Mesh;
        mesh.frustumCulled = false;
        if (this.isGhost) {
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          const holo = new ShaderMaterial({
            vertexShader: HOLO_VERT,
            fragmentShader: HOLO_FRAG,
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            blending: AdditiveBlending,
            uniforms: {
              uTime: { value: 0 },
              uCoreColor: { value: new Color(0x0ea5d9) },
              uRimColor: { value: new Color(0xd0f9ff) },
            },
          });
          mesh.material = holo;
          this.holoMaterials.push(holo);
        } else {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const upgrade = (rawMat: unknown) => {
            const m = rawMat as MeshStandardMaterial;
            if (!m) return rawMat;
            const nm = (m.name || mesh.name || '').toLowerCase();
            if (nm.includes('visor') || nm.includes('glass')) {
              const visor = new MeshPhysicalMaterial({
                color: new Color(skin.visorTint),
                roughness: 0.05,
                metalness: 0.95,
                clearcoat: 1.0,
                clearcoatRoughness: 0.04,
                envMapIntensity: 2.3,
              });
              this.visorMaterials.push(visor);
              return visor;
            }
            if (m.isMeshStandardMaterial) {
              const cloned = m.clone();
              cloned.color.set(skin.bodyTint);
              cloned.envMapIntensity = 1.05;
              this.bodyMaterials.push(cloned);
              return cloned;
            }
            return rawMat;
          };
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(upgrade) as MeshStandardMaterial[];
          } else {
            mesh.material = upgrade(mesh.material) as MeshStandardMaterial;
          }
        }
      }
    });

    this.skiPoleL = this.createSkiPole();
    this.skiPoleR = this.createSkiPole();
    this.skiPoleL.visible = false;
    this.skiPoleR.visible = false;
    this.container.add(this.skiPoleL, this.skiPoleR);

    this.setStance(stance);
  }

  private createSkiPole(): Group {
    const grp = new Group();
    const shaftMat = new MeshStandardMaterial({ color: 0x1b2434, roughness: 0.35, metalness: 0.72 });
    const gripMat = new MeshStandardMaterial({ color: 0xff5a22, roughness: 0.65, metalness: 0.08 });
    const shaft = new Mesh(new CylinderGeometry(0.011, 0.008, 1.18, 7), shaftMat);
    shaft.position.y = -0.52;
    const grip = new Mesh(new CylinderGeometry(0.019, 0.017, 0.16, 8), gripMat);
    grip.position.y = -0.02;
    const basket = new Mesh(new TorusGeometry(0.048, 0.008, 6, 12), gripMat);
    basket.rotation.x = Math.PI * 0.5;
    basket.position.y = -1.02;
    grp.add(shaft, grip, basket);
    return grp;
  }

  applyFabricMaps(_maps: FabricPbrMaps): void {
    // Clothed human GLBs already carry their own high-resolution embedded PBR normal & diffuse maps!
  }

  applySkin(skin: RiderSkin): void {
    if (this.isGhost) return;
    for (const m of this.bodyMaterials) {
      m.color.set(skin.bodyTint);
    }
    for (const v of this.visorMaterials) {
      v.color.set(skin.visorTint);
    }
  }

  setStance(stance: Stance): void {
    if (this.activeVehicle === 'snowboard') {
      this.stancePivot.rotation.y = stance === 'regular' ? Math.PI * 0.5 : -Math.PI * 0.5;
    } else {
      // Skis & Bobsled face straight downhill (-Z)
      this.stancePivot.rotation.y = Math.PI;
    }
  }

  /**
   * Hierarchical character-space kinematics supporting Snowboard, Twin-Tip Skis (+ Ski Poles!),
   * and Seated Olympic Bobsled Pilot posture!
   */
  update(
    dt: number,
    bank: number,
    speed: number,
    latG: number,
    airborne: boolean,
    time: number,
    stance: Stance,
    tuckAmount = 0,
    slipFactor = 0,
    edgeSwitchPop = 0,
    powderRatio = 0,
    grabAmount = 0,
    vehicle: VehicleType = 'snowboard',
  ): void {
    this.activeVehicle = vehicle;
    this.skiPoleL.visible = !this.isGhost && vehicle === 'skis';
    this.skiPoleR.visible = !this.isGhost && vehicle === 'skis';
    // Spring-mass landing impact compression
    if (this.prevAirborne && !airborne) {
      this.landVel = Math.min(5.8, 3.4 + speed * 0.08);
    }
    this.prevAirborne = airborne;
    const kSpring = 44;
    const cDamp = 9.5;
    this.landVel += (-kSpring * this.landSquat - cDamp * this.landVel) * dt;
    this.landSquat = Math.max(-0.1, Math.min(0.55, this.landSquat + this.landVel * dt));

    this.smoothedBank += (bank - this.smoothedBank) * Math.min(1, dt * 8.5);
    this.smoothedTuck += (tuckAmount - this.smoothedTuck) * Math.min(1, dt * 6.5);
    this.smoothedSlip += (slipFactor - this.smoothedSlip) * Math.min(1, dt * 8.0);

    const mirror = stance === 'regular' ? 1 : -1;
    const bankS = this.smoothedBank;
    const absBank = Math.abs(bankS);
    const tuck = this.smoothedTuck;
    const slip = this.smoothedSlip;
    const gLoad = Math.min(1, Math.abs(latG) * 0.45);
    const spdNorm = Math.min(1, Math.max(0, speed - 12) / 26);
    const toeSign = bankS * mirror; // +1 = toe-side carve, -1 = heel-side carve

    // 1) Reset to clean bind pose & rest model offset before applying 5-tier snowboarding kinematics
    this.modelRoot.position.x = this.restModelX;
    this.modelRoot.position.y = this.restModelY;
    this.modelRoot.position.z = this.restModelZ;
    this.restBoneQuats.forEach((q, b) => b.quaternion.copy(q));
    if (this.bones.hips) this.bones.hips.position.copy(this.restHipPos);
    const breath = Math.sin(time * 2.2) * 0.025;

    // Temporarily align stancePivot = 0 so container axes match canonical (+X left, +Y up, +Z forward)
    this.stancePivot.rotation.y = 0;
    this.container.updateMatrixWorld(true);

    if (vehicle === 'bobsled') {
      // --- AUTHENTIC SEATED OLYMPIC MONOBOB BOBSLED PILOT POSE ---
      // Seated snugly inside cockpit tub (hips at y~0.38m, z~+0.22m), legs braced & elevated cleanly
      // inside nose fairing (zero floor/nose poke-through!), hands gripping internal steering D-rings!
      const aeroDuck = Math.min(1, spdNorm * 0.65 + tuck * 0.45);
      shiftBoneMetersInCharSpace(this.bones.hips, this.container, this.restHipPos, bankS * 0.015, -0.60, -0.20);
      rotateBoneInCharSpace(this.bones.hips, this.container, 1, 0, 0, -0.14);
      rotateBoneInCharSpace(this.bones.hips, this.container, 0, 0, 1, bankS * 0.025);
      this.container.updateMatrixWorld(true);

      // Legs tucked comfortably inside the aerodynamic monobob nose cowling (feet at y ~ 0.27 m: safely between floor 0.12 m & nose dome 0.48 m!)
      rotateBoneInCharSpace(this.bones.upperLegL, this.container, 1, 0, 0, -1.50);
      rotateBoneInCharSpace(this.bones.upperLegR, this.container, 1, 0, 0, -1.50);
      rotateBoneInCharSpace(this.bones.upperLegL, this.container, 0, 0, 1, -0.04);
      rotateBoneInCharSpace(this.bones.upperLegR, this.container, 0, 0, 1, 0.04);

      const torsoBend = 0.16 + aeroDuck * 0.22;
      rotateBoneInCharSpace(this.bones.spine, this.container, 1, 0, 0, torsoBend * 0.72);
      rotateBoneInCharSpace(this.bones.spine, this.container, 0, 0, 1, bankS * 0.14);
      this.container.updateMatrixWorld(true);

      rotateBoneInCharSpace(this.bones.lowerLegL, this.container, 1, 0, 0, 0.18);
      rotateBoneInCharSpace(this.bones.lowerLegR, this.container, 1, 0, 0, 0.18);
      rotateBoneInCharSpace(this.bones.spine1, this.container, 1, 0, 0, torsoBend * 0.68);
      rotateBoneInCharSpace(this.bones.spine2, this.container, 1, 0, 0, torsoBend * 0.56 + breath);
      rotateBoneInCharSpace(this.bones.spine2, this.container, 0, 0, 1, bankS * 0.1);
      this.container.updateMatrixWorld(true);

      rotateBoneInCharSpace(this.bones.footL, this.container, 1, 0, 0, 0.55);
      rotateBoneInCharSpace(this.bones.footR, this.container, 1, 0, 0, 0.55);

      // Head looks cleanly forward over the tinted cockpit windscreen, leaning smoothly into banked turns
      rotateBoneInCharSpace(this.bones.head, this.container, 1, 0, 0, -(torsoBend * 1.15));
      rotateBoneInCharSpace(this.bones.head, this.container, 0, 1, 0, -bankS * 0.24);

      // Arms tucked snugly INSIDE the hollow carbon-fiber cockpit walls, gripping internal steering D-rings!
      rotateBoneInCharSpace(this.bones.upperArmL, this.container, 0, 0, 1, -1.36);
      rotateBoneInCharSpace(this.bones.upperArmL, this.container, 1, 0, 0, -0.84 - bankS * 0.08);

      rotateBoneInCharSpace(this.bones.upperArmR, this.container, 0, 0, 1, 1.36);
      rotateBoneInCharSpace(this.bones.upperArmR, this.container, 1, 0, 0, -0.84 + bankS * 0.08);
      this.container.updateMatrixWorld(true);

      // Forearms angled cleanly inward onto the steering D-rings (±0.168 m, y ~ 0.485 m, z ~ -0.215 m)
      rotateBoneInCharSpace(this.bones.lowerArmL, this.container, 1, 0, 0, -0.78);
      rotateBoneInCharSpace(this.bones.lowerArmL, this.container, 0, 1, 0, -0.24);
      rotateBoneInCharSpace(this.bones.lowerArmR, this.container, 1, 0, 0, -0.78);
      rotateBoneInCharSpace(this.bones.lowerArmR, this.container, 0, 1, 0, 0.24);

      // Seat Michelle solidly inside the carved monobob cockpit tub (hips y ~ 0.36 m, head peeking over visor!)
      this.modelRoot.position.y = this.restModelY - 0.14;
      this.setStance(stance);
      this.container.updateMatrixWorld(true);
      for (let i = 0; i < this.holoMaterials.length; i++) {
        this.holoMaterials[i].uniforms.uTime.value = time;
      }
      return;
    }

    if (vehicle === 'skis') {
      // --- AUTHENTIC WORLD-CUP ALPINE SKIING POSE + BACKWARD-TRAILING SKI POLES ---
      const microPump = !airborne ? Math.sin(time * (5.5 + spdNorm * 6.5)) * (0.02 + powderRatio * 0.035) : 0;
      const kneeAngle = airborne
        ? 0.78 + grabAmount * 0.52
        : Math.max(0.32, Math.min(1.05, 0.44 + gLoad * 0.28 + tuck * 0.38 + this.landSquat * 0.55 - edgeSwitchPop * 0.16 + microPump));

      // Slight athletic hip angulation into the turn (classic alpine C-shape carving!)
      const dropM = airborne
        ? 0.12 + grabAmount * 0.2
        : Math.max(0, 0.42 * (1 - Math.cos(kneeAngle)) * 1.55 - edgeSwitchPop * 0.06);
      shiftBoneMetersInCharSpace(this.bones.hips, this.container, this.restHipPos, bankS * 0.12, -dropM, tuck * 0.06);
      rotateBoneInCharSpace(this.bones.hips, this.container, 1, 0, 0, 0.14 + tuck * 0.24 + grabAmount * 0.2);
      rotateBoneInCharSpace(this.bones.hips, this.container, 0, 0, 1, bankS * 0.12);
      this.container.updateMatrixWorld(true);

      // Clean parallel ski legs directly above ±0.135 m twin skis (zero bow-legged spread!)
      const legTilt = bankS * 0.16;
      rotateBoneInCharSpace(this.bones.upperLegL, this.container, 0, 0, 1, 0.02 + legTilt);
      rotateBoneInCharSpace(this.bones.upperLegL, this.container, 1, 0, 0, -kneeAngle);
      rotateBoneInCharSpace(this.bones.upperLegR, this.container, 0, 0, 1, -0.02 + legTilt);
      rotateBoneInCharSpace(this.bones.upperLegR, this.container, 1, 0, 0, -kneeAngle);

      // Torso leans forward into the fall line & counter-balances gently upright over outside ski
      const chestFold = airborne ? 0.20 + grabAmount * 0.34 : 0.16 + tuck * 0.42 + this.landSquat * 0.22;
      rotateBoneInCharSpace(this.bones.spine, this.container, 1, 0, 0, chestFold * 0.82);
      rotateBoneInCharSpace(this.bones.spine, this.container, 0, 0, 1, -bankS * 0.12);
      this.container.updateMatrixWorld(true);

      rotateBoneInCharSpace(this.bones.lowerLegL, this.container, 1, 0, 0, kneeAngle * 1.88);
      rotateBoneInCharSpace(this.bones.lowerLegR, this.container, 1, 0, 0, kneeAngle * 1.88);
      rotateBoneInCharSpace(this.bones.spine1, this.container, 1, 0, 0, chestFold * 0.78);
      rotateBoneInCharSpace(this.bones.spine2, this.container, 1, 0, 0, chestFold * 0.62 + breath);
      this.container.updateMatrixWorld(true);

      rotateBoneInCharSpace(this.bones.footL, this.container, 1, 0, 0, -kneeAngle * 0.88);
      rotateBoneInCharSpace(this.bones.footR, this.container, 1, 0, 0, -kneeAngle * 0.88);
      rotateBoneInCharSpace(this.bones.head, this.container, 1, 0, 0, -(chestFold * 1.65 + (airborne ? 0.14 : 0.08)));
      rotateBoneInCharSpace(this.bones.head, this.container, 0, 1, 0, -bankS * 0.18);

      // NATURAL ALPINE SKI ARMS: drop cleanly to sides (Z), swing FORWARD around X (-0.52), elbows bent FORWARD (-0.82)!
      const wave = airborne ? Math.sin(time * 8.0) * 0.14 : Math.sin(time * 4.2) * 0.025;
      const sideOpen = airborne ? 0.48 : 0.24 + absBank * 0.18 - tuck * 0.16;
      const armFwd = 0.48 + tuck * 0.42 + (airborne ? 0.18 : 0);

      rotateBoneInCharSpace(this.bones.upperArmL, this.container, 0, 0, 1, -(1.32 - sideOpen) + wave);
      rotateBoneInCharSpace(this.bones.upperArmL, this.container, 1, 0, 0, -armFwd);

      rotateBoneInCharSpace(this.bones.upperArmR, this.container, 0, 0, 1, (1.32 - sideOpen) - wave);
      rotateBoneInCharSpace(this.bones.upperArmR, this.container, 1, 0, 0, -armFwd);
      this.container.updateMatrixWorld(true);

      // Forearms lift forward at natural shoulder width (±0.25 m) to hold ski pole grips cleanly!
      const elbowFlex = 0.82 + tuck * 0.48 - (airborne ? 0.28 : 0);
      rotateBoneInCharSpace(this.bones.lowerArmL, this.container, 1, 0, 0, -elbowFlex);
      rotateBoneInCharSpace(this.bones.lowerArmL, this.container, 0, 1, 0, -(0.22 + tuck * 0.22));
      rotateBoneInCharSpace(this.bones.lowerArmR, this.container, 1, 0, 0, -elbowFlex);
      rotateBoneInCharSpace(this.bones.lowerArmR, this.container, 0, 1, 0, 0.22 + tuck * 0.22);

      // Exact 3-Axis Foot-Lock Solver: lock both ski boots squarely into the twin ski bindings (±0.135 m)
      // even during aggressive alpine C-shape carving angulation!
      this.container.updateMatrixWorld(true);
      if (this.bones.footL && this.bones.footR) {
        this.bones.footL.getWorldPosition(_vTmp1);
        this.bones.footR.getWorldPosition(_vTmp2);
        this.container.worldToLocal(_vTmp1);
        this.container.worldToLocal(_vTmp2);
        const curFootX = (_vTmp1.x + _vTmp2.x) * 0.5;
        const curFootY = (_vTmp1.y + _vTmp2.y) * 0.5;
        const curFootZ = (_vTmp1.z + _vTmp2.z) * 0.5;
        const xzSign = Math.abs(this.alignPivot.rotation.y) > 1.5 ? -1 : 1;
        this.modelRoot.position.x += (this.restFootX - curFootX) * xzSign;
        this.modelRoot.position.y += this.restFootY - curFootY;
        this.modelRoot.position.z += (this.restFootZ - curFootZ) * xzSign;
      }

      // Face straight downhill (-Z) and align carbon ski poles trailing sleekly BACKWARD (+Z via NEGATIVE X rotation!)
      this.setStance(stance);
      this.container.updateMatrixWorld(true);
      if (!this.isGhost) {
        const hL = this.bones.handL ?? this.bones.lowerArmL;
        const hR = this.bones.handR ?? this.bones.lowerArmR;
        const poleTrailPitch = -(0.54 + tuck * 0.68 + (airborne ? 0.16 : 0));
        if (hL) {
          hL.getWorldPosition(_vTmp1);
          this.container.worldToLocal(_vTmp1);
          _vTmp1.z -= 0.055; // seat orange grip dead-center in palm rather than wrist
          this.skiPoleL.position.copy(_vTmp1);
          this.skiPoleL.rotation.set(poleTrailPitch, 0, -0.14 - bankS * 0.12);
        }
        if (hR) {
          hR.getWorldPosition(_vTmp2);
          this.container.worldToLocal(_vTmp2);
          _vTmp2.z -= 0.055;
          this.skiPoleR.position.copy(_vTmp2);
          this.skiPoleR.rotation.set(poleTrailPitch, 0, 0.14 - bankS * 0.12);
        }
      }
      for (let i = 0; i < this.holoMaterials.length; i++) {
        this.holoMaterials[i].uniforms.uTime.value = time;
      }
      return;
    }

    // --- SNOWBOARDING POSE (default) ---
    // Compute dynamic athletic squat & knee flexion (deep airborne Indy/Method grab tuck!)
    const microPump = !airborne ? Math.sin(time * (5.5 + spdNorm * 6.5)) * (0.025 + powderRatio * 0.04) : 0;
    const kneeAngle = airborne
      ? 0.92 + grabAmount * 0.52
      : Math.max(
          0.34,
          Math.min(
            1.1,
            0.54 + gLoad * 0.28 + tuck * 0.34 + this.landSquat * 0.7 - edgeSwitchPop * 0.22 + microPump,
          ),
        );

    // Tier 1: Hips translation (meters -> parent local space!) + hip orientation
    const dropM = airborne
      ? 0.14 + grabAmount * 0.22
      : Math.max(0, 0.44 * (1 - Math.cos(kneeAngle)) * 1.72 - edgeSwitchPop * 0.1);
    const edgeShiftM = toeSign * 0.14;
    const noseTailM = mirror * (tuck * 0.075 - powderRatio * 0.095);
    shiftBoneMetersInCharSpace(this.bones.hips, this.container, this.restHipPos, noseTailM, -dropM, edgeShiftM);

    rotateBoneInCharSpace(this.bones.hips, this.container, 1, 0, 0, 0.12 + tuck * 0.18 + Math.max(0, -toeSign) * 0.15 + grabAmount * 0.22);
    rotateBoneInCharSpace(this.bones.hips, this.container, 0, 0, 1, mirror * (-tuck * 0.09 + powderRatio * 0.12));
    rotateBoneInCharSpace(this.bones.hips, this.container, 0, 1, 0, mirror * (0.1 - slip * bankS * 0.32));
    this.container.updateMatrixWorld(true);

    // Tier 2: Thighs + Lower Spine (stanceSpread matches ±0.25 m snowboard bindings!)
    const stanceSpread = 0.16;
    const frontLeg = kneeAngle + (airborne ? 0.16 + grabAmount * 0.14 : 0);
    const backLeg = kneeAngle + (airborne ? 0.12 + grabAmount * 0.14 : slip * 0.2);

    rotateBoneInCharSpace(this.bones.upperLegL, this.container, 0, 0, 1, stanceSpread);
    rotateBoneInCharSpace(this.bones.upperLegL, this.container, 1, 0, 0, -frontLeg);
    rotateBoneInCharSpace(this.bones.upperLegR, this.container, 0, 0, 1, -stanceSpread);
    rotateBoneInCharSpace(this.bones.upperLegR, this.container, 1, 0, 0, -backLeg);

    const chestFold = airborne
      ? 0.22 + grabAmount * 0.45
      : 0.14 + tuck * 0.34 + Math.max(0, -toeSign) * 0.18 + this.landSquat * 0.3 - Math.max(0, toeSign) * 0.08;
    const torsoYaw = mirror * (0.16 + bankS * 0.24 + tuck * 0.14);
    const torsoLeanNose = mirror * (-tuck * 0.14 + powderRatio * 0.14 - edgeSwitchPop * 0.08);

    rotateBoneInCharSpace(this.bones.spine, this.container, 1, 0, 0, chestFold * 0.85);
    rotateBoneInCharSpace(this.bones.spine, this.container, 0, 1, 0, torsoYaw * 0.45);
    rotateBoneInCharSpace(this.bones.spine, this.container, 0, 0, 1, torsoLeanNose);
    this.container.updateMatrixWorld(true);

    // Tier 3: Knees + Mid/Upper Spine
    rotateBoneInCharSpace(this.bones.lowerLegL, this.container, 1, 0, 0, frontLeg * 1.9);
    rotateBoneInCharSpace(this.bones.lowerLegR, this.container, 1, 0, 0, backLeg * 1.9);

    rotateBoneInCharSpace(this.bones.spine1, this.container, 1, 0, 0, chestFold * 0.8);
    rotateBoneInCharSpace(this.bones.spine1, this.container, 0, 1, 0, torsoYaw * 0.55);
    this.container.updateMatrixWorld(true);

    rotateBoneInCharSpace(this.bones.spine2, this.container, 1, 0, 0, chestFold * 0.65 + breath);
    rotateBoneInCharSpace(this.bones.spine2, this.container, 0, 1, 0, torsoYaw * 0.5);
    rotateBoneInCharSpace(this.bones.spine2, this.container, 0, 0, 1, -toeSign * 0.14 * mirror);
    this.container.updateMatrixWorld(true);

    // Tier 4: Ankles + Head + Upper Arms
    rotateBoneInCharSpace(this.bones.footL, this.container, 1, 0, 0, -frontLeg * 0.86);
    rotateBoneInCharSpace(this.bones.footR, this.container, 1, 0, 0, -backLeg * 0.86);

    rotateBoneInCharSpace(this.bones.head, this.container, 0, 1, 0, mirror * (0.76 + bankS * 0.22));
    rotateBoneInCharSpace(this.bones.head, this.container, 1, 0, 0, -(chestFold * 1.6 + (airborne ? 0.18 : 0.08)));

    const wave = airborne ? Math.sin(time * 9.0) * 0.18 : Math.sin(time * 4.5) * 0.04;
    const openCarve = Math.min(1, absBank * 0.95 + slip * 0.65 + (airborne ? 0.95 : 0));

    // Drop arms cleanly from canonical T-pose into athletic freeride balance stance (or Indy Grab in air!)
    const baseDrop = 1.02;
    const dropL = baseDrop - openCarve * 0.48 + tuck * 0.2 + Math.max(0, toeSign) * 0.18 - grabAmount * 0.65;
    const dropR = baseDrop - openCarve * 0.58 + tuck * 0.2 - Math.max(0, -toeSign) * 0.15 + grabAmount * 0.42;

    rotateBoneInCharSpace(this.bones.upperArmL, this.container, 0, 0, 1, -dropL + wave);
    rotateBoneInCharSpace(this.bones.upperArmL, this.container, 0, 1, 0, -(0.24 + tuck * 0.42 + Math.max(0, toeSign) * 0.32 - grabAmount * 0.3));

    rotateBoneInCharSpace(this.bones.upperArmR, this.container, 0, 0, 1, dropR - wave);
    rotateBoneInCharSpace(this.bones.upperArmR, this.container, 0, 1, 0, 0.22 + tuck * 0.42 + Math.max(0, -toeSign) * 0.28 + grabAmount * 0.85);
    this.container.updateMatrixWorld(true);

    // Tier 5: Elbows (tucked tight in downhill tuck, straight reach down on Indy Grab!)
    const elbowL = 0.42 + tuck * 0.95 - openCarve * 0.22;
    const elbowR = 0.48 + tuck * 0.92 - openCarve * 0.2 - grabAmount * 0.38;
    rotateBoneInCharSpace(this.bones.lowerArmL, this.container, 0, 1, 0, -Math.max(0.15, elbowL));
    rotateBoneInCharSpace(this.bones.lowerArmR, this.container, 0, 1, 0, Math.max(0.12, elbowR));

    // Exact Foot-Lock Solver: pin boots 100% into the snowboard bindings at EVERY knee angle
    // (carving squats, Ollie knee-tuck, Indy Grab!) so feet NEVER lift off or sink through the deck!
    this.container.updateMatrixWorld(true);
    if (this.bones.footL && this.bones.footR) {
      this.bones.footL.getWorldPosition(_vTmp1);
      this.bones.footR.getWorldPosition(_vTmp2);
      this.container.worldToLocal(_vTmp1);
      this.container.worldToLocal(_vTmp2);
      const curFootY = (_vTmp1.y + _vTmp2.y) * 0.5;
      const curFootZ = (_vTmp1.z + _vTmp2.z) * 0.5;
      this.modelRoot.position.y += this.restFootY - curFootY;
      // Keep boots centered over the board's width (alignPivot flips Z if rotated 180 deg)
      const zSign = Math.abs(this.alignPivot.rotation.y) > 1.5 ? -1 : 1;
      this.modelRoot.position.z += (this.restFootZ - curFootZ) * zSign;
    }

    // Restore Regular/Goofy stance rotation
    this.setStance(stance);
    this.container.updateMatrixWorld(true);

    for (let i = 0; i < this.holoMaterials.length; i++) {
      this.holoMaterials[i].uniforms.uTime.value = time;
    }
  }

  getCollarWorld(out: { x: number; y: number; z: number }): void {
    const anchor = this.bones.spine2 ?? this.bones.spine1 ?? this.bones.hips;
    if (anchor) {
      const wp = new Vector3();
      anchor.getWorldPosition(wp);
      out.x = wp.x;
      out.y = wp.y + 0.14;
      out.z = wp.z;
    } else {
      const wp = new Vector3(0, 1.38, 0).applyMatrix4(this.container.matrixWorld);
      out.x = wp.x;
      out.y = wp.y;
      out.z = wp.z;
    }
  }

  getHelmetPovWorld(out: Vector3): void {
    if (this.bones.head) {
      this.bones.head.getWorldPosition(out);
      out.y += 0.14;
    } else {
      out.set(0, 1.66, 0).applyMatrix4(this.container.matrixWorld);
    }
  }

  dispose(): void {
    for (const m of this.holoMaterials) m.dispose();
    for (const m of this.bodyMaterials) m.dispose();
    for (const m of this.visorMaterials) m.dispose();
  }
}

const loader = new GLTFLoader();

export function loadGlbAsset(url: string): Promise<LoadedGlbAsset> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf: GLTF) => {
        resolve({
          scene: gltf.scene,
          animations: gltf.animations ?? [],
          url,
        });
      },
      undefined,
      reject,
    );
  });
}

export function loadGlbAssetFromFile(file: File): Promise<LoadedGlbAsset> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      loader.parse(
        reader.result as ArrayBuffer,
        '',
        (gltf: GLTF) => {
          resolve({
            scene: gltf.scene,
            animations: gltf.animations ?? [],
            url: file.name,
          });
        },
        (err) => reject(err),
      );
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}
