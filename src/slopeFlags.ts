/**
 * Authentic Alpine Snowboard Competition Feather Flags ("Виндеры") branded with STARPETS,
 * plus branded STARPETS SNOWGAMES Finish Arch banner.
 *
 * - Curved flexible carbon-fiberglass pole (TubeGeometry) + curved 3D feather-sail cloth mesh
 *   with GPU wind-flutter vertex displacement (unique wind phase per world-space instance!).
 * - High-contrast 512x1024 ripstop-fabric CanvasTextures:
 *     - Blue/Cyan + Gold "★ STARPETS ★" flags lining normal slope edges
 *     - Coral/Orange + Yellow "★ STARPETS ★" flags marking sharp inner-apex turns
 * - Zero mirroring on both sides of the slope, night-floodlit emissive boost, and shared
 *   geometry/material guards for infinite Endless chunk streaming.
 */

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  DoubleSide,
  MeshStandardMaterial,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
} from 'three';

export interface SlopeFlagAssets {
  poleGeo: BufferGeometry;
  clothGeo: BufferGeometry;
  poleMat: MeshStandardMaterial;
  blueFlagMat: MeshStandardMaterial;
  apexFlagMat: MeshStandardMaterial;
  finishBannerMat: MeshStandardMaterial;
  uFlagTime: { value: number };
  setNight(isNight: boolean): void;
  isSharedGeo(geo: BufferGeometry | undefined): boolean;
  isSharedMat(mat: unknown): boolean;
}

function polePointAt(t: number): Vector3 {
  // Straight slim vertical shaft up to y = 2.65 m, then smooth fiberglass top arch!
  if (t <= 0.7) {
    const f = t / 0.7;
    return new Vector3(0, -0.18 + f * 2.83, 0);
  }
  const u = (t - 0.7) / 0.3; // 0..1 along curved top arch
  const ang = u * Math.PI * 0.52;
  const x = 0.72 * (1 - Math.cos(ang));
  const y = 2.65 + 1.24 * Math.sin(ang);
  return new Vector3(x, y, 0);
}

function createCurvedPoleGeometry(): BufferGeometry {
  const pts: Vector3[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    pts.push(polePointAt(i / steps));
  }
  const curve = new CatmullRomCurve3(pts);
  const geo = new TubeGeometry(curve, 18, 0.028, 6, false);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved alpine snowboard feather-flag cloth hugging the curved top pole from y=0.68m to y=3.86m.
 * u = 0 sits tightly along the pole sleeve (zero wind motion); u = 1 is the fluttering trailing wing.
 */
function createFeatherClothGeometry(): BufferGeometry {
  const segsU = 10;
  const segsV = 22;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV; // 0 = bottom, 1 = top tip
    // Map v [0..1] onto pole parameter t [0.21..0.99]
    const tPole = 0.21 + v * 0.78;
    const pLeft = polePointAt(tPole);

    // Classic curved feather/teardrop banner right wing outline
    const topTaper = v > 0.72 ? Math.pow((v - 0.72) / 0.28, 1.85) : 0;
    const botCurve = v < 0.14 ? Math.pow((0.14 - v) / 0.14, 1.6) * 0.18 : 0;
    const width = Math.max(0.04, 0.94 * (1 - topTaper * 0.92));

    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU;
      const x = pLeft.x + 0.02 + u * width;
      // Subtle upward sweep at bottom outer corner (authentic event feather flag cut!)
      const y = pLeft.y + u * botCurve;
      // Gentle resting wind billow curve along trailing edge
      const z = Math.sin(u * Math.PI * 0.85) * 0.06 * (0.4 + 0.6 * Math.sin(v * Math.PI));

      positions.push(x, y, z);
      normals.push(0, 0, 1);
      uvs.push(u, v);
    }
  }

  const stride = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createStarPetsFlagTexture(variant: 'blue' | 'apex'): CanvasTexture {
  const w = 512;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const isBlue = variant === 'blue';

  // 1) Vibrant snowboard event fabric gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (isBlue) {
    bg.addColorStop(0, '#0a3aa8');
    bg.addColorStop(0.45, '#1382f6');
    bg.addColorStop(1, '#082c7d');
  } else {
    bg.addColorStop(0, '#c40f36');
    bg.addColorStop(0.5, '#ff5917');
    bg.addColorStop(1, '#b80b30');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2) Subtle diagonal athletic speed stripes across background
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  for (let y = -w; y < h + w; y += 72) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y - 130);
    ctx.lineTo(w, y - 94);
    ctx.lineTo(0, y + 36);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 3) Bold top & bottom accent blocks (FIS / X-Games event banner trim)
  ctx.fillStyle = isBlue ? '#ffe629' : '#fff04d';
  ctx.beginPath();
  ctx.moveTo(38, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, 130);
  ctx.lineTo(38, 195);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(38, 195);
  ctx.lineTo(w, 130);
  ctx.lineTo(w, 152);
  ctx.lineTo(38, 217);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = isBlue ? '#2eeeff' : '#ffe629';
  ctx.beginPath();
  ctx.moveTo(38, h - 145);
  ctx.lineTo(w, h - 205);
  ctx.lineTo(w, h);
  ctx.lineTo(38, h);
  ctx.closePath();
  ctx.fill();

  // 4) Black heavy-duty pole sleeve hem along left edge (u = 0)
  ctx.fillStyle = '#0e172a';
  ctx.fillRect(0, 0, 42, h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(42, 0, 7, h);

  // 5) Crisp outer white stitched border on right edge
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(w - 14, 0, 14, h);

  // 6) Giant bold vertical "STARPETS" lettering (ultra-legible at 140 km/h!)
  ctx.save();
  ctx.translate(w * 0.56, h * 0.51);
  ctx.rotate(-Math.PI * 0.5);

  ctx.font = 'italic 900 106px "Russo One", "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Extruded dark navy arcade drop shadow
  ctx.fillStyle = '#07173a';
  ctx.fillText('STARPETS', 6, 9);

  // Thick crisp outline + bright white/gold fill
  ctx.lineWidth = 18;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#07173a';
  ctx.strokeText('STARPETS', 0, 0);

  const txtGrad = ctx.createLinearGradient(0, -52, 0, 52);
  if (isBlue) {
    txtGrad.addColorStop(0, '#ffffff');
    txtGrad.addColorStop(0.55, '#fff6a6');
    txtGrad.addColorStop(1, '#ffd426');
  } else {
    txtGrad.addColorStop(0, '#ffffff');
    txtGrad.addColorStop(0.65, '#ffffff');
    txtGrad.addColorStop(1, '#ffe47a');
  }
  ctx.fillStyle = txtGrad;
  ctx.fillText('STARPETS', 0, 0);

  // Secondary compact subtitle bar beneath STARPETS
  ctx.font = '900 32px "Rubik", "Arial Black", sans-serif';
  ctx.fillStyle = isBlue ? '#52f7ff' : '#fff04d';
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#07173a';
  ctx.strokeText('★ SNOWGAMES ★', 0, 76);
  ctx.fillText('★ SNOWGAMES ★', 0, 76);
  ctx.restore();

  // 7) Top star emblem inside yellow header badge
  ctx.save();
  ctx.translate(w * 0.56, 86);
  ctx.font = '900 72px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#07173a';
  ctx.fillText('★', 0, 0);
  ctx.restore();

  // 8) Subtle woven ripstop fabric micro-grid
  ctx.fillStyle = 'rgba(0, 0, 0, 0.045)';
  for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 1);
  for (let x = 0; x < w; x += 8) ctx.fillRect(x, 0, 1, h);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createFinishBannerTexture(): CanvasTexture {
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#1888f8');
  bg.addColorStop(1, '#09389c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Checkered racing edges on left & right
  const sq = 32;
  for (let r = 0; r < h / sq; r++) {
    for (let col = 0; col < 3; col++) {
      const dark = (r + col) % 2 === 0;
      ctx.fillStyle = dark ? '#081b44' : '#ffffff';
      ctx.fillRect(col * sq, r * sq, sq, sq);
      ctx.fillRect(w - (col + 1) * sq, r * sq, sq, sq);
    }
  }

  // Top & bottom gold stripes
  ctx.fillStyle = '#ffe629';
  ctx.fillRect(0, 0, w, 18);
  ctx.fillRect(0, h - 18, w, 18);

  // Bold STARPETS SNOWGAMES finish title
  ctx.font = 'italic 900 84px "Russo One", "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#07173a';
  ctx.strokeText('★ STARPETS · FINISH ★', w * 0.5, h * 0.52);
  ctx.fillStyle = '#fff04d';
  ctx.fillText('★ STARPETS · FINISH ★', w * 0.5, h * 0.52);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function makeWindFlagMaterial(tex: CanvasTexture, uFlagTime: { value: number }): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: 0.14,
    roughness: 0.62,
    metalness: 0.04,
    side: DoubleSide,
  });

  // GPU wind-flutter ripple anchored rigidly at u=0 (pole sleeve), waving naturally per world instance!
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagTime = uFlagTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uFlagTime;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vec4 flagRef = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          flagRef = instanceMatrix * flagRef;
        #endif
        vec4 flagWorld = modelMatrix * flagRef;
        float wPhase = flagWorld.z * 0.32 + flagWorld.x * 0.45;
        float flutter =
          sin(uFlagTime * 5.4 + wPhase - uv.x * 4.6 + uv.y * 2.1) +
          0.42 * cos(uFlagTime * 8.8 + wPhase * 1.3 - uv.x * 7.2);
        transformed.z += flutter * 0.11 * (uv.x * uv.x);
        `,
      );
  };
  return mat;
}

export function createSlopeFlagAssets(): SlopeFlagAssets {
  const uFlagTime = { value: 0 };
  const poleGeo = createCurvedPoleGeometry();
  const clothGeo = createFeatherClothGeometry();

  const poleMat = new MeshStandardMaterial({
    color: 0x182030,
    roughness: 0.42,
    metalness: 0.48,
  });

  const blueTex = createStarPetsFlagTexture('blue');
  const apexTex = createStarPetsFlagTexture('apex');
  const finishTex = createFinishBannerTexture();

  const blueFlagMat = makeWindFlagMaterial(blueTex, uFlagTime);
  const apexFlagMat = makeWindFlagMaterial(apexTex, uFlagTime);
  const finishBannerMat = new MeshStandardMaterial({
    map: finishTex,
    emissiveMap: finishTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.18,
    roughness: 0.48,
    metalness: 0.08,
  });

  return {
    poleGeo,
    clothGeo,
    poleMat,
    blueFlagMat,
    apexFlagMat,
    finishBannerMat,
    uFlagTime,
    setNight(isNight: boolean) {
      const e = isNight ? 0.56 : 0.14;
      blueFlagMat.emissiveIntensity = e;
      apexFlagMat.emissiveIntensity = e;
      finishBannerMat.emissiveIntensity = isNight ? 0.62 : 0.18;
    },
    isSharedGeo(geo: BufferGeometry | undefined) {
      return geo === poleGeo || geo === clothGeo;
    },
    isSharedMat(mat: unknown) {
      return mat === poleMat || mat === blueFlagMat || mat === apexFlagMat || mat === finishBannerMat;
    },
  };
}
