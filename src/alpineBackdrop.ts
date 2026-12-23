/**
 * Massive 360-degree ridged-multifractal Alpine mountain massif surrounding the couloir
 * (2.6 km x 2.6 km, peaks soaring 260-640 m with granite cliffs, hanging snowfields,
 *  and atmospheric distance aerial perspective). Kills the "floating ramp in void" look!
 */

import { BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, Vector3 } from 'three';
import { TRACK_LENGTH, centerX, sampleTerrain, type SeedParams } from './terrain.ts';

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * 5-octave ridged multifractal noise producing sharp, realistic Chamonix/Verbier alpine ridges.
 */
function ridgedFbm(x: number, z: number, seedOffset: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 0.0021;
  let weight = 1.0;
  for (let o = 0; o < 5; o++) {
    const n = valueNoise(x * freq + seedOffset * 13.7 + o * 19.1, z * freq - seedOffset * 7.3 + o * 23.7);
    let signal = 1.0 - Math.abs(n * 2.0 - 1.0);
    signal = signal * signal * weight;
    weight = Math.max(0.18, Math.min(1.0, signal * 1.85));
    sum += signal * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

const MASSIF_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vFogDepth;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const MASSIF_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec3 uRockTint;
uniform vec3 uSnowTint;
uniform float uLavaGlow;
uniform float uSeason; // 0 = winter, 1 = alpine spring, 2 = summer meadows
uniform float uNight;  // 0 = day, 1 = moonlit night
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vFogDepth;

void main() {
  vec3 N = normalize(vNormal);
  float ndl = dot(N, uSunDir);
  float wrap = max(0.0, ndl * 0.55 + 0.45);
  float crisp = smoothstep(0.02, 0.72, max(0.0, ndl));

  // Steep alpine/volcanic/red-rock cliff faces vs snow/ice shelves & ridges
  float nVar = sin(vWorldPos.x * 0.018 + vWorldPos.z * 0.018) * 0.1;
  float snowMask = smoothstep(0.46, 0.72, N.y + nVar);

  vec3 rockLit = uRockTint * mix(vec3(0.95), vec3(1.12, 1.05, 0.96), clamp(uSeason * 0.5, 0.0, 1.0));
  vec3 rockShd = uRockTint * vec3(0.24, 0.28, 0.36);
  vec3 rockCol = mix(rockShd, rockLit, clamp(wrap * 0.85 + crisp * 0.2, 0.0, 1.0));

  vec3 snowLit = uSnowTint * vec3(1.02, 1.0, 0.96);
  vec3 snowShd = uSnowTint * vec3(0.40, 0.52, 0.72);
  vec3 snowCol = mix(snowShd, snowLit, clamp(wrap * 0.76 + crisp * 0.34, 0.0, 1.0));

  // Lush alpine meadows on lower/mid mountain slopes in Spring & Summer!
  vec3 grassLit = mix(vec3(0.30, 0.52, 0.21), vec3(0.36, 0.62, 0.24), clamp(uSeason - 1.0, 0.0, 1.0));
  vec3 grassShd = vec3(0.11, 0.24, 0.13);
  vec3 grassCol = mix(grassShd, grassLit, clamp(wrap * 0.82 + crisp * 0.28, 0.0, 1.0));

  // Elevation-based snowline: high glaciers stay white even in summer!
  float elev = vWorldPos.y + (-vWorldPos.z) * 0.26;
  float glacierLine = uSeason < 0.5 ? -999.0 : mix(55.0, 195.0, clamp(uSeason - 1.0, 0.0, 1.0));
  float highSnow = smoothstep(glacierLine - 45.0, glacierLine + 55.0, elev + nVar * 140.0);

  vec3 surfaceCol = snowCol;
  if (uSeason > 0.05) {
    vec3 meadowOrSnow = mix(grassCol, snowCol, highSnow);
    surfaceCol = mix(snowCol, meadowOrSnow, clamp(uSeason, 0.0, 1.0));
  }

  vec3 col = mix(rockCol, surfaceCol, snowMask);

  // Volcanic caldera magma rivers & glowing crater fissures on steep obsidian flanks!
  if (uLavaGlow > 0.05) {
    float fissure = abs(sin(vWorldPos.x * 0.022 + sin(vWorldPos.z * 0.015) * 2.4) * cos(vWorldPos.z * 0.018 - vWorldPos.y * 0.012));
    float lavaMask = smoothstep(0.11, 0.015, fissure) * (1.0 - snowMask * 0.82);
    col += vec3(2.2, 0.58, 0.08) * lavaMask * uLavaGlow * (0.75 + 0.55 * uNight);
  }

  // Moonlit alpine night grade
  if (uNight > 0.01) {
    vec3 nightCol = col * vec3(0.18, 0.26, 0.44) + vec3(0.02, 0.04, 0.09) * max(0.0, ndl);
    col = mix(col, nightCol, uNight);
  }

  // Atmospheric valley haze synced to slope theme fog
  float distFog = smoothstep(190.0, 1550.0, vFogDepth);
  float heightMist = smoothstep(140.0, -240.0, vWorldPos.y) * 0.45;
  float haze = clamp(distFog * 0.82 + heightMist * distFog, 0.0, 0.92);
  col = mix(col, uFogColor, haze);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createAlpineMassifMesh(
  params: SeedParams,
  sunDir: Vector3,
  fogColor: Color,
  sOffset = 0,
  endless = false,
  seasonVal = 0,
  nightVal = 0,
  openWorld = false,
  trackLen = TRACK_LENGTH,
): Mesh {
  const segsX = 112;
  const segsZ = 132;
  const widthX = openWorld ? 3600 : 2400;
  const minS = endless ? sOffset - 320 : -480;
  const maxS = endless ? sOffset + 1280 : trackLen + 1700;
  const lengthZ = maxS - minS;

  const vertCount = (segsX + 1) * (segsZ + 1);
  const positions = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  let vi = 0;
  for (let iz = 0; iz <= segsZ; iz++) {
    const fz = iz / segsZ;
    const s = minS + fz * lengthZ;
    const clampedS = endless ? s : Math.max(-24, Math.min(trackLen + 90, s));
    const cx = openWorld ? 0 : centerX(params, clampedS, endless, trackLen);
    const effGrade = openWorld ? Math.max(0.285, params.slopeGrade) : params.slopeGrade;
    const baseTrackY = -effGrade * (endless ? s : Math.min(s, trackLen + 120));

    for (let ix = 0; ix <= segsX; ix++) {
      const fx = ix / segsX;
      // Non-uniform clustering so inner valley flanks stay detailed while peaks span 1.2-1.8 km out
      const tx = fx * 2 - 1;
      const xOff = Math.sign(tx) * (0.28 * Math.abs(tx) + 0.72 * tx * tx) * (widthX * 0.5);
      const x = cx + xOff;

      const absU = Math.abs(xOff);
      const inCorridorS = endless ? s >= -32 : s >= -32 && s <= trackLen + 140;
      // In Open-World modes, push mountains WAY out to the distant horizon (absU > 250 m) so sky & open slopes shine!
      const clearStart = openWorld ? 250 : 36;
      const clearSpan = openWorld ? 280 : 68;
      const lateralClear = inCorridorS ? Math.max(0, Math.min(1, (absU - clearStart) / clearSpan)) : 1.0;

      // Ridged massif rises on the far horizon (panoramic distant peaks in Open World!)
      const ridge = ridgedFbm(x, -s, params.seed);
      const flankScale = openWorld ? 0.52 : 1.0;
      const flankLift = Math.pow(Math.min(1, absU / (openWorld ? 820 : 480)), 1.25) * params.massifHeight * flankScale;
      const startBackPeak = !endless && s < -25 ? Math.min(1, (-25 - s) / 280) * (params.massifHeight * (openWorld ? 0.45 : 0.78)) : 0;
      const farHorizonAmphitheater =
        !endless && s > trackLen + 260
          ? Math.pow(Math.min(1, (s - (trackLen + 260)) / 1050), 1.35) * (params.massifHeight * 0.75 + ridge * params.massifHeight * 0.85)
          : 0;

      let y = baseTrackY - (openWorld ? 36 : 22) + lateralClear * (flankLift * (0.45 + ridge * 1.1) + startBackPeak * (0.5 + ridge) + farHorizonAmphitheater);

      // Push vertices strictly under the playable surface so zero z-fighting ever occurs!
      if (inCorridorS && absU < (openWorld ? 225 : 46)) {
        const edgeSample = sampleTerrain(params, x, clampedS, undefined, endless, trackLen, openWorld && !params.openWorld);
        y = Math.min(y, edgeSample.y - 8.0);
      }

      positions[vi * 3 + 0] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = -s;
      vi++;
    }
  }

  const stride = segsX + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new ShaderMaterial({
    vertexShader: MASSIF_VERT,
    fragmentShader: MASSIF_FRAG,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uFogColor: { value: fogColor.clone() },
      uRockTint: { value: new Color(params.theme.rockTint) },
      uSnowTint: { value: new Color(params.theme.groundTint) },
      uLavaGlow: { value: params.theme.lavaGlow },
      uSeason: { value: seasonVal },
      uNight: { value: nightVal },
    },
    fog: false,
  });

  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
