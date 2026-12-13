import { TextureLoader } from 'three';
import type { Texture, WebGLRenderer } from 'three';
import { disposeGlbResources, prepareRenderScene } from './glbResources';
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
    return { root, parsed, dispose: () => disposeGlbResources(scenes, lightMap) };
  } catch (error) {
    disposeGlbResources(gltf?.scenes ?? [], lightMap);
    throw error;
  } finally {
    ktx2?.dispose();
  }
}
