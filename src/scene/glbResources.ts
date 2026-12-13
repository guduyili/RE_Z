import { Light, Mesh, SkinnedMesh, Texture } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';

export function prepareRenderScene(root: Object3D): void {
  const lights: Light[] = [];
  root.traverse((node) => {
    if (node instanceof Light) lights.push(node);
    if (node instanceof SkinnedMesh) node.frustumCulled = false;
  });
  for (const light of lights) light.removeFromParent();
}

export function disposeGlbResources(scenes: readonly Object3D[], lightMap?: Texture): void {
  const geometry = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  if (lightMap) textures.add(lightMap);
  for (const scene of scenes) {
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      if (object instanceof SkinnedMesh) object.skeleton.dispose();
      geometry.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    });
  }
  for (const material of materials) {
    for (const value of Object.values(material) as unknown[]) {
      if (value instanceof Texture) textures.add(value);
    }
    material.dispose();
  }
  for (const meshGeometry of geometry) meshGeometry.dispose();
  disposeTextures(textures);
}

function disposeTextures(textures: Set<Texture>): void {
  const bitmaps = new Set<ImageBitmap>();
  for (const texture of textures) {
    const image: unknown = texture.source.data;
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) bitmaps.add(image);
    texture.dispose();
  }
  for (const bitmap of bitmaps) bitmap.close();
}
