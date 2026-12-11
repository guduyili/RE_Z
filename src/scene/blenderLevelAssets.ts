import { Light, Mesh, SkinnedMesh, Texture, TextureLoader } from 'three';
import type { BufferGeometry, Material, Object3D, WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { readLightmapReference } from '../schemas/blenderLevel';
import { applyLightmapUv1, parseBlenderLevel } from './levelParser';

export interface BlenderLevelOptions {
  glbUrl: string;
  lightMapUrl?: string;
  ktx2TranscoderPath?: string;
}

function disposeLevel(scenes: readonly Object3D[], lightMap?: Texture): void {
  const geometry = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  const bitmaps = new Set<ImageBitmap>();
  if (lightMap) textures.add(lightMap);
  for (const scene of scenes) {
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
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
  for (const texture of textures) {
    const image: unknown = texture.source.data;
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) bitmaps.add(image);
    texture.dispose();
  }
  for (const bitmap of bitmaps) bitmap.close();
}

async function loadLevelLightmap(options: BlenderLevelOptions, gltf: GLTF, ktx2?: KTX2Loader) {
  const metadata: unknown = gltf.scene.userData.lightMap;
  const reference = readLightmapReference(options.lightMapUrl === undefined ? metadata : { url: options.lightMapUrl });
  if (!reference) return undefined;
  const base = new URL(options.glbUrl, document.baseURI);
  const url = new URL(reference.url, base);
  const compressed = url.pathname.toLowerCase().endsWith('.ktx2');
  if (compressed && !ktx2) {
    throw new Error(`Rule[GLB_KTX2_TRANSCODER] ${url.pathname} 需要配置 ktx2TranscoderPath`);
  }
  const texture = await (compressed && ktx2 ? ktx2 : new TextureLoader()).loadAsync(url.href);
  texture.flipY = false;
  return { texture, intensity: reference.intensity };
}

function prepareRenderScene(root: Object3D): void {
  root.traverse((node) => {
    if (node instanceof Light) {
      // Blender lights are spatial markers. The game rig owns the active lights.
      node.castShadow = false;
      node.visible = false;
    }
    if (node instanceof Mesh && node.visible) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
    if (node instanceof SkinnedMesh) node.frustumCulled = false;
  });
}

export async function loadBlenderLevel(options: BlenderLevelOptions, renderer?: WebGLRenderer) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const ktx2 = options.ktx2TranscoderPath ? new KTX2Loader().setTranscoderPath(options.ktx2TranscoderPath) : undefined;
  let gltf: GLTF | undefined;
  let lightMap: Texture | undefined;
  try {
    if (ktx2) {
      if (!renderer) throw new Error('Rule[GLB_KTX2_RENDERER] KTX2 解码需要可用的 WebGLRenderer');
      loader.setKTX2Loader(ktx2.detectSupport(renderer));
    }
    gltf = await loader.loadAsync(options.glbUrl);
    const root = gltf.scene;
    const parsed = parseBlenderLevel(root);
    if (parsed.colliders.length === 0) {
      throw new Error('Rule[GLB_STATIC_COLLIDERS] 碰撞体数量为 0，需要至少一个 COL_* 网格');
    }
    prepareRenderScene(root);
    const lightmap = await loadLevelLightmap(options, gltf, ktx2);
    if (lightmap) {
      lightMap = lightmap.texture;
      applyLightmapUv1(root, lightMap, lightmap.intensity);
    }
    const scenes = gltf.scenes;
    return { root, parsed, dispose: () => disposeLevel(scenes, lightMap) };
  } catch (error) {
    disposeLevel(gltf?.scenes ?? [], lightMap);
    throw error;
  } finally {
    ktx2?.dispose();
  }
}
