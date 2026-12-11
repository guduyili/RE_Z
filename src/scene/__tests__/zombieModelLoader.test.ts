import {
  AnimationClip, Bone, Box3, BoxGeometry, Group, LoopOnce, Mesh, MeshStandardMaterial,
  NumberKeyframeTrack, Skeleton, SkinnedMesh, Vector3,
} from 'three';
import { expect, it, vi } from 'vitest';
import { createZombieModelInstance, loadZombieGlbTemplate, resolveZombieClipMap, resolveZombieGlbUrl } from '../zombieModelLoader';

function clip(name: string, pose = 0): AnimationClip {
  return new AnimationClip(name, 1, [new NumberKeyframeTrack('mixamorigHead.position[x]', [0, 1], [pose, pose])]);
}

function skinnedTemplate() {
  const scene = new Group();
  scene.scale.setScalar(0.01);
  const mesh = new SkinnedMesh(new BoxGeometry(), new MeshStandardMaterial());
  const head = new Bone();
  head.name = 'mixamorigHead';
  mesh.add(head);
  scene.add(mesh);
  mesh.bind(new Skeleton([head]));
  return { scene, mesh, head };
}

it('matches case-folded Mixamo names and falls back to idle for missing states', () => {
  const [idle, chase, hit, attack, rising, kneel, dead] = [
    clip('mixamo.com|Zombie Idle'), clip('Zombie_Walking'), clip('HIT Reaction'),
    clip('Zombie Attack'), clip('Getting Up'), clip('Kneeling'), clip('Zombie Dying'),
  ] as const;
  expect(resolveZombieClipMap([idle, chase, hit, attack, rising, kneel, dead])).toMatchObject({
    IDLE: idle, CHASE: chase, HIT_STAGGER: hit, ATTACK: attack, RISING: rising, KNEEL: kneel, DEAD: dead, PLAY_DEAD: idle,
  });
  expect(resolveZombieClipMap([])).toEqual({});
});

it('treats empty environment values as absent', () => {
  expect(resolveZombieGlbUrl(undefined)).toBeUndefined();
  expect(resolveZombieGlbUrl('  ')).toBeUndefined();
  expect(resolveZombieGlbUrl(' /models/zombie.glb ')).toBe('/models/zombie.glb');
});

it('clones independent skeletons and compensates 0.01 scale for raycast hitboxes', () => {
  const { scene, mesh, head } = skinnedTemplate();
  const a = createZombieModelInstance(scene, [], 'zombie_a');
  const b = createZombieModelInstance(scene, [], 'zombie_b');
  const cloned = a.root.getObjectByProperty('isSkinnedMesh', true);
  expect(cloned).toBeInstanceOf(SkinnedMesh);
  if (!(cloned instanceof SkinnedMesh)) throw new Error('找不到蒙皮克隆');
  const bone = cloned.skeleton.bones[0];
  expect(bone).toBe(a.root.getObjectByName(head.name));
  expect(bone).not.toBe(head);
  expect(bone).not.toBe(b.root.getObjectByName(head.name));
  expect(cloned.frustumCulled).toBe(false);
  const hitbox = bone?.children.find((child) => child instanceof Mesh);
  if (!hitbox) throw new Error('找不到头部受击盒');
  const size = new Box3().setFromObject(hitbox).getSize(new Vector3());
  expect(size.toArray()).toEqual([expect.closeTo(0.28), expect.closeTo(0.31), expect.closeTo(0.28)]);
  expect(hitbox.userData).toMatchObject({ hitZone: 'head', zombieId: 'zombie_a' });
  expect(a.collectHitMaterials()[0]).not.toBe(mesh.material);
  expect(a.collectHitMaterials()[0]).not.toBe(b.collectHitMaterials()[0]);
  a.dispose();
  b.dispose();
});

it('crossfades animation, clamps one-shots, and releases only instance-owned resources', () => {
  const { scene, mesh } = skinnedTemplate();
  const idle = clip('Idle');
  const chase = clip('Chase', 10);
  const dead = clip('Dead', 20);
  const model = createZombieModelInstance(scene, [idle, chase, dead], 'zombie_a');
  const head = model.root.getObjectByName('mixamorigHead');
  if (!head) throw new Error('找不到动画骨骼');
  model.syncState('IDLE', 0.1);
  model.syncState('CHASE', 0.09);
  expect(head.position.x).toBeCloseTo(5);
  model.syncState('CHASE', 0.15);
  expect(head.position.x).toBeCloseTo(10);
  model.syncState('DEAD', 1.1);
  const action = model.mixer.existingAction(dead);
  expect(action?.loop).toBe(LoopOnce);
  expect(action?.clampWhenFinished).toBe(true);
  expect(head.position.x).toBeCloseTo(20);

  const material = model.collectHitMaterials()[0];
  if (!material) throw new Error('未找到受击闪烁材质');
  const dispose = vi.spyOn(material, 'dispose');
  const templateDispose = vi.spyOn(mesh.geometry, 'dispose');
  model.dispose();
  model.dispose();
  expect(model.mixer.existingAction(dead)).toBeNull();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(templateDispose).not.toHaveBeenCalled();
});

it('shares the loaded template promise and scene across concurrent requests for one URL', async () => {
  vi.stubGlobal('ProgressEvent', class extends Event {});
  try {
    const definition = JSON.stringify({
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Fixture' }],
    });
    const url = `data:application/json,${encodeURIComponent(definition)}`;
    const first = loadZombieGlbTemplate(url);
    expect(loadZombieGlbTemplate(url)).toBe(first);
    const template = await first;
    expect(template.scene.getObjectByName('Fixture')).toBeDefined();
    expect(await loadZombieGlbTemplate(url)).toBe(template);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps standard hit zones on Mixamo rigs exported with namespaced bone names', () => {
  const { scene, head } = skinnedTemplate();
  head.name = 'mixamorig1:Head';
  const model = createZombieModelInstance(scene, [], 'zombie_e');
  const clonedHead = model.root.getObjectByName(head.name);
  expect(clonedHead?.children[0]?.userData).toMatchObject({ hitZone: 'head', zombieId: 'zombie_e' });
  model.dispose();
});
