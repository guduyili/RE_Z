import { AnimationMixer, Bone, Box3, LoopOnce, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 } from 'three';
import type { AnimationAction, AnimationClip, WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { optionalLevelAsset } from '../schemas/blenderLevel';
import { disposeGlbResources, prepareRenderScene } from './glbResources';

export type PlayerState = 'IDLE' | 'WALK' | 'SPRINT' | 'AIM_IDLE' | 'AIM_WALK' | 'SHOVE' | 'HURT';

function nodeName(node: Object3D): string {
  const name: unknown = node.userData.name;
  return typeof name === 'string' ? name : node.name;
}

function safeClone(source: Object3D): Object3D {
  const root = SkeletonUtils.clone(source);
  prepareRenderScene(root);
  return root;
}

function releaseSkeletons(root: Object3D): void {
  root.traverse((node) => {
    if (node instanceof SkinnedMesh) node.skeleton.dispose();
  });
}

function matchPlayerClips(clips: readonly AnimationClip[]) {
  const candidates = clips.map((clip) => {
    const name = clip.name.toLowerCase().replace(/[^a-z]/g, '');
    return { clip, name, aiming: /aim|rifle|pistol|gun/.test(name) };
  });
  const find = (pattern: RegExp, aiming?: boolean) => candidates.find((item) =>
    (aiming === undefined || item.aiming === aiming) && pattern.test(item.name))?.clip;
  const walking = /walk|strafe|locomotion/;
  const resting = /idle|breath|standstill/;
  return {
    idle: find(resting, false) ?? find(resting),
    walk: find(walking, false) ?? find(walking),
    sprint: find(/sprint|run|jog/),
    aimIdle: find(/idle|stand|breath/, true) ?? find(/^(?:mixamocom)?aim(?:ing)?$/, true),
    aimWalk: find(/walk|strafe|move/, true),
    shove: find(/shove|shoving|push|melee|bash/),
    hurt: find(/hurt|hit|flinch|damage|stagger|impact/),
  };
}

export function resolvePlayerClipMap(clips: readonly AnimationClip[]): Partial<Record<PlayerState, AnimationClip>> {
  if (!clips.length) return {};
  const matched = matchPlayerClips(clips);
  const idle = matched.idle ?? matched.walk ?? clips[0];
  const walk = matched.walk ?? idle;
  return {
    IDLE: idle, WALK: walk, SPRINT: matched.sprint ?? walk,
    AIM_IDLE: matched.aimIdle ?? idle, AIM_WALK: matched.aimWalk ?? walk,
    SHOVE: matched.shove ?? idle, HURT: matched.hurt ?? idle,
  };
}

export function findRightHandAnchor(root: Object3D): Object3D | undefined {
  let hand: Object3D | undefined;
  root.traverse((node) => {
    const name = nodeName(node).toLowerCase().replace(/[^a-z]/g, '');
    if (/(righthand|handr)$/.test(name) && (!hand || node instanceof Bone)) hand = node;
  });
  return hand;
}

export function createPlayerModelInstance(sourceScene: Object3D, clips: readonly AnimationClip[]) {
  const root = safeClone(sourceScene);
  const mixer = new AnimationMixer(root);
  const mapping = resolvePlayerClipMap(clips);
  let active: AnimationAction | undefined;
  let disposed = false;
  return {
    root, mixer, handAnchor: findRightHandAnchor(root),
    syncState(state: PlayerState, delta: number) {
      if (disposed) return;
      const clip = mapping[state];
      const next = clip && mixer.clipAction(clip);
      if (next && next !== active) {
        if ((state === 'SHOVE' || state === 'HURT') && clip !== mapping.IDLE) {
          next.setLoop(LoopOnce, 1).clampWhenFinished = true;
        }
        next.reset().setEffectiveWeight(1).play();
        active?.crossFadeTo(next, 0.16, false);
        active = next;
      }
      mixer.update(delta);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      releaseSkeletons(root);
    },
  };
}

function localBounds(root: Object3D): Box3 {
  const bounds = new Box3();
  const part = new Box3();
  const transform = new Matrix4();
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const geometry = node.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox) return;
    transform.multiplyMatrices(inverse, node.matrixWorld);
    bounds.union(part.copy(geometry.boundingBox).applyMatrix4(transform));
  });
  return bounds;
}

export function resolveWeaponMuzzleAnchor(root: Object3D): Object3D {
  let existing: Object3D | undefined;
  root.traverse((node) => {
    if (!existing && /^(muzzle|muzzlepoint)$/i.test(nodeName(node))) existing = node;
  });
  if (existing) return existing;
  const bounds = localBounds(root);
  const muzzle = new Object3D();
  muzzle.name = 'muzzle';
  if (!bounds.isEmpty()) {
    bounds.getCenter(muzzle.position);
    muzzle.position.z = bounds.min.z;
  }
  root.add(muzzle);
  return muzzle;
}

export function createWeaponInstance(source: Object3D) {
  const group = safeClone(source);
  return { group, muzzle: resolveWeaponMuzzleAnchor(group), dispose: () => releaseSkeletons(group) };
}

const propName = /^(PROP|LOOT|DOC|DRAWER_DA)_.+/;

function cloneProp(node: Object3D): Object3D {
  const template = safeClone(node);
  const nested: Object3D[] = [];
  template.traverse((child) => {
    if (child !== template && propName.test(nodeName(child))) nested.push(child);
  });
  for (const child of nested) child.removeFromParent();
  template.position.set(0, 0, 0);
  return template;
}

export function extractPropTemplates(root: Object3D): Map<string, Object3D> {
  const templates = new Map<string, Object3D>();
  root.traverse((node) => {
    const id = nodeName(node);
    if (!propName.test(id) || templates.has(id)) return;
    const template = cloneProp(node);
    const bounds = new Box3().setFromObject(template);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new Vector3());
    const large = id.startsWith('PROP_') && Math.max(size.x, size.y, size.z) >= 1.5;
    template.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.castShadow = large;
      part.receiveShadow = true;
    });
    templates.set(id, template);
  });
  return templates;
}

export function createPropCollection(source: Object3D) {
  const templates = extractPropTemplates(source);
  return { templates, dispose: () => templates.forEach(releaseSkeletons) };
}

export type AssetBuilder<T> = (scene: Object3D, animations: readonly AnimationClip[]) => T;

export async function loadOptionalGlb<T extends { dispose(): void }>(
  value: unknown, build: AssetBuilder<T>, renderer?: WebGLRenderer, transcoder?: string,
) {
  const url = optionalLevelAsset(value);
  if (!url) return;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const ktx = renderer && transcoder ? new KTX2Loader().setTranscoderPath(transcoder).detectSupport(renderer) : undefined;
  if (ktx) loader.setKTX2Loader(ktx);
  const gltf = await loader.loadAsync(url).finally(() => ktx?.dispose());
  try {
    prepareRenderScene(gltf.scene);
    if (!gltf.scene.getObjectByProperty('isMesh', true)) {
      throw new Error(`Rule[GLB_MESH] ${url} 可用网格数为 0，请导出包含 Mesh 的场景`);
    }
    const instance = build(gltf.scene, gltf.animations);
    return {
      instance,
      dispose() {
        instance.dispose();
        disposeGlbResources(gltf.scenes);
      },
    };
  } catch (error) {
    disposeGlbResources(gltf.scenes);
    throw error;
  }
}
