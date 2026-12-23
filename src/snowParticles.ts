/**
 * Volumetric sunlit snow powder plumes & wind-driven alpine spindrift.
 * Replaces hard opaque polygon chunks with soft radial-FBM billowing cloud sprites
 * featuring forward sun-scattering (creamy sunlit rim + cool glacial underside).
 */

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';

function createSoftCloudTexture(): CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  // Soft wispy multi-lobe snow puff (looks like real powder mist, zero hard circle!)
  const lobes = [
    { x: 0.5, y: 0.5, r: 0.44, w: 0.85 },
    { x: 0.36, y: 0.44, r: 0.32, w: 0.55 },
    { x: 0.64, y: 0.46, r: 0.31, w: 0.55 },
    { x: 0.48, y: 0.62, r: 0.3, w: 0.5 },
    { x: 0.53, y: 0.35, r: 0.28, w: 0.48 },
  ];

  for (let py = 0; py < size; py++) {
    const ny = py / size;
    for (let px = 0; px < size; px++) {
      const nx = px / size;
      let val = 0;
      for (const l of lobes) {
        const dist = Math.hypot(nx - l.x, ny - l.y) / l.r;
        if (dist < 1) {
          const f = 1 - dist;
          val += f * f * (3 - 2 * f) * l.w;
        }
      }
      // Subtle high-frequency wispy breakup
      const wisp = 0.86 + 0.14 * Math.sin(nx * 24 + Math.cos(ny * 19) * 2.1);
      const alpha = Math.max(0, Math.min(1, val * 0.72 * wisp));
      const idx = (py * size + px) * 4;
      d[idx + 0] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const PLUME_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aRot;
attribute float aTint; // 0 = white snow, 1 = dark rock dust
uniform float uPixelRatio;
varying float vAlpha;
varying float vRot;
varying float vTint;
varying vec3 vWorldPos;

void main() {
  vAlpha = aAlpha;
  vRot = aRot;
  vTint = aTint;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  float dist = max(1.5, -mv.z);
  gl_PointSize = clamp((aSize * 410.0 * uPixelRatio) / dist, 0.0, 210.0);
}
`;

const PLUME_FRAG = /* glsl */ `
uniform sampler2D uSprite;
uniform vec3 uSunDir;
uniform vec3 uBiomeTint;
uniform float uNight;
varying float vAlpha;
varying float vRot;
varying float vTint;
varying vec3 vWorldPos;

void main() {
  if (vAlpha <= 0.005) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float c = cos(vRot);
  float s = sin(vRot);
  uv = mat2(c, -s, s, c) * uv + 0.5;

  float shape = texture2D(uSprite, uv).a;
  if (shape <= 0.01) discard;

  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float fwdScatter = pow(max(0.0, dot(viewDir, uSunDir)), 3.0) * 0.35;
  float topLight = clamp(0.55 + (0.5 - gl_PointCoord.y) * 0.85, 0.25, 1.0);

  vec3 snowShd = vec3(0.68, 0.78, 0.89) * uBiomeTint;
  vec3 snowLit = (vec3(1.02, 0.99, 0.95) + vec3(0.18, 0.14, 0.08) * fwdScatter) * uBiomeTint;
  vec3 rockCol = vec3(0.30, 0.34, 0.40);

  vec3 col = mix(mix(snowShd, snowLit, topLight), rockCol, vTint);
  col = mix(col, col * vec3(0.38, 0.52, 0.78), uNight * 0.72);
  gl_FragColor = vec4(col, shape * vAlpha);
}
`;

interface PlumeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size0: number;
  size1: number;
  rot: number;
  rotVel: number;
  opacity: number;
  tint: number;
}

const PLUME_MAX = 260;
const SPINDRIFT_COUNT = 280;

export class VolumetricSnowFX {
  readonly plumePoints: Points;
  readonly spindriftPoints: Points;

  private plumes: PlumeParticle[] = [];
  private pPos = new Float32Array(PLUME_MAX * 3);
  private pSize = new Float32Array(PLUME_MAX);
  private pAlpha = new Float32Array(PLUME_MAX);
  private pRot = new Float32Array(PLUME_MAX);
  private pTint = new Float32Array(PLUME_MAX);
  private plumeMat: ShaderMaterial;

  private sPos = new Float32Array(SPINDRIFT_COUNT * 3);
  private sSize = new Float32Array(SPINDRIFT_COUNT);
  private sAlpha = new Float32Array(SPINDRIFT_COUNT);
  private sRot = new Float32Array(SPINDRIFT_COUNT);
  private sTint = new Float32Array(SPINDRIFT_COUNT);
  private sSpeed = new Float32Array(SPINDRIFT_COUNT);
  private spindriftMat: ShaderMaterial;
  private spriteTex: CanvasTexture;
  private writeCursor = 0;

  constructor(sunDir: Vector3, pixelRatio: number) {
    this.spriteTex = createSoftCloudTexture();

    // 1) Carving & Powder Volumetric Plumes
    const pGeo = new BufferGeometry();
    pGeo.setAttribute('position', new BufferAttribute(this.pPos, 3));
    pGeo.setAttribute('aSize', new BufferAttribute(this.pSize, 1));
    pGeo.setAttribute('aAlpha', new BufferAttribute(this.pAlpha, 1));
    pGeo.setAttribute('aRot', new BufferAttribute(this.pRot, 1));
    pGeo.setAttribute('aTint', new BufferAttribute(this.pTint, 1));

    this.plumeMat = new ShaderMaterial({
      vertexShader: PLUME_VERT,
      fragmentShader: PLUME_FRAG,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      uniforms: {
        uSprite: { value: this.spriteTex },
        uSunDir: { value: sunDir.clone() },
        uPixelRatio: { value: pixelRatio },
        uBiomeTint: { value: new Vector3(1, 1, 1) },
        uNight: { value: 0 },
      },
    });

    this.plumePoints = new Points(pGeo, this.plumeMat);
    this.plumePoints.frustumCulled = false;

    for (let i = 0; i < PLUME_MAX; i++) {
      this.plumes.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        size0: 0.4,
        size1: 2.0,
        rot: 0,
        rotVel: 0,
        opacity: 0.5,
        tint: 0,
      });
    }

    // 2) Continuous high-altitude wind-blown spindrift wisps around camera
    const sGeo = new BufferGeometry();
    for (let i = 0; i < SPINDRIFT_COUNT; i++) {
      this.sPos[i * 3 + 0] = (Math.random() - 0.5) * 60;
      this.sPos[i * 3 + 1] = Math.random() * 14;
      this.sPos[i * 3 + 2] = (Math.random() - 0.5) * 65;
      this.sSize[i] = 0.09 + Math.random() * 0.16;
      this.sAlpha[i] = 0.22 + Math.random() * 0.28;
      this.sRot[i] = Math.random() * Math.PI * 2;
      this.sTint[i] = 0;
      this.sSpeed[i] = 0.7 + Math.random() * 0.8;
    }
    sGeo.setAttribute('position', new BufferAttribute(this.sPos, 3));
    sGeo.setAttribute('aSize', new BufferAttribute(this.sSize, 1));
    sGeo.setAttribute('aAlpha', new BufferAttribute(this.sAlpha, 1));
    sGeo.setAttribute('aRot', new BufferAttribute(this.sRot, 1));
    sGeo.setAttribute('aTint', new BufferAttribute(this.sTint, 1));

    this.spindriftMat = this.plumeMat.clone();
    this.spindriftMat.uniforms = {
      uSprite: { value: this.spriteTex },
      uSunDir: { value: sunDir.clone() },
      uPixelRatio: { value: pixelRatio },
      uBiomeTint: { value: new Vector3(1, 1, 1) },
      uNight: { value: 0 },
    };
    this.spindriftPoints = new Points(sGeo, this.spindriftMat);
    this.spindriftPoints.frustumCulled = false;
  }

  setAtmosphere(seasonVal: number, nightVal: number): void {
    // Winter: white snow mist; Spring: fresh dewy mist; Summer: sunlit green grass/meadow dust!
    const r = seasonVal >= 1.5 ? 0.62 : seasonVal >= 0.5 ? 0.88 : 1.0;
    const g = seasonVal >= 1.5 ? 0.86 : seasonVal >= 0.5 ? 0.97 : 1.0;
    const b = seasonVal >= 1.5 ? 0.46 : seasonVal >= 0.5 ? 0.86 : 1.0;
    this.plumeMat.uniforms.uBiomeTint.value.set(r, g, b);
    this.plumeMat.uniforms.uNight.value = nightVal;
    this.spindriftMat.uniforms.uBiomeTint.value.set(r, g, b);
    this.spindriftMat.uniforms.uNight.value = nightVal;
    // Hide winter snow spindrift in bright summer, show floating sunlit pollen/fireflies softly!
    this.spindriftPoints.visible = seasonVal < 1.5 || nightVal > 0.5;
  }

  setPixelRatio(pr: number): void {
    this.plumeMat.uniforms.uPixelRatio.value = pr;
    this.spindriftMat.uniforms.uPixelRatio.value = pr;
  }

  reset(): void {
    for (let i = 0; i < PLUME_MAX; i++) {
      this.plumes[i].active = false;
      this.pAlpha[i] = 0;
      this.pSize[i] = 0;
    }
    this.plumePoints.geometry.attributes.aAlpha.needsUpdate = true;
    this.plumePoints.geometry.attributes.aSize.needsUpdate = true;
  }

  emitPlume(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size0: number,
    size1: number,
    maxAge: number,
    opacity: number,
    tint = 0,
  ): void {
    const idx = this.writeCursor;
    this.writeCursor = (this.writeCursor + 1) % PLUME_MAX;
    const p = this.plumes[idx];
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
    p.size0 = size0;
    p.size1 = size1;
    p.rot = Math.random() * Math.PI * 2;
    p.rotVel = (Math.random() - 0.5) * 2.4;
    p.opacity = opacity;
    p.tint = tint;
  }

  update(dt: number, anchorX: number, anchorY: number, anchorZ: number, riderSpeed = 0): void {
    // 1) Advance volumetric snow plumes (air drag + gentle buoyancy/gravity + soft fade-out)
    for (let i = 0; i < PLUME_MAX; i++) {
      const p = this.plumes[i];
      if (!p.active) {
        this.pAlpha[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.pAlpha[i] = 0;
        continue;
      }
      const frac = p.age / p.maxAge;
      const drag = Math.exp(-2.6 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * Math.exp(-1.6 * dt) - 3.6 * dt;
      // Subtle alpine cross-wind drift
      p.vx -= 1.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.rotVel * dt;

      const fadeIn = Math.min(1, frac * 6.0);
      const fadeOut = Math.pow(1 - frac, 1.55);

      this.pPos[i * 3 + 0] = p.x;
      this.pPos[i * 3 + 1] = p.y;
      this.pPos[i * 3 + 2] = p.z;
      this.pSize[i] = p.size0 + (p.size1 - p.size0) * Math.pow(frac, 0.72);
      this.pAlpha[i] = p.opacity * fadeIn * fadeOut;
      this.pRot[i] = p.rot;
      this.pTint[i] = p.tint;
    }

    const pg = this.plumePoints.geometry;
    pg.attributes.position.needsUpdate = true;
    pg.attributes.aSize.needsUpdate = true;
    pg.attributes.aAlpha.needsUpdate = true;
    pg.attributes.aRot.needsUpdate = true;
    pg.attributes.aTint.needsUpdate = true;

    // 2) Wrap high-speed alpine wind spindrift rushing straight past the camera lens!
    const boxW = 48;
    const boxH = 14;
    const boxD = 68;
    const rushZ = 3.0 + riderSpeed * 1.08;
    const spdNorm = Math.max(0, Math.min(1, (riderSpeed - 12) / 26));
    for (let i = 0; i < SPINDRIFT_COUNT; i++) {
      const sp = this.sSpeed[i];
      let x = this.sPos[i * 3 + 0] - (3.8 + spdNorm * 2.5) * sp * dt;
      let y = this.sPos[i * 3 + 1] - (1.2 + spdNorm * 1.4) * sp * dt;
      let z = this.sPos[i * 3 + 2] + rushZ * sp * dt;

      if (x < anchorX - boxW * 0.5) x += boxW;
      else if (x > anchorX + boxW * 0.5) x -= boxW;
      if (y < anchorY - 2.5) y += boxH;
      else if (y > anchorY + boxH - 2.5) y -= boxH;
      if (z < anchorZ - boxD * 0.72) z += boxD;
      else if (z > anchorZ + boxD * 0.28) z -= boxD;

      this.sPos[i * 3 + 0] = x;
      this.sPos[i * 3 + 1] = y;
      this.sPos[i * 3 + 2] = z;
      this.sAlpha[i] = (0.18 + spdNorm * 0.34) * (0.6 + 0.4 * (i % 3) * 0.5);
      this.sRot[i] += (1.2 + spdNorm * 4.0) * dt;
    }
    this.spindriftPoints.geometry.attributes.position.needsUpdate = true;
    this.spindriftPoints.geometry.attributes.aAlpha.needsUpdate = true;
    this.spindriftPoints.geometry.attributes.aRot.needsUpdate = true;
  }

  dispose(): void {
    this.spriteTex.dispose();
    this.plumeMat.dispose();
    this.spindriftMat.dispose();
    this.plumePoints.geometry.dispose();
    this.spindriftPoints.geometry.dispose();
  }
}
