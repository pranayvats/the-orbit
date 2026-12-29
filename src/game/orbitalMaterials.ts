import * as THREE from 'three';
import type { GraphicsTier } from './graphics';

type Surface = 'ceramic' | 'metal' | 'foil' | 'solar' | 'heatshield';

export function markSurface(material: THREE.MeshStandardMaterial, surface: Surface) {
  material.userData.orbitalSurface = surface;
}

/** Deterministic, tileable material channels; no remote assets or image decoding. */
export function createSurfaceData(surface: Surface, size = 128): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const tau = 2 * Math.PI;
  const hash = (x: number, y: number) => {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const clamp = (n: number) => Math.round(Math.max(0, Math.min(255, n)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const grain = hash(x, y) - 0.5;
      const seam = (n: number, count: number) => Math.min(n * count % 1, 1 - n * count % 1) < 0.045 ? 1 : 0;
      const panels = Math.max(seam(u, 8), seam(v, 4));
      const staggered = Math.max(seam(u + (Math.floor(v * 12) % 2) / 24, 12), seam(v, 12));
      let height = 128, roughness = 225;
      if (surface === 'ceramic') {
        height += grain * 18 - panels * 30;
        roughness = 228 + grain * 20 + panels * 24;
      } else if (surface === 'metal') {
        height += Math.sin(tau * (u * 26 + 0.13 * Math.sin(v * tau * 3))) * 8 + grain * 16;
        roughness = 212 + grain * 31;
      } else if (surface === 'foil') {
        const wrinkle = Math.sin(tau * (u * 7 + 0.6 * Math.sin(v * tau * 3))) * Math.cos(v * tau * 9);
        height += wrinkle * 45 + grain * 10;
        roughness = 200 + Math.abs(wrinkle) * 43 + grain * 12;
      } else if (surface === 'solar') {
        const cells = Math.max(seam(u, 12), seam(v, 24));
        height += grain * 4 - cells * 18;
        roughness = 184 + cells * 60 + grain * 10;
      } else {
        height += grain * 30 - staggered * 43;
        roughness = 235 + staggered * 13 + grain * 12;
      }
      const offset = (y * size + x) * 4;
      pixels[offset] = clamp(height);
      pixels[offset + 1] = clamp(roughness);
      pixels[offset + 2] = 255;
      pixels[offset + 3] = 255;
    }
  }
  return pixels;
}

type MaterialEntry = {
  material: THREE.MeshStandardMaterial;
  surface: Surface;
  bumpMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  bumpScale: number;
};

/** Shared, lazy textures for the two ships and ISS. No additional render pass. */
export class OrbitalMaterialDetail {
  private entries: MaterialEntry[] = [];
  private textures = new Map<Surface, THREE.DataTexture>();
  private details: THREE.Object3D[] = [];
  private enabled = false;

  constructor(roots: THREE.Object3D[], private anisotropy: number) {
    const seen = new Set<THREE.Material>();
    for (const root of roots) root.traverse(object => {
      if (object.userData.orbitalDetail) this.details.push(object);
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) continue;
        seen.add(material);
        const surface = material.userData.orbitalSurface as Surface | undefined;
        if (surface) this.entries.push({
          material, surface, bumpMap: material.bumpMap, roughnessMap: material.roughnessMap, bumpScale: material.bumpScale,
        });
      }
    });
    this.details.forEach(detail => { detail.visible = false; });
  }

  setTier(tier: GraphicsTier) {
    const enabled = tier === 'high' || tier === 'ultra';
    const changed = this.enabled !== enabled;
    this.enabled = enabled;
    this.details.forEach(detail => { detail.visible = enabled; });
    for (const entry of this.entries) {
      const { material, surface } = entry;
      if (enabled) {
        let texture = this.textures.get(surface);
        if (!texture) {
          texture = new THREE.DataTexture(createSurfaceData(surface), 128, 128);
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.magFilter = THREE.LinearFilter;
          texture.minFilter = THREE.LinearMipmapLinearFilter;
          texture.generateMipmaps = true;
          texture.anisotropy = Math.min(4, this.anisotropy);
          texture.needsUpdate = true;
          this.textures.set(surface, texture);
        }
        material.bumpMap = material.roughnessMap = texture;
        material.bumpScale = (surface === 'foil' ? 0.022 : surface === 'heatshield' ? 0.014 : 0.008) * (tier === 'ultra' ? 1 : 0.6);
      } else {
        material.bumpMap = entry.bumpMap;
        material.roughnessMap = entry.roughnessMap;
        material.bumpScale = entry.bumpScale;
      }
      if (changed) material.needsUpdate = true;
    }
  }

  dispose() {
    this.textures.forEach(texture => texture.dispose());
    this.textures.clear();
  }
}

/** Orbital HDR environment, used only for reflections in High and Ultra.
 * The existing background and real directional sunlight are not replaced. */
export function createOrbitalEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const width = 256, height = 128;
  const data = new Uint16Array(width * height * 4);
  const sun = new THREE.Vector3(560, 340, 420).normalize();
  const earth = new THREE.Vector3(0, -274, 70).normalize();
  const direction = new THREE.Vector3();
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      direction.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
      const disc = THREE.MathUtils.smoothstep(direction.dot(earth), 0.58, 0.63);
      const lit = 0.12 + 0.88 * THREE.MathUtils.smoothstep(direction.dot(sun), -0.25, 0.6);
      const glare = Math.pow(Math.max(0, direction.dot(sun)), 900) * 12;
      const offset = (y * width + x) * 4;
      data[offset] = THREE.DataUtils.toHalfFloat(0.016 + disc * lit * 0.48 + glare);
      data[offset + 1] = THREE.DataUtils.toHalfFloat(0.018 + disc * lit * 0.71 + glare * 0.94);
      data[offset + 2] = THREE.DataUtils.toHalfFloat(0.025 + disc * lit * 1.03 + glare * 0.82);
      data[offset + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    return pmrem.fromEquirectangular(texture);
  } finally {
    texture.dispose();
    pmrem.dispose();
  }
}
