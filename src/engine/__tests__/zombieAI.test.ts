import { expect, it } from 'vitest';
import { canCrossBetweenRooms, stepZombieAI } from '../zombieAI';
import { createZombieRuntime, resolveEmergencyShove } from '../zombieCombat';

const flags = { powerRestored: false, r02LatchUnlocked: false, r06ShortcutUnlocked: false };
const player = { x: -6.5, y: 0.9, z: -2.2 };
const input = { delta: 0.45, playerPosition: player, flags, path: [player], hasLineOfSight: true };

it('检查三个门和安全屋的直接连通性', () => {
  expect(canCrossBetweenRooms('R05', 'R06', flags)).toBe(false);
  expect(canCrossBetweenRooms('R05', 'R06', { ...flags, powerRestored: true })).toBe(true);
  expect(canCrossBetweenRooms('R06', 'R01', flags)).toBe(false);
  expect(canCrossBetweenRooms('R06', 'R01', { ...flags, r06ShortcutUnlocked: true })).toBe(true);
  expect(canCrossBetweenRooms('R02', 'R01', flags)).toBe(true); // 西侧常开通道
  expect(canCrossBetweenRooms('R02', 'R04', flags)).toBe(false);
});

it('追击速度 1.55m/s，目标进入 R04 后停下', () => {
  const zombie = createZombieRuntime('zombie_a');
  const waypoint = { ...player, z: -6 };
  stepZombieAI(zombie, { ...input, delta: 1, playerPosition: waypoint, path: [waypoint] });
  expect(zombie.position.z).toBeCloseTo(-2.75);
  stepZombieAI(zombie, { ...input, playerPosition: { x: -14, y: 0.9, z: -5.7 } });
  expect(zombie.state).toBe('IDLE');
  expect(zombie.position.z).toBeCloseTo(-2.75);
});

it('攻击结算检查前摇、遮挡、命中距离与冷却', () => {
  const zombie = createZombieRuntime('zombie_a');
  zombie.attackCooldown = 0;
  expect(stepZombieAI(zombie, input)).toBe(0);
  expect(zombie.state).toBe('ATTACK');
  expect(stepZombieAI(zombie, { ...input, delta: 0.44 })).toBe(0);
  expect(stepZombieAI(zombie, { ...input, delta: 0.02 })).toBe(18);
  expect(zombie.attackCooldown).toBe(1.8);
  expect(stepZombieAI(zombie, input)).toBe(0);
  zombie.attackCooldown = 0;
  expect(stepZombieAI(zombie, input)).toBe(0);
  expect(stepZombieAI(zombie, { ...input, hasLineOfSight: false })).toBe(0);
});

it('装死者在 R03 密码箱旁唤醒并起身一秒', () => {
  const zombie = createZombieRuntime('zombie_c');
  stepZombieAI(zombie, input);
  expect(zombie.state).toBe('PLAY_DEAD');
  const nearSafe = { ...input, playerPosition: { x: -9.65, y: 0.9, z: -11.62 } };
  stepZombieAI(zombie, nearSafe);
  expect(zombie).toMatchObject({ awake: true, state: 'RISING', stateRemaining: 1 });
  stepZombieAI(zombie, { ...nearSafe, delta: 1 });
  expect(zombie.state).toBe('CHASE');
});

it('应急推醒 C，先踉跄再起身追击', () => {
  const zombie = createZombieRuntime('zombie_c');
  const playerPosition = { x: -6.8, y: 0.9, z: -11.6 };
  resolveEmergencyShove(playerPosition, 0, [zombie]);
  expect(zombie.state).toBe('HIT_STAGGER');
  stepZombieAI(zombie, { ...input, playerPosition, delta: 1.1 });
  expect(zombie).toMatchObject({ state: 'RISING', stateRemaining: 1 });
  stepZombieAI(zombie, { ...input, playerPosition, delta: 1 });
  expect(zombie.state).toBe('CHASE');
});
