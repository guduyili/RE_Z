import Rapier from '@dimforge/rapier3d-compat';
import type { RigidBody, World } from '@dimforge/rapier3d-compat';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { COLLISION } from '../../config/combat';
import { DOORS, findRoomAt, getDoorPanel, LEVEL_BOXES, PROPS, SHOT_SURFACES_NAME } from '../../config/level';
import type { Vec3 } from '../../config/level';
import { triggerGrapple } from '../../engine/immersion';
import { runtimeState } from '../../engine/runtimeState';
import { useGameStore } from '../../store/useGameStore';
import { useInventoryStore } from '../../store/useInventoryStore';
import { createCameraRig, updateShoulderCamera } from '../playerCamera';
import { getWhiteboxInteraction, isDoorOpen } from '../whiteboxInteractions';
import { createShotRay, fireWhiteboxShot, isDecalSurfaceAttached } from '../whiteboxShooting';
import { performEmergencyShove } from '../zombieActions';
import { ZOMBIE_SHOT_SURFACES } from '../zombieRig';

beforeAll(async () => {
  await Rapier.init();
});

beforeEach(() => {
  useGameStore.getState().resetGame();
  useInventoryStore.getState().resetInventory();
  useGameStore.getState().startGame();
});

function addBox(world: World, { position, size }: { position: Vec3; size: Vec3 }) {
  const [x, y, z] = position;
  const [width, height, depth] = size;
  return world.createCollider(Rapier.ColliderDesc.cuboid(width / 2, height / 2, depth / 2).setTranslation(x, y, z));
}

function addPlayer(world: World, x: number, z: number): RigidBody {
  const body = world.createRigidBody(Rapier.RigidBodyDesc.dynamic().setTranslation(x, 0.94, z).lockRotations().setCcdEnabled(true));
  const collider = Rapier.ColliderDesc.capsule(COLLISION.playerCapsuleHalfHeight, COLLISION.playerRadius)
    .setFriction(0).setFrictionCombineRule(Rapier.CoefficientCombineRule.Min);
  world.createCollider(collider, body);
  return body;
}

function walkTo(world: World, body: RigidBody, x: number, z: number): boolean {
  for (let frame = 0; frame < 400; frame++) {
    const position = body.translation();
    const dx = x - position.x;
    const dz = z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.055) return true;
    body.setLinvel({ x: dx / distance * 2.2, y: body.linvel().y, z: dz / distance * 2.2 }, true);
    world.step();
  }
  return false;
}

it('walks a Rapier capsule through all six rooms and blocks the unpowered R06 entrance', () => {
  const world = new Rapier.World({ x: 0, y: -9.81, z: 0 });
  try {
    for (const box of [...LEVEL_BOXES, ...PROPS.filter(({ solid }) => solid)]) addBox(world, box);
    const doors = DOORS.map((door) => addBox(world, getDoorPanel(door)));
    const player = addPlayer(world, 0, 1.3);
    const route = [
      ['R01', 0, 2.4], ['R02', -6.5, 2.4], ['R02', -6.5, -5.7], ['R03', -6.5, -8.4],
      ['R02', -6.5, -5.7], ['R04', -14.5, -5.7], ['R02', -6.5, -5.7], ['R02', -6.5, 2.4],
      ['R01', 0, 2.4], ['R01', 0, 1.5], ['R05', 8.5, 1.5],
    ] as const;
    for (const [room, x, z] of route) {
      expect(walkTo(world, player, x, z), `无法到达 ${room} (${x}, ${z})`).toBe(true);
      const at = player.translation();
      expect(findRoomAt(at.x, at.z)).toBe(room);
    }
    expect(walkTo(world, player, 8.5, -5.5)).toBe(false);
    useGameStore.getState().restorePower();
    const powerDoor = DOORS[2];
    expect(isDoorOpen(powerDoor.id, useGameStore.getState().flags)).toBe(true);
    const poweredCollider = doors[2];
    if (!poweredCollider) throw new Error('测试缺少 R06 通电门碰撞体');
    world.removeCollider(poweredCollider, true);
    expect(walkTo(world, player, 8.5, -5.5)).toBe(true);
    const at = player.translation();
    expect(findRoomAt(at.x, at.z)).toBe('R06');
  } finally {
    world.free();
  }
});

it('keeps the camera an extra 0.15m before a wall and ignores the player capsule', () => {
  const world = new Rapier.World({ x: 0, y: 0, z: 0 });
  try {
    const player = addPlayer(world, 0, 0);
    Object.assign(runtimeState.playerPosition, player.translation());
    runtimeState.pitch = 0;
    const wall = addBox(world, { position: [0, 1.6, 1], size: [4, 3, 0.16] });
    world.step();
    const camera = new PerspectiveCamera(61, 1, 0.055, 55);
    const rig = createCameraRig();
    for (let frame = 0; frame < 60; frame++) updateShoulderCamera(rig, camera, player, { world, rapier: Rapier }, 1 / 60);
    expect(camera.position.z).toBeCloseTo(0.775, 2);
    world.removeCollider(wall, true);
    world.step();
    for (let frame = 0; frame < 60; frame++) updateShoulderCamera(rig, camera, player, { world, rapier: Rapier }, 1 / 60);
    expect(camera.position.z).toBeCloseTo(2.2);
    const restPosition = camera.position.clone();
    runtimeState.recoilPitch = 0.055;
    updateShoulderCamera(rig, camera, player, { world, rapier: Rapier }, 0);
    expect(camera.position.toArray()).toEqual(restPosition.toArray());
    expect(camera.getWorldDirection(new Vector3()).y).toBeCloseTo(Math.sin(0.055));
  } finally {
    world.free();
  }
});

it('writes world-space normals and decals on rotated surfaces while tracing from the visual muzzle', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, 0.055, 55);
  camera.position.set(0, 1.4, 2);
  const surfaces = new Group();
  surfaces.name = SHOT_SURFACES_NAME;
  surfaces.rotation.y = Math.PI / 4;
  const wall = new Mesh(new BoxGeometry(4, 3, 0.2), new MeshBasicMaterial());
  surfaces.add(wall);
  scene.add(surfaces);
  Object.assign(runtimeState.muzzlePosition, { x: 0.9, y: 1.1, z: 1.2 });

  try {
    const shot = createShotRay();
    fireWhiteboxShot(shot, { scene, camera, size: { width: 800, height: 800, top: 0, left: 0 } }, { focused: false, spread: 0 });
    const decal = runtimeState.bulletDecals.entries.find(({ active }) => active);
    const visual = runtimeState.tracers.find(({ durationMs }) => durationMs > 0);
    expect(shot.raycaster.ray.origin.toArray()).toEqual(camera.position.toArray());
    if (!decal) throw new Error('命中后没有弹孔，预期 1 个');
    expect(isDecalSurfaceAttached(decal, scene)).toBe(true);
    surfaces.userData.doorMoved = true;
    expect(isDecalSurfaceAttached(decal, scene)).toBe(false);
    expect(decal?.normal.x).toBeCloseTo(Math.SQRT1_2);
    expect(decal?.normal.z).toBeCloseTo(Math.SQRT1_2);
    expect(decal?.position.x).toBeCloseTo(0.008 * Math.SQRT1_2, 5);
    expect(runtimeState.impactParticles.entries.some(({ active, kind }) => active && kind === 'spark')).toBe(true);
    expect(visual).toMatchObject({ start: runtimeState.muzzlePosition, durationMs: 55 });
    expect(visual?.end.z).toBeCloseTo(Math.SQRT2 * 0.1);
    expect(runtimeState.muzzleFlash).toMatchObject({ active: true, durationMs: 65 });
    expect(runtimeState.recoilPitch).toBeCloseTo(0.022);
  } finally {
    wall.geometry.dispose();
    wall.material.dispose();
  }
});

it('sprays blood when hitting a live zombie and leaves the decal pool unchanged', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, 0.055, 55);
  const zombies = new Group();
  zombies.name = ZOMBIE_SHOT_SURFACES;
  const zombie = new Group();
  zombie.name = 'zombie_a';
  const torso = new Mesh(new BoxGeometry(0.45, 0.5, 0.3), new MeshBasicMaterial());
  torso.position.z = -2;
  torso.userData = { isShootableTarget: true, hitZone: 'torso', zombieId: 'zombie_a' };
  zombie.add(torso);
  zombies.add(zombie);
  scene.add(zombies);

  try {
    fireWhiteboxShot(createShotRay(), { scene, camera, size: { width: 800, height: 800, top: 0, left: 0 } },
      { focused: false, spread: 0 });
    expect(runtimeState.zombies.zombie_a.hp).toBe(100);
    expect(runtimeState.impactParticles.entries.some(({ active, kind }) => active && kind === 'blood')).toBe(true);
    expect(runtimeState.bulletDecals.entries.some(({ active }) => active)).toBe(false);
  } finally {
    torso.geometry.dispose();
    torso.material.dispose();
  }
});

it('uses actual mitigated HP loss for the player damage pulse', () => {
  const game = useGameStore.getState();
  game.healPlayer(10, 15);
  game.applyDamage(0);
  expect(runtimeState.playerHurtFlash).toBe(0);
  game.applyDamage(20);
  expect(useGameStore.getState().hp).toBe(84);
  expect(runtimeState.playerHurtFlash).toBeCloseTo(0.85);
});

it('fires from the camera center, shows the correct impact and lets a wall occlude the target', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, 0.055, 55);
  camera.position.set(0.6, 1.4, 2);
  camera.updateMatrixWorld();
  const surfaces = new Group();
  surfaces.name = SHOT_SURFACES_NAME;
  scene.add(surfaces);
  const geometry = new BoxGeometry(0.18, 0.3, 0.2);
  const material = new MeshBasicMaterial();
  const target = new Mesh(geometry, material);
  target.position.set(0.6, 1.4, -2);
  target.userData = { isShootableTarget: true, hitZone: 'head' };
  const wall = new Mesh(geometry, material);
  wall.position.set(0.6, 1.4, 0);
  surfaces.add(target, wall);
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    const shot = createShotRay();
    const state = { scene, camera, size: { width: 800, height: 800, top: 0, left: 0 } };
    fireWhiteboxShot(shot, state);
    expect(shot.raycaster.ray.origin.toArray()).toEqual(camera.position.toArray());
    expect(runtimeState.lastHitMarker?.z).toBeCloseTo(0.1);
    expect(runtimeState.lastHitMarker?.hitZone).toBeNull();
    expect(useGameStore.getState().stats).toMatchObject({ shotsFired: 1, shotsHit: 0 });
    surfaces.remove(wall);
    runtimeState.fireCooldownRemaining = 0;

    fireWhiteboxShot(shot, state);
    expect(runtimeState.lastHitMarker?.z).toBeCloseTo(-1.9);
    expect(runtimeState.lastHitMarker?.hitZone).toBe('head');
    expect(runtimeState.impactParticles.entries.some(({ active, kind }) => active && kind === 'blood')).toBe(true);
    expect(useGameStore.getState().stats).toMatchObject({ shotsFired: 2, shotsHit: 1 });
    expect(useInventoryStore.getState().items[0]?.loadedAmmo).toBe(4);
  } finally {
    geometry.dispose();
    material.dispose();
    random.mockRestore();
  }
});

it('unlocks a shortcut only from its authored room side', () => {
  const door = DOORS[1];
  const [x, , z] = door.position;
  Object.assign(runtimeState.playerPosition, { x: x + 0.6, z });
  runtimeState.currentRoomId = 'R01';
  expect(getWhiteboxInteraction()?.perform).toBeUndefined();
  expect(isDoorOpen(door.id, useGameStore.getState().flags)).toBe(false);

  Object.assign(runtimeState.playerPosition, { x: x - 0.6, z });
  runtimeState.currentRoomId = 'R02';
  const unlock = getWhiteboxInteraction()?.perform;
  expect(unlock).toBeTypeOf('function');
  unlock?.();
  expect(isDoorOpen(door.id, useGameStore.getState().flags)).toBe(true);
});

it('lets the player collect shotgun and shells in R01 only after restoring power', () => {
  const cabinet = PROPS.find(({ id }) => id === 'PROP_GUN_CABINET_R01');
  if (!cabinet) throw new Error('测试缺少 R01 应急枪柜配置');
  const [x, , z] = cabinet.position;
  Object.assign(runtimeState.playerPosition, { x: x - 0.6, z });
  expect(getWhiteboxInteraction()?.perform).toBeUndefined();
  useGameStore.getState().restorePower();
  const collect = getWhiteboxInteraction()?.perform;
  expect(collect).toBeTypeOf('function');
  collect?.();
  collect?.();
  const { items } = useInventoryStore.getState();
  expect(items.filter(({ itemId }) => itemId === 'wpn_shotgun')).toHaveLength(1);
  expect(items.find(({ itemId }) => itemId === 'ammo_shell')?.quantity).toBe(3);
});

function standNear(propId: string, offsetX = 0, offsetZ = 0.7): void {
  const prop = PROPS.find(({ id }) => id === propId);
  if (!prop) throw new Error(`测试缺少交互点 ${propId}`);
  const [x, , z] = prop.position;
  runtimeState.currentRoomId = prop.room;
  Object.assign(runtimeState.playerPosition, { x: x + offsetX, z: z + offsetZ });
}

it('requires a fuse from the backpack, consumes it, and restores power once', () => {
  standNear('PROP_FUSEBOX_R05', -0.7, 0);
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState().flags.powerRestored).toBe(false);
  expect(useGameStore.getState().toastMessage).toContain('查看 R03 密码箱');
  useInventoryStore.getState().pickupItem('key_fuse', 1);
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState().flags).toMatchObject({ powerRestored: true, r02LightExploded: true });
  const arcs = runtimeState.impactParticles.entries.filter(({ active }) => active);
  expect(arcs).toHaveLength(16);
  for (const arc of arcs) {
    expect(arc).toMatchObject({ kind: 'arc', position: { x: -6.5, z: -3.6 } });
    expect(arc.position.y).toBe(2.75);
    expect(arc.velocity.y).toBeLessThan(0);
  }
  expect(useInventoryStore.getState().items.some(({ itemId }) => itemId === 'key_fuse')).toBe(false);
});

it('opens a DA drawer once and awards the ammo guarantee at full health', () => {
  standNear('DRAWER_DA_R02');
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState().flags.openedDrawers).toEqual(['DRAWER_DA_R02']);
  expect(useInventoryStore.getState().items.find(({ itemId }) => itemId === 'ammo_9mm')?.quantity).toBe(5);
  expect(getWhiteboxInteraction()).toBeNull();
});

it('uses the closest document or prop and checks the exit with the actual backpack', () => {
  standNear('DOC_R01', 0, 0.6);
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState()).toMatchObject({ mode: 'DOCUMENT', activeDocumentId: 'doc_01_handover' });
  useGameStore.getState().closeModal();
  runtimeState.currentRoomId = 'R01';
  Object.assign(runtimeState.playerPosition, { x: 2.7, z: 3.2 });
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState().mode).toBe('PLAYING');
  useGameStore.getState().restorePower();
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState().mode).toBe('PLAYING');
  useInventoryStore.getState().pickupItem('key_card_red', 1);
  getWhiteboxInteraction()?.perform?.();
  expect(useGameStore.getState().mode).toBe('CLEAR');
});

it.each(['head', 'torso', 'legs'] as const)('records a fresh %s marker on targets and zombies', (hitZone) => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, 0.055, 55);
  const target = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  target.position.z = -2;
  target.userData = { isShootableTarget: true, hitZone };
  const surfaces = new Group();
  surfaces.name = SHOT_SURFACES_NAME;
  surfaces.add(target);
  scene.add(surfaces);
  const shoot = () => {
    const before = performance.now();
    fireWhiteboxShot(createShotRay(), { scene, camera, size: { width: 800, height: 800, top: 0, left: 0 } },
      { focused: false, spread: 0 });
    expect(runtimeState.lastHitMarker?.hitZone).toBe(hitZone);
    expect(runtimeState.lastHitMarker?.atMs).toBeGreaterThanOrEqual(before);
    expect(runtimeState.lastHitMarker?.atMs).toBeLessThanOrEqual(performance.now());
  };
  try {
    shoot();
    runtimeState.fireCooldownRemaining = 0;
    runtimeState.lastHitMarker = null;
    const zombie = new Group();
    zombie.name = 'zombie_a';
    target.userData.zombieId = zombie.name;
    zombie.add(target);
    surfaces.name = ZOMBIE_SHOT_SURFACES;
    surfaces.add(zombie);
    shoot();
    expect(runtimeState.zombies.zombie_a.hp).toBeLessThan(120);
  } finally {
    target.geometry.dispose();
    target.material.dispose();
  }
});

it('R02 插销门阻挡胶囊，内侧解锁后不用等待动画即可穿过门框', () => {
  const world = new Rapier.World({ x: 0, y: -9.81, z: 0 });
  try {
    for (const box of [...LEVEL_BOXES, ...PROPS.filter(({ solid }) => solid)]) addBox(world, box);
    const latch = DOORS[1];
    const obstacle = addBox(world, getDoorPanel(latch));
    const player = addPlayer(world, -5.85, -1.83);
    expect(walkTo(world, player, -4.5, -1.83)).toBe(false);
    runtimeState.currentRoomId = 'R02';
    Object.assign(runtimeState.playerPosition, player.translation());
    getWhiteboxInteraction()?.perform?.();
    expect(isDoorOpen(latch.id, useGameStore.getState().flags)).toBe(true);
    expect(runtimeState.doorProgress[latch.id]).toBe(0);
    world.removeCollider(obstacle, true);
    expect(walkTo(world, player, -4.5, -1.83)).toBe(true);
  } finally {
    world.free();
  }
});

it('throttles empty magazine feedback for 2.5s and ejects only on successful shots', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const ray = createShotRay();
  const fire = () => {
    runtimeState.fireCooldownRemaining = 0;
    fireWhiteboxShot(ray, { scene, camera, size: { width: 800, height: 800, top: 0, left: 0 } });
  };
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    for (let i = 0; i < 6; i++) fire();
    fire();
    const { toastId, toastMessage } = useGameStore.getState();
    expect(toastMessage).toBe('弹匣已空，按 R 装填');
    clock.mockReturnValue(2499);
    fire();
    expect(useGameStore.getState().toastId).toBe(toastId);
    clock.mockReturnValue(2500);
    fire();
    expect(useGameStore.getState().toastId).toBeGreaterThan(toastId);
    expect(runtimeState.shellCasings.entries.filter(({ active }) => active)).toHaveLength(6);
  } finally {
    clock.mockRestore();
  }
});

it('lets a cooling-down shove repel the actual grappler behind the player', () => {
  const world = new Rapier.World({ x: 0, y: 0, z: 0 });
  try {
    const zombie = runtimeState.zombies.zombie_a;
    Object.assign(runtimeState.playerPosition, { x: -6.5, z: -2.1 });
    runtimeState.yaw = 0;
    runtimeState.shoveCooldownRemaining = 3;
    triggerGrapple(runtimeState.grapple, zombie.id);
    expect(performEmergencyShove({ world, rapier: Rapier })).toEqual(['zombie_a']);
    expect(runtimeState.grapple.active).toBe(false);
    expect(zombie.state).toBe('HIT_STAGGER');
    expect(zombie.position.z).toBeCloseTo(0);
    expect(performEmergencyShove({ world, rapier: Rapier })).toEqual([]);
  } finally {
    world.free();
  }
});
