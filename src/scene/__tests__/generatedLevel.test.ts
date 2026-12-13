import { expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GENERATED_ASSETS } from '../../config/generatedAssets';
import { createZombieNavMesh } from '../../engine/navmesh';
import { importedNavigation, parseBlenderLevel } from '../levelParser';
import { extractPropTemplates } from '../characterAssetLoader';
import { PROPS } from '../../config/level';
import { disposeGlbResources } from '../glbResources';

const files = import.meta.glob<string>('../../../public/assets/*.glb', { query: '?url&inline', import: 'default' });

async function decode(path: string) {
  const load = files['../../../public' + path];
  if (!load) throw new Error(`Rule[ASSET] 缺少 ${path}，请重新生成资产`);
  const binary = await (await fetch(await load())).arrayBuffer();
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(binary, '');
}

it.runIf(GENERATED_ASSETS.level)('实际压缩资产只挂载一套碰撞，R04 禁入，电控门控制通行', async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
  const level = await decode('/assets/cold-storage-b2.glb');
  const props = await decode('/assets/props-pack.glb');
  try {
    const parsed = parseBlenderLevel(level.scene);
    expect(parsed.colliders).toHaveLength(100);
    expect(parsed.walkableMeshes).toHaveLength(1);
    expect(parsed.doors.DOOR_LATCH_R02?.yaw).toBeCloseTo(Math.PI / 2);
    expect([...extractPropTemplates(props.scene).keys()].sort()).toEqual(PROPS.map(p => p.id).sort());
    expect(Object.keys(parsed.zombieSpawns)).toHaveLength(5);
    expect(Object.keys(parsed.lights)).toHaveLength(6);
    expect(Object.keys(parsed.doors)).toHaveLength(4);
    expect(level.scene.userData.lightMap).toEqual({ url: 'cold-storage-b2-lightmap.png', intensity: 0.72 });
    const nav = await createZombieNavMesh(importedNavigation(parsed));
    try {
      const r05 = { x: 8.5, y: 0, z: -2.5 };
      const r06 = { x: 8.5, y: 0, z: -5.5 };
      const flags = { powerRestored: false, r02LatchUnlocked: false, r06ShortcutUnlocked: false };
      nav.syncDoors(flags);
      expect(nav.computePath(r05, r06)).toEqual([]);
      const hub = { x: 2, y: 0, z: -2 };
      expect(nav.computePath(hub, r06)).toEqual([]);
      nav.syncDoors({ ...flags, r06ShortcutUnlocked: true });
      expect(nav.computePath(hub, r06).length).toBeGreaterThan(1);
      const west = { x: -6.5, y: 0, z: -2.5 };
      const reception = { x: -4.3, y: 0, z: -2.5 };
      expect(nav.computePath(west, reception).some(p => p.z > 1)).toBe(true);
      nav.syncDoors({ ...flags, r02LatchUnlocked: true });
      const direct = nav.computePath(west, reception);
      expect(direct.length).toBeGreaterThan(1);
      expect(direct.every(p => Math.abs(p.z + 2.5) < 0.2)).toBe(true);
      nav.syncDoors({ ...flags, powerRestored: true });
      expect(nav.computePath(r05, r06).length).toBeGreaterThan(1);
      const corridor = { x: -11, y: 0, z: -5.7 };
      expect(nav.computePath(corridor, { x: -14, y: 0, z: -5.7 })).toEqual([]);
      expect(nav.computePath(corridor, { x: -6.5, y: 0, z: -5.7 }).length).toBeGreaterThan(1);
    } finally {
      nav.dispose();
    }
  } finally {
    disposeGlbResources([...level.scenes, ...props.scenes]);
    vi.unstubAllGlobals();
  }
});

import { Box3, SkinnedMesh, Vector3 } from 'three';
import type { Object3D } from 'three';
import { createPlayerModelInstance, resolvePlayerClipMap } from '../characterAssetLoader';
import { createZombieModelInstance, resolveZombieClipMap } from '../zombieModelLoader';
import { resolveAssets } from '../../config/assetUrls';

it('三种角色默认使用发布文件，逐个允许环境覆盖', () => {
  expect(resolveAssets({}, GENERATED_ASSETS)).toMatchObject({
    player: '/assets/player-chenyu.glb', zombie: '/assets/zombie-staff.glb', boss: '/assets/zombie-supervisor.glb',
  });
  expect(resolveAssets({ VITE_ZOMBIE_GLB_URL: ' a ', VITE_BOSS_GLB_URL: 'b', VITE_PLAYER_GLB_URL: 'c' },
    GENERATED_ASSETS)).toMatchObject({ zombie: 'a', boss: 'b', player: 'c' });
});

async function character(name: string) {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
  try {
    return await decode('/assets/' + name + '.glb');
  } finally {
    vi.unstubAllGlobals();
  }
}

function checkSkin(root: Object3D) {
  const skins = root.getObjectsByProperty('isSkinnedMesh', true);
  expect(skins).toHaveLength(1);
  const skin = skins[0];
  if (!(skin instanceof SkinnedMesh)) throw new Error('Rule[SKIN] 未找到 SkinnedMesh，应有一个蒙皮网格');
  expect(skin.frustumCulled).toBe(false);
  expect(Array.isArray(skin.material)).toBe(false);
  expect(skin.material).toMatchObject({ map: expect.anything(), roughnessMap: expect.anything() });
  expect(new Box3().setFromObject(skin, true).min.y).toBeCloseTo(0, 2);
  for (const [bone, y] of [['Head', 1.56], ['Spine1', 1.12], ['LeftLeg', 0.8], ['RightLeg', 0.8]] as const) {
    expect(skin.skeleton.getBoneByName('mixamorig' + bone)?.getWorldPosition(new Vector3()).y).toBeCloseTo(y, 2);
  }
}

it.each(['zombie-staff', 'zombie-supervisor'])('%s 独立受击材质、四个命中盒与八态动画', async (name) => {
  const gltf = await character(name);
  const model = createZombieModelInstance(gltf.scene, gltf.animations, 'zombie_a');
  try {
    checkSkin(model.root);
    expect(model.hitZoneCount).toBe(4);
    expect(model.collectHitMaterials()).toHaveLength(1);
    const sourceSkin = gltf.scene.getObjectByProperty('isSkinnedMesh', true);
    expect(sourceSkin).toBeInstanceOf(SkinnedMesh);
    expect(model.collectHitMaterials()[0]).not.toBe((sourceSkin as SkinnedMesh).material);
    const mapping = resolveZombieClipMap(gltf.animations);
    expect(new Set(Object.values(mapping)).size).toBe(8);
    const head = () => model.root.getObjectByName('mixamorigHead')?.getWorldPosition(new Vector3()).y;
    for (const state of ['IDLE', 'PLAY_DEAD', 'RISING', 'CHASE', 'HIT_STAGGER', 'ATTACK', 'KNEEL', 'DEAD'] as const) {
      for (let frame = 0; frame < 30; frame++) model.syncState(state, 0.05);
      expect(model.mixer.existingAction(mapping[state]!)?.time).toBeGreaterThanOrEqual(0);
      if (state === 'KNEEL') expect(head()).toBeLessThan(1.25);
      if (state === 'RISING') expect(head()).toBeGreaterThan(1.45);
      if (state === 'DEAD' || state === 'PLAY_DEAD') expect(head()).toBeLessThan(0.35);
    }
  } finally {
    model.dispose();
    disposeGlbResources(gltf.scenes);
  }
});

it('陈屿七态动画驱动右手，瞄准时挂点朝向 -Z', async () => {
  const gltf = await character('player-chenyu');
  const model = createPlayerModelInstance(gltf.scene, gltf.animations);
  try {
    checkSkin(model.root);
    const mapping = resolvePlayerClipMap(gltf.animations);
    expect(new Set(Object.values(mapping)).size).toBe(7);
    const heights = new Set<number>();
    for (const state of ['IDLE', 'WALK', 'SPRINT', 'AIM_IDLE', 'AIM_WALK', 'SHOVE', 'HURT'] as const) {
      model.syncState(state, 0.22);
      const hand = model.handAnchor!;
      heights.add(hand.getWorldPosition(new Vector3()).y);
      expect(model.mixer.existingAction(mapping[state]!)?.time).toBeGreaterThan(0);
      if (state.startsWith('AIM')) {
        expect(hand.getWorldDirection(new Vector3()).z).toBeGreaterThan(0.99);
        expect(hand.localToWorld(new Vector3(0, 0.087, -0.226)).z).toBeLessThan(-0.5);
      }
    }
    expect(heights.size).toBeGreaterThan(3);
  } finally {
    model.dispose();
    disposeGlbResources(gltf.scenes);
  }
});
