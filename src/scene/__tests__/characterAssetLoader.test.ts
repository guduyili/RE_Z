import {
  AnimationClip, Bone, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, NumberKeyframeTrack,
  PointLight, Skeleton, SkinnedMesh, Vector3,
} from 'three';
import { expect, it, vi } from 'vitest';
import {
  createPlayerModelInstance, createWeaponInstance, extractPropTemplates, findRightHandAnchor, loadOptionalGlb,
  resolvePlayerClipMap, resolveWeaponMuzzleAnchor,
} from '../characterAssetLoader';
import { createPlayerWorkwear } from '../playerWorkwear';
import { createWhiteboxZombieRig, batchZombieCostume } from '../zombieRig';

function clip(name: string, x = 0) {
  return new AnimationClip(name, 1, [new NumberKeyframeTrack('RightHand.position[x]', [0, 1], [x, x])]);
}

it('区分瞄准和普通动作，缺失时按静止或移动回退', () => {
  const idle = clip('mixamo.com|Breathing Idle');
  const walk = clip('wALKING');
  const sprint = clip('Fast Run');
  const aim = clip('Pistol_Aim_Idle');
  const aimWalk = clip('RifleAimWalking');
  const shove = clip('Standing Push');
  const hurt = clip('Hit Reaction');
  expect(resolvePlayerClipMap([aim, aimWalk, sprint, walk, idle, shove, hurt])).toEqual({
    IDLE: idle, WALK: walk, SPRINT: sprint, AIM_IDLE: aim, AIM_WALK: aimWalk, SHOVE: shove, HURT: hurt,
  });
  expect(resolvePlayerClipMap([walk, idle])).toMatchObject({
    AIM_IDLE: idle, AIM_WALK: walk, SPRINT: walk, SHOVE: idle, HURT: idle,
  });
  expect(resolvePlayerClipMap([])).toEqual({});
});

it.each(['mixamorigRightHand', 'mixamorig1:RightHand', 'RightHand', 'Hand_R'])('定位 %s，跳过手指', (name) => {
  const root = new Group();
  const hand = new Bone();
  hand.name = name;
  root.add(Object.assign(new Bone(), { name: 'mixamorigRightHandIndex1' }), hand);
  expect(findRightHandAnchor(root)).toBe(hand);
});

it('克隆独立骨架，移除内置灯，交叉淡化后只释放实例资源', () => {
  const source = new Group();
  const hand = new Bone();
  hand.name = 'RightHand';
  const mesh = new SkinnedMesh(new BoxGeometry());
  mesh.add(hand, new PointLight());
  mesh.bind(new Skeleton([hand]));
  source.add(mesh);
  const walk = clip('Walk', 10);
  const model = createPlayerModelInstance(source, [clip('Idle'), walk]);
  const clone = model.root.getObjectByProperty('isSkinnedMesh', true);
  if (!(clone instanceof SkinnedMesh)) throw new Error('克隆缺少 SkinnedMesh');
  expect(clone.frustumCulled).toBe(false);
  expect(clone.skeleton.bones[0]).toBe(model.handAnchor);
  expect(model.handAnchor).not.toBe(hand);
  expect(model.root.getObjectByProperty('isLight', true)).toBeUndefined();
  expect(source.getObjectByProperty('isLight', true)).toBeDefined();
  model.syncState('IDLE', 0.1);
  model.syncState('WALK', 0.06);
  expect(model.handAnchor?.position.x).toBeGreaterThan(0);
  expect(model.handAnchor?.position.x).toBeLessThan(10);
  model.syncState('WALK', 0.2);
  expect(model.handAnchor?.position.x).toBeCloseTo(10);
  expect(hand.position.x).toBe(0);
  const release = vi.spyOn(clone.skeleton, 'dispose');
  const shared = vi.spyOn(mesh.geometry, 'dispose');
  model.dispose();
  model.dispose();
  expect(release).toHaveBeenCalledTimes(1);
  expect(shared).not.toHaveBeenCalled();
  expect(model.mixer.existingAction(walk)).toBeNull();
});

it.each(['muzzle', 'MUZZLE', 'MuzzlePoint'])('优先使用已有 %s 空节点', (name) => {
  const root = new Mesh(new BoxGeometry());
  const point = new Group();
  point.name = name;
  root.add(point);
  expect(resolveWeaponMuzzleAnchor(root)).toBe(point);
});

it('特效锚点使用根局部包围盒，忽略父级旋转和缩放且不重复挂载', () => {
  const root = new Group();
  root.rotation.y = Math.PI / 4;
  root.scale.setScalar(2);
  const part = new Mesh(new BoxGeometry(2, 4, 6));
  part.position.set(2, 1, -4);
  root.add(part);
  const anchor = resolveWeaponMuzzleAnchor(root);
  expect(anchor.name).toBe('muzzle');
  expect(anchor.position.toArray()).toEqual([2, 1, -7]);
  expect(resolveWeaponMuzzleAnchor(root)).toBe(anchor);
});

it('按原名提取独立模板，忽略无关节点、大件临界值和小件阴影正确', () => {
  const root = new Group();
  for (const id of ['PROP_BIG', 'PROP_SMALL', 'LOOT_TEST', 'DOC_TEST', 'DRAWER_DA_R02', 'COL_SKIP']) {
    const mesh = new Mesh(new BoxGeometry(id === 'PROP_SMALL' ? 1.49 : 1.5, 1, 1));
    mesh.name = id;
    mesh.position.x = 10;
    mesh.add(new PointLight());
    if (id === 'PROP_BIG') mesh.userData.name = 'PROP_TABLE_R04';
    root.add(mesh);
  }
  const templates = extractPropTemplates(root);
  expect([...templates.keys()]).toEqual(['PROP_TABLE_R04', 'PROP_SMALL', 'LOOT_TEST', 'DOC_TEST', 'DRAWER_DA_R02']);
  for (const [id, node] of templates) {
    expect(node.parent).toBeNull();
    expect(node.position.x).toBe(0);
    expect(node.castShadow).toBe(id === 'PROP_TABLE_R04');
    expect(node.receiveShadow).toBe(true);
    expect(node.getObjectByProperty('isLight', true)).toBeUndefined();
  }
  expect(root.children[0]?.position.x).toBe(10);
});

it('主角工装以单批次顶点色合并，低于 600 个三角形', () => {
  const geometry = createPlayerWorkwear();
  expect(geometry.groups).toHaveLength(0);
  expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
  expect((geometry.index?.count ?? Infinity) / 3).toBeLessThan(600);
  geometry.dispose();
});

it.each([true, false])('丧尸外观分两批，保留四肢跟随和独立受击闪烁，主管 %s', (boss) => {
  const root = createWhiteboxZombieRig(boss);
  const batch = batchZombieCostume(root);
  batch.update();
  const visible: Mesh[] = [];
  root.traverseVisible((node) => { if (node instanceof Mesh) visible.push(node); });
  expect(visible).toHaveLength(2);
  const count = visible.reduce((sum, node) => sum + (node instanceof InstancedMesh ? node.count : 0), 0);
  expect(count).toBe(boss ? 17 : 14);
  const hips = root.getObjectByName('mixamorigHips');
  if (!hips) throw new Error('缺少髋关节');
  const heights = () => visible.map((node) => {
    const matrix = new Matrix4();
    if (node instanceof InstancedMesh) node.getMatrixAt(0, matrix);
    return new Vector3().setFromMatrixPosition(matrix).y;
  });
  const before = heights();
  hips.position.y += 0.2;
  batch.update();
  heights().forEach((y, index) => expect(y - (before[index] ?? 0)).toBeCloseTo(0.2));
  batch.dispose();
});

it('只有持械动作时仍能区分静止与行走，避免站立时循环跑步', () => {
  const idle = clip('Rifle Idle');
  const walk = clip('Pistol Walking');
  expect(resolvePlayerClipMap([clip('Run'), walk, idle])).toMatchObject({ IDLE: idle, WALK: walk });
});

it('嵌套拾取物不会留在桌子模板，也不影响桌子的投影尺寸', () => {
  const table = new Mesh(new BoxGeometry(1, 1, 1));
  table.name = 'PROP_TABLE';
  const loot = new Mesh(new BoxGeometry(0.1, 0.1, 0.1));
  loot.name = 'LOOT_TOP';
  loot.position.y = 2;
  table.add(loot);
  const templates = extractPropTemplates(table);
  expect(templates.get('PROP_TABLE')?.children).toHaveLength(0);
  expect(templates.get('PROP_TABLE')?.castShadow).toBe(false);
  expect(templates.get('LOOT_TOP')?.position.y).toBe(0);
  expect(table.children[0]).toBe(loot);
});

it('未配置或空白路径不会发起网络请求', async () => {
  const fetchCalls = vi.spyOn(globalThis, 'fetch');
  try {
    for (const value of [undefined, '  ', null]) {
      expect(await loadOptionalGlb(value, createWeaponInstance)).toBeUndefined();
    }
    expect(fetchCalls).not.toHaveBeenCalled();
  } finally {
    fetchCalls.mockRestore();
  }
});

it('从内存 glTF 加载三角形，移除点光源并在卸载时释放几何体', async () => {
  vi.stubGlobal('ProgressEvent', class extends Event {});
  const vertices = new Float32Array([0, 0, -1, 1, 0, -1, 0, 1, -1]);
  const payload = btoa(String.fromCharCode(...new Uint8Array(vertices.buffer)));
  const document = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    extensionsUsed: ['KHR_lights_punctual'],
    extensions: { KHR_lights_punctual: { lights: [{ type: 'point' }] } },
    nodes: [{ mesh: 0 }, { extensions: { KHR_lights_punctual: { light: 0 } } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36, uri: 'data:application/octet-stream;base64,' + payload }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, -1], max: [1, 1, -1] }],
  };
  try {
    const url = 'data:application/json,' + encodeURIComponent(JSON.stringify(document));
    const loaded = await loadOptionalGlb(url, createWeaponInstance);
    const mesh = loaded?.instance.group.getObjectByProperty('isMesh', true);
    if (!(mesh instanceof Mesh)) throw new Error('未加载测试三角形');
    expect(loaded?.instance.muzzle.position.toArray()).toEqual([0.5, 0.5, -1]);
    expect(loaded?.instance.group.getObjectByProperty('isLight', true)).toBeUndefined();
    const dispose = vi.spyOn(mesh.geometry, 'dispose');
    loaded?.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
