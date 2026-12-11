import { AnimationMixer, Group, Light, LoopOnce, LoopRepeat, Mesh, MeshStandardMaterial, SkinnedMesh } from 'three';
import type { AnimationAction, AnimationClip, Material, Object3D, Skeleton } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ZombieId } from '../config/zombies';
import type { ZombieState } from '../engine/zombieCombat';
import { optionalLevelAsset } from '../schemas/blenderLevel';
import { attachZombieHitZones, cloneSkinnedZombie } from './zombieRig';

export const resolveZombieGlbUrl = optionalLevelAsset;

const clipAliases: Record<ZombieState, RegExp> = {
  IDLE: /\b(idle|standing|breathing)\b/,
  PLAY_DEAD: /\b(play dead|playing dead|lie down|lying|prone|sleep(?:ing)?)\b/,
  RISING: /\b(ris(?:e|ing)|get(?:ting)? up|stand(?:ing)? up)\b/,
  CHASE: /\b(chas(?:e|ing)|walk(?:ing)?|run(?:ning)?|shuffl(?:e|ing)|crawl(?:ing)?)\b/,
  HIT_STAGGER: /\b(hit|stagger|recoil|react(?:ion)?|flinch(?:ing)?)\b/,
  KNEEL: /\b(kneel(?:ing)?|crouch(?:ing)?|on knees)\b/,
  ATTACK: /\b(attack(?:ing)?|bit(?:e|ing)|swip(?:e|ing)|scratch(?:ing)?|punch(?:ing)?)\b/,
  DEAD: /\b(death|dead|dying|die|fall(?:ing)?(?: down)?)\b/,
};

const zombieStates = Object.keys(clipAliases) as ZombieState[];
const singlePlay = new Set<ZombieState>(['DEAD', 'RISING', 'HIT_STAGGER', 'ATTACK']);

function normalizedClipName(name: string): string {
  return name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z\d]+/g, ' ').trim();
}

export function resolveZombieClipMap(clips: readonly AnimationClip[]): Partial<Record<ZombieState, AnimationClip>> {
  if (clips.length === 0) return {};
  const candidates = clips.map((clip) => ({ clip, name: normalizedClipName(clip.name) }));
  const matches: Partial<Record<ZombieState, AnimationClip>> = {};
  const used = new Set(candidates.filter(({ name }) => clipAliases.PLAY_DEAD.test(name)).map(({ clip }) => clip));
  for (const state of zombieStates) {
    const exact = candidates.find(({ name }) => name === normalizedClipName(state));
    const match = exact ?? candidates.find(({ name, clip }) => clipAliases[state].test(name)
      && (state !== 'DEAD' || !used.has(clip)));
    if (match) matches[state] = match.clip;
  }

  const idle = matches.IDLE ?? matches.CHASE ?? clips[0];
  return {
    IDLE: idle, PLAY_DEAD: idle, RISING: idle, CHASE: idle, HIT_STAGGER: idle,
    KNEEL: idle, ATTACK: idle, DEAD: matches.PLAY_DEAD ?? idle, ...matches,
  };
}

function createActions(mixer: AnimationMixer, clips: readonly AnimationClip[]) {
  const mapping = resolveZombieClipMap(clips);
  const actions = new Map<ZombieState, AnimationAction>();
  const used = new Set<AnimationClip>();
  // Reserve original clips for the most specific state. Fallback states get independent actions.
  const states = [...zombieStates].sort((a, b) => {
    const priority = (state: ZombieState) => {
      const clip = mapping[state];
      return Number(Boolean(clip && clipAliases[state].test(normalizedClipName(clip.name))));
    };
    return priority(b) - priority(a);
  });
  for (const state of states) {
    const clip = mapping[state];
    if (!clip) continue;
    const action = mixer.clipAction(used.has(clip) ? clip.clone() : clip);
    used.add(clip);
    const once = singlePlay.has(state);
    action.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = once;
    actions.set(state, action);
  }
  return actions;
}

function prepareModel(root: Object3D) {
  const materialClones = new Map<Material, Material>();
  const hitMaterials: MeshStandardMaterial[] = [];
  const skeletons = new Set<Skeleton>();
  const lights: Light[] = [];
  const cloneMaterial = (source: Material) => {
    const existing = materialClones.get(source);
    if (existing) return existing;
    const copy = source.clone();
    materialClones.set(source, copy);
    if (copy instanceof MeshStandardMaterial) hitMaterials.push(copy);
    return copy;
  };
  root.traverse((object) => {
    if (object instanceof Light) lights.push(object);
    if (!(object instanceof Mesh)) return;
    object.material = Array.isArray(object.material) ? object.material.map(cloneMaterial) : cloneMaterial(object.material);
    object.castShadow = true;
    object.receiveShadow = true;
    if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
  });
  for (const light of lights) light.removeFromParent();
  return {
    hitMaterials,
    dispose() {
      for (const material of materialClones.values()) material.dispose();
      for (const skeleton of skeletons) skeleton.dispose();
    },
  };
}

export function createZombieModelInstance(sourceScene: Object3D, clips: readonly AnimationClip[], zombieId: ZombieId) {
  const root = new Group();
  root.name = zombieId;
  root.add(cloneSkinnedZombie(sourceScene));
  const model = prepareModel(root);
  const hitZones = attachZombieHitZones(root, zombieId);
  const mixer = new AnimationMixer(root);
  const actions = createActions(mixer, clips);
  const fading = new Map<AnimationAction, number>();
  const fadeSec = 0.18;
  let active: AnimationAction | undefined;
  let disposed = false;
  return {
    root, mixer, hitZoneCount: hitZones.length,
    syncState(state: ZombieState, delta: number) {
      if (disposed) return;
      const next = actions.get(state);
      if (next && next !== active) {
        next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play();
        fading.delete(next);
        if (active) {
          active.crossFadeTo(next, fadeSec, true);
          fading.set(active, mixer.time + fadeSec);
        }
        active = next;
      }
      mixer.update(delta);
      for (const [action, end] of fading) {
        if (mixer.time < end) continue;
        action.stop();
        fading.delete(action);
      }
    },
    collectHitMaterials: (): readonly MeshStandardMaterial[] => model.hitMaterials,
    dispose() {
      if (disposed) return;
      disposed = true;
      fading.clear();
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      for (const box of hitZones) {
        box.geometry.dispose();
        box.material.dispose();
      }
      model.dispose();
    },
  };
}

interface ZombieTemplate {
  scene: Object3D;
  animations: readonly AnimationClip[];
}

const templates = new Map<string, Promise<ZombieTemplate>>();

export function loadZombieGlbTemplate(url: string): Promise<ZombieTemplate> {
  const cached = templates.get(url);
  if (cached) return cached;
  const pending = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
    .then(({ scene, animations }) => ({ scene, animations }))
    .catch((error: unknown) => {
      console.warn('丧尸 GLB 加载失败，继续使用白盒模型', url, error);
      throw error;
    });
  templates.set(url, pending);
  return pending;
}
