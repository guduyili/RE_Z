import { afterEach, expect, it } from 'vitest';
import { runtimeState } from '../../engine/runtimeState';
import { isGameSave, readGameSave } from '../../schemas/game';
import { useGameStore } from '../useGameStore';

afterEach(() => useGameStore.getState().resetGame());

it('迁移缺失丧尸字段的旧档，并按已有供电状态补齐 B', () => {
  const { hp, damageReductionUntilMs, equippedWeapon, flashlightOn, currentRoom, flags, stats } = useGameStore.getState();
  const oldSave = { hp, damageReductionUntilMs, equippedWeapon, flashlightOn, currentRoom, flags, stats, mode: 'PAUSED' };
  expect(isGameSave(oldSave)).toBe(true);
  expect(readGameSave(oldSave)?.zombies.zombie_b).toMatchObject({ hp: 120, spawned: false, awake: false });
  const powered = { ...oldSave, flags: { ...flags, powerRestored: true, r02LightExploded: true } };
  expect(readGameSave(powered)?.zombies.zombie_b).toMatchObject({ hp: 120, spawned: true, awake: true });
  expect(readGameSave({ ...powered, zombies: {} })).toBeNull();
});

it('通电同步激活 B，重复通电保留受伤血量，新游戏重置快照与运行态', () => {
  const game = useGameStore.getState();
  game.restorePower();
  expect(runtimeState.zombies.zombie_b).toMatchObject({ state: 'CHASE', spawned: true, awake: true });
  game.syncZombieSnapshot('zombie_b', { hp: 30 });
  game.restorePower();
  expect(useGameStore.getState().zombies.zombie_b.hp).toBe(30);
  game.resetGame();
  expect(runtimeState.zombies.zombie_b).toMatchObject({ hp: 120, spawned: false, awake: false });
  expect(useGameStore.getState().zombies.zombie_b).toMatchObject({ hp: 120, spawned: false, awake: false });
});
