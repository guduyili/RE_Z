import { describe, expect, it } from 'vitest';
import {
  BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, SRGBColorSpace, Texture,
} from 'three';
import { applyLightmapUv1, parseBlenderLevel } from '../levelParser';

function box(name: string, x: number, y: number, z: number, width = 1) {
  const mesh = new Mesh(new BoxGeometry(width, 1, 2), new MeshStandardMaterial());
  mesh.name = name;
  mesh.position.set(x, y, z);
  return mesh;
}

describe('Blender 关卡解析', () => {
  it('应用父节点世界变换，提取碰撞、门朝向及各类锚点', () => {
    const root = new Group();
    const parent = new Group();
    parent.position.set(1, 2, 3);
    parent.rotation.y = Math.PI / 2;
    parent.scale.set(2, 1, 1);
    root.add(parent);
    const collider = box('COL_Wall_01', 1, 0, 0);
    parent.add(collider);
    const markerNames = [
      'DOOR_LATCH_R02', 'DOOR_POWER_R06', 'DOOR_EXIT_R01', 'DOOR_SHORTCUT_R06', 'SPAWN_ZOMBIE_E',
      'LOOT_RED_CARD_R06', 'DRAWER_DA_R02', 'PROP_GUN_CABINET_R01', 'LIGHT_R04',
    ] as const;
    for (const name of markerNames) {
      const anchor = new Object3D();
      anchor.name = name;
      anchor.position.set(0, 1, 2);
      parent.add(anchor);
    }

    const result = parseBlenderLevel(root);
    expect(collider.visible).toBe(false);
    expect(result.colliders).toEqual([{
      name: 'COL_Wall_01', center: [expect.closeTo(1), 2, expect.closeTo(1)], size: [expect.closeTo(2), 1, 2],
    }]);
    for (const door of markerNames.slice(0, 4)) {
      expect(result.doors[door]).toEqual({ position: [3, 3, expect.closeTo(3)], yaw: expect.closeTo(Math.PI / 2) });
    }
    for (const [anchors, name] of [
      [result.zombieSpawns, 'SPAWN_ZOMBIE_E'], [result.loot, 'LOOT_RED_CARD_R06'],
      [result.drawers, 'DRAWER_DA_R02'], [result.props, 'PROP_GUN_CABINET_R01'], [result.lights, 'LIGHT_R04'],
    ] as const) {
      expect(anchors[name]).toEqual([3, 3, expect.closeTo(3)]);
    }
  });

  it('只接受安全屋外的导航网格，连中心在室外但边缘越界的网格也剔除', () => {
    const nav = new Group();
    nav.name = 'NAV_WALKABLE';
    const reception = box('reception', 0, -0.5, 0);
    const safeRoom = box('safe-room', -16, -0.5, -6);
    const overlapping = box('overlap', -12.8, -0.5, -5);
    const touching = box('touch', -12.5, -0.5, -5);
    nav.add(reception, safeRoom, overlapping, touching);
    expect(parseBlenderLevel(nav).walkableMeshes).toEqual([reception, touching]);
  });
});

describe('第二套 UV 光照图', () => {
  it('绑定同网格的多个材质并保留没有第二套 UV 的共享材质原样', () => {
    const root = new Group();
    const eligible = box('eligible', 0, 0, 0);
    eligible.geometry.setAttribute('uv1', eligible.geometry.getAttribute('uv').clone());
    const shared = eligible.material;
    const other = new MeshBasicMaterial();
    const multi = new Mesh(eligible.geometry, [shared, other]);
    const skipped = new Mesh(new BoxGeometry(), shared);
    root.add(eligible, multi, skipped);
    const lightMap = new Texture();

    expect(applyLightmapUv1(root, lightMap, 0.65)).toBe(2);
    expect(lightMap.channel).toBe(1);
    expect(lightMap.colorSpace).toBe(SRGBColorSpace);
    expect(eligible.material.lightMap).toBe(lightMap);
    expect(multi.material[0]).toBe(eligible.material);
    expect(multi.material[1]?.lightMap).toBe(lightMap);
    expect(eligible.material.lightMapIntensity).toBe(0.65);
    expect(eligible.material.version).toBeGreaterThan(0);
    expect(skipped.material.lightMap).toBeNull();
  });
});

it('lets small Blender decorations receive shadows while preserving large props as casters', () => {
  const root = new Group();
  const loot = new Group();
  loot.userData.name = 'LOOT_RECEPTION_R01';
  const largeLootMesh = box('child', 0, 0, 0);
  loot.add(largeLootMesh);
  const smallProp = box('PROP_Mug', 0, 0, 0);
  smallProp.scale.setScalar(0.4);
  const largeProp = box('PROP_Cabinet', 0, 0, 0);
  const threshold = box('PROP_Threshold', 0, 0, 0);
  threshold.scale.setScalar(0.75);
  root.add(loot, smallProp, largeProp, threshold);

  parseBlenderLevel(root);
  for (const mesh of [largeLootMesh, smallProp]) {
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(true);
  }
  expect(largeProp.castShadow).toBe(true);
  expect(threshold.castShadow).toBe(true);
});
