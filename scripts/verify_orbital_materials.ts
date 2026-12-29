import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSurfaceData, markSurface, OrbitalMaterialDetail } from '../src/game/orbitalMaterials';

const surfaces = ['ceramic', 'metal', 'foil', 'solar', 'heatshield'] as const;
const textures = surfaces.map(surface => createSurfaceData(surface));
for (let i = 0; i < surfaces.length; i++) {
  assert.equal(textures[i].length, 128 * 128 * 4);
  assert.deepEqual(textures[i], createSurfaceData(surfaces[i]));
  assert.ok(textures[i].some((value, index) => index % 4 === 0 && value !== textures[i][0]));
}
assert.equal(new Set(textures.map(data => Buffer.from(data).toString('base64'))).size, surfaces.length);

const originalMap = new THREE.Texture();
const material = new THREE.MeshStandardMaterial({ map: originalMap, bumpScale: 0.25 });
const second = new THREE.MeshStandardMaterial();
markSurface(material, 'ceramic');
markSurface(second, 'ceramic');
const unmarked = new THREE.MeshStandardMaterial();
const root = new THREE.Group();
const geometry = new THREE.BoxGeometry();
root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, second), new THREE.Mesh(geometry, unmarked));
const detail = new THREE.Group();
detail.userData.orbitalDetail = true;
root.add(detail);

const manager = new OrbitalMaterialDetail([root], 8);
manager.setTier('low');
assert.equal(material.bumpMap, null);
assert.equal(detail.visible, false);
manager.setTier('high');
const getBumpMap = () => material.bumpMap;
const sharedMap = getBumpMap();
assert.ok(sharedMap);
assert.equal(material.bumpMap, second.bumpMap);
assert.equal(material.map, originalMap);
assert.equal(unmarked.bumpMap, null);
assert.equal(detail.visible, true);
const highScale = material.bumpScale;
manager.setTier('ultra');
assert.ok(material.bumpScale > highScale);
assert.equal(material.bumpMap, sharedMap);
manager.setTier('medium');
assert.equal(material.bumpMap, null);
assert.equal(material.roughnessMap, null);
assert.equal(material.bumpScale, 0.25);
assert.equal(detail.visible, false);
manager.setTier('high');
assert.equal(material.bumpMap, sharedMap);
let disposed = 0;
sharedMap.addEventListener('dispose', () => disposed++);
manager.dispose();
assert.equal(disposed, 1);
geometry.dispose();
material.dispose();
second.dispose();
unmarked.dispose();
originalMap.dispose();
console.log('[PASS] Deterministic distinct PBR maps, shared GPU textures, baseline restoration, detail visibility and disposal');
