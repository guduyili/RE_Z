import { ColliderDesc, init, World } from '@dimforge/rapier3d-compat';
import * as rapier from '@dimforge/rapier3d-compat';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { SHOT_SURFACES_NAME } from '../../config/level';
import { runtimeState } from '../../engine/runtimeState';
import { useGameStore } from '../../store/useGameStore';
import { useInventoryStore } from '../../store/useInventoryStore';
import { createShotRay, fireWhiteboxShot } from '../whiteboxShooting';
import { performEmergencyShove, syncZombieCollider } from '../zombieActions';
import { attachZombieHitZones, createWhiteboxZombieRig, ZOMBIE_SHOT_SURFACES } from '../zombieRig';

beforeAll(async () => { await init(); });
afterEach(() => {
  useGameStore.getState().resetGame();
  useInventoryStore.getState().resetInventory();
});

it('相机中心射线被静态墙遮挡，移除墙后更新跪地、存档和命中统计', () => {
  const scene = new Scene();
  const surfaces = new Group();
  surfaces.name = SHOT_SURFACES_NAME;
  const zombies = new Group();
  zombies.name = ZOMBIE_SHOT_SURFACES;
  scene.add(surfaces, zombies);
  const a = runtimeState.zombies.zombie_a;
  const rig = createWhiteboxZombieRig(false);
  rig.name = a.id;
  rig.position.set(a.position.x, 0, a.position.z);
  zombies.add(rig);
  const legs = attachZombieHitZones(rig, a.id).find(({ userData }) => userData.hitZone === 'legs');
  if (!legs) throw new Error('白盒丧尸缺少腿部受击盒');
  const wall = new Mesh(new BoxGeometry(2, 2, 0.2), new MeshBasicMaterial());
  wall.position.set(a.position.x, 1, 0);
  surfaces.add(wall);
  const camera = new PerspectiveCamera();
  camera.position.set(a.position.x, 1.25, 1);
  camera.lookAt(legs.getWorldPosition(new Vector3()));
  const state = { scene, camera, size: { width: 800, height: 600, top: 0, left: 0 } };
  const aim = { focused: true, spread: 0 };
  fireWhiteboxShot(createShotRay(), state, aim);
  expect(a.hp).toBe(120);
  surfaces.remove(wall);
  runtimeState.fireCooldownRemaining = 0;
  fireWhiteboxShot(createShotRay(), state, aim);
  expect(a).toMatchObject({ hp: 99, state: 'KNEEL', blockingRadius: 0.15 });
  expect(useGameStore.getState().zombies.zombie_a.hp).toBe(99);
  expect(useGameStore.getState().stats).toMatchObject({ shotsFired: 2, shotsHit: 1 });
});

it('Rapier 限制推击穿墙，并执行应急冷却', () => {
  const world = new World({ x: 0, y: 0, z: 0 });
  try {
    world.createCollider(ColliderDesc.cuboid(1, 1, 0.08).setTranslation(-6.5, 1, -2.3));
    world.step();
    const a = runtimeState.zombies.zombie_a;
    runtimeState.playerPosition = { x: -6.5, y: 0.9, z: 0 };
    useGameStore.getState().startGame();
    expect(performEmergencyShove({ world, rapier })).toEqual(['zombie_a']);
    expect(a).toMatchObject({ hp: 115, state: 'HIT_STAGGER', stateRemaining: 1.1 });
    expect(a.position.z).toBeCloseTo(-1.81, 2);
    expect(performEmergencyShove({ world, rapier })).toEqual([]);
    expect(a.hp).toBe(115);
  } finally {
    world.free();
  }
});

it('将跪地半径与死亡禁用写入实际 Rapier 碰撞体', () => {
  const world = new World({ x: 0, y: 0, z: 0 });
  try {
    const collider = world.createCollider(ColliderDesc.capsule(0.4, 0.4));
    const a = runtimeState.zombies.zombie_a;
    a.state = 'KNEEL';
    syncZombieCollider(collider, a);
    expect(collider.radius()).toBeCloseTo(0.15);
    a.state = 'DEAD';
    syncZombieCollider(collider, a);
    expect(collider.isEnabled()).toBe(false);
  } finally {
    world.free();
  }
});
