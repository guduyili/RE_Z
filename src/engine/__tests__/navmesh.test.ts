import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BoxGeometry, InterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { createZombieNavMesh } from '../navmesh';
import { stepZombieAI } from '../zombieAI';
import { createZombieRuntime } from '../zombieCombat';

const closed = { powerRestored: false, r02LatchUnlocked: false, r06ShortcutUnlocked: false };
const r01 = { x: 2, y: 0, z: -2 };
const r05 = { x: 8.5, y: 0, z: -2.5 };
const r06 = { x: 8.5, y: 0, z: -5.5 };
let navigation: Awaited<ReturnType<typeof createZombieNavMesh>>;

beforeAll(async () => { navigation = await createZombieNavMesh(); });
afterAll(() => navigation?.dispose());

describe('Recast 动态门控', () => {
  it('排除 R04 地板，双向拒绝安全屋路径', () => {
    const corridor = { x: -11, y: 0, z: -5.7 };
    const safeRoom = { x: -14, y: 0, z: -5.7 };
    expect(navigation.computePath(corridor, safeRoom)).toEqual([]);
    expect(navigation.computePath(safeRoom, corridor)).toEqual([]);
    expect(navigation.computePath(corridor, { x: -6.5, y: 0, z: -5.7 }).length).toBeGreaterThan(1);
  });

  it('电控门随供电打开，恢复断电时重新阻断路径', () => {
    navigation.syncDoors(closed);
    expect(navigation.computePath(r05, r06)).toEqual([]);
    navigation.syncDoors({ ...closed, powerRestored: true });
    expect(navigation.computePath(r05, r06).length).toBeGreaterThan(1);
    expect(navigation.computePath(r06, r05).length).toBeGreaterThan(1);
    navigation.syncDoors(closed);
    expect(navigation.computePath(r05, r06)).toEqual([]);
  });

  it('锁住插销门时绕行西侧主通道，解锁后直连', () => {
    const reception = { x: -4.3, y: 0, z: -2.5 };
    const corridor = { x: -6.5, y: 0, z: -2.5 };
    navigation.syncDoors(closed);
    expect(navigation.computePath(reception, corridor).some(({ z }) => z > 1)).toBe(true);
    navigation.syncDoors({ ...closed, r02LatchUnlocked: true });
    const direct = navigation.computePath(reception, corridor);
    expect(direct.length).toBeGreaterThan(1);
    expect(direct.every(({ z }) => Math.abs(z + 2.5) < 0.2)).toBe(true);
  });

  it('沿真实航点穿过 R02 转角，安全屋目标立即停止移动', () => {
    navigation.syncDoors(closed);
    const zombie = createZombieRuntime('zombie_a');
    const playerPosition = { x: -12.2, y: 0.9, z: -5.7 };
    for (let index = 0; index < 100; index++) {
      const path = navigation.computePath(zombie.position, playerPosition);
      if (path.length > 1) path.shift();
      stepZombieAI(zombie, { delta: 0.05, flags: closed, path, playerPosition, hasLineOfSight: true });
    }
    expect(zombie.position.x).toBeLessThan(-9);
    const position = { ...zombie.position };
    stepZombieAI(zombie, {
      delta: 1, flags: closed, path: [{ x: -15, y: 0, z: -5.7 }],
      playerPosition: { x: -15, y: 0.9, z: -5.7 }, hasLineOfSight: true,
    });
    expect(zombie.position).toEqual(position);
    expect(zombie.state).toBe('IDLE');
  });

  it('侧翼暗门开启后可直回 R01，WASM 资源可重复安全释放', () => {
    navigation.syncDoors(closed);
    expect(navigation.computePath(r01, r06)).toEqual([]);
    navigation.syncDoors({ ...closed, r06ShortcutUnlocked: true });
    expect(navigation.computePath(r01, r06).length).toBeGreaterThan(1);
    expect(() => navigation.dispose()).not.toThrow();
    expect(() => navigation.dispose()).not.toThrow();
  });
});

it('导入关卡的寻路仅使用提供的世界空间地板', async () => {
  const geometry = new BoxGeometry(4, 0.16, 4);
  const positions = geometry.getAttribute('position');
  const interleaved = new Float32Array(positions.count * 4);
  for (let i = 0; i < positions.count; i++) {
    interleaved.set([positions.getX(i), positions.getY(i), positions.getZ(i), 42], i * 4);
  }
  geometry.setAttribute('position', new InterleavedBufferAttribute(new InterleavedBuffer(interleaved, 4), 3, 0));
  const floor = new Mesh(geometry, new MeshBasicMaterial());
  floor.position.set(1, -0.08, 0);
  floor.updateMatrixWorld();
  const imported = await createZombieNavMesh({ walkableMeshes: [floor], doors: [] });
  try {
    expect(imported.computePath({ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }).length).toBeGreaterThan(1);
    expect(imported.computePath({ x: 0, y: 0, z: 0 }, r05)).toEqual([]);
  } finally {
    imported.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
  }
});
