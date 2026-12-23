/**
 * Loads real CC0 Quaternius snow-covered alpine pines & boulders (`pine_snow_1.glb`,
 * `pine_snow_2.glb`, `rock_snow_1.glb`) and normalizes their baked meshes so they can
 * be rendered efficiently via InstancedMesh across the entire 720m couloir.
 */

import {
  Box3,
  BufferGeometry,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three';
import { loadGlbAsset } from './glbCharacter.ts';

export interface InstancedPart {
  geometry: BufferGeometry;
  material: Material;
}

export interface NormalizedAsset {
  parts: InstancedPart[];
}

function extractNormalizedParts(root: Object3D, targetHeight: number): NormalizedAsset {
  root.updateMatrixWorld(true);
  const rawBox = new Box3().setFromObject(root);
  const rawSize = new Vector3();
  const rawCenter = new Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const scale = rawSize.y > 0.0001 ? targetHeight / rawSize.y : 1.0;
  const normMatrix = new Matrix4()
    .makeTranslation(-rawCenter.x, -rawBox.min.y, -rawCenter.z)
    .premultiply(new Matrix4().makeScale(scale, scale, scale));

  const parts: InstancedPart[] = [];
  root.traverse((obj) => {
    if (!(obj as Mesh).isMesh) return;
    const mesh = obj as Mesh;
    const geo = mesh.geometry.clone();
    // Bake node transform AND normalization scale directly into vertex positions!
    const baked = new Matrix4().multiplyMatrices(normMatrix, mesh.matrixWorld);
    geo.applyMatrix4(baked);
    geo.computeVertexNormals();

    const srcMat = mesh.material as MeshStandardMaterial;
    const mat = srcMat.clone();
    if (mat.isMeshStandardMaterial) {
      const nm = (mat.name || '').toLowerCase();
      if (nm.includes('snow')) {
        mat.color.set('#dfe8f2');
        mat.roughness = 0.72;
      } else if (nm.includes('rock')) {
        mat.color.set('#4c5460');
        mat.roughness = 0.92;
      } else if (nm.includes('green')) {
        mat.color.set('#1a332b');
        mat.roughness = 0.88;
      } else if (nm.includes('wood')) {
        mat.color.set('#3d2c20');
        mat.roughness = 0.94;
      }
      mat.envMapIntensity = 0.9;
    }
    parts.push({ geometry: geo, material: mat });
  });

  return { parts };
}

export interface AlpineEnvAssets {
  pine1: NormalizedAsset;
  pine2: NormalizedAsset;
  rock1: NormalizedAsset;
}

export async function loadAlpineEnvAssets(): Promise<AlpineEnvAssets> {
  const [p1, p2, r1] = await Promise.all([
    loadGlbAsset('./assets/models/pine_snow_1.glb'),
    loadGlbAsset('./assets/models/pine_snow_2.glb'),
    loadGlbAsset('./assets/models/rock_snow_1.glb'),
  ]);
  return {
    pine1: extractNormalizedParts(p1.scene, 7.2),
    pine2: extractNormalizedParts(p2.scene, 7.6),
    rock1: extractNormalizedParts(r1.scene, 2.0),
  };
}

export function buildInstancedAssetGroup(
  asset: NormalizedAsset,
  matrices: Matrix4[],
): Group {
  const grp = new Group();
  if (matrices.length === 0) return grp;
  for (const part of asset.parts) {
    const inst = new InstancedMesh(part.geometry, part.material, matrices.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    grp.add(inst);
  }
  return grp;
}
