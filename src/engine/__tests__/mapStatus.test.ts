import { beforeEach, expect, it, vi } from 'vitest';
import type { RoomId } from '../../config/level';
import { useGameStore } from '../../store/useGameStore';
import { useInventoryStore } from '../../store/useInventoryStore';
import { getDoorMapStatuses, getRoomMapStatuses } from '../mapStatus';

const game = useGameStore.getState;
const inventory = useInventoryStore.getState;
const rooms = () => getRoomMapStatuses(game().flags, inventory().returnedLoot, 'R04');
const room = (id: RoomId) => rooms().find(({ roomId }) => roomId === id);

beforeEach(() => {
  game().resetGame();
  inventory().resetInventory();
});

it('starts with all six rooms incomplete and highlights the current safe room', () => {
  expect(rooms().map(({ status }) => status)).toEqual(Array(6).fill('incomplete'));
  expect(rooms().map(({ remainingCount }) => remainingCount)).toEqual([2, 2, 1, 1, 4, 2]);
  expect(room('R04')).toMatchObject({ isCurrent: true, isSafeRoom: true, remainingHints: ['绿草药'] });
});

it('clears rooms after collecting fixed loot, opening drawers and installing the fuse', () => {
  const clearLoot = (...ids: string[]) => ids.forEach(game().markLootCollected);
  clearLoot('LOOT_HERB_R02:herb_green', 'LOOT_HERB_R04:herb_green', 'LOOT_RED_CARD_R06:key_card_red');
  expect(room('R04')?.status).toBe('cleared');
  expect(room('R02')?.remainingHints).toEqual(['补给抽屉']);
  game().markDrawerOpened('DRAWER_DA_R02');
  game().markDrawerOpened('DRAWER_DA_R06');
  expect(room('R02')?.status).toBe('cleared');
  expect(room('R06')?.status).toBe('cleared');

  clearLoot('PROP_RECEPTION_R01:ammo_9mm', 'LOOT_POWER_TABLE_R05:ammo_9mm', 'LOOT_POWER_TABLE_R05:herb_red');
  game().markDrawerOpened('DRAWER_DA_R05');
  expect(room('R05')?.remainingHints).toEqual(['主配电箱']);
  game().restorePower();
  expect(room('R05')?.status).toBe('cleared');
  expect(room('R01')?.remainingHints).toEqual(['应急枪柜']);
  game().openGunCabinet();
  expect(room('R01')?.remainingCount).toBe(2);
  clearLoot('PROP_GUN_CABINET_R01:wpn_shotgun', 'PROP_GUN_CABINET_R01:ammo_shell');
  expect(room('R01')?.status).toBe('cleared');
});

it('keeps the archive incomplete until the open safe is emptied', () => {
  expect(room('R03')?.remainingHints).toEqual(['四位密码箱']);
  game().openSafe();
  game().markLootCollected('LOOT_SAFE_R03:key_fuse');
  expect(room('R03')).toMatchObject({ status: 'incomplete', remainingHints: ['箱内 9mm 手枪弹'] });
  game().markLootCollected('LOOT_SAFE_R03:ammo_9mm');
  expect(room('R03')?.status).toBe('cleared');
});

it('marks a searched room incomplete again when a full backpack returns drawer loot', () => {
  game().startGame();
  game().markLootCollected('LOOT_HERB_R02:herb_green');
  game().markDrawerOpened('DRAWER_DA_R02');
  const source = 'DRAWER_DA_R02:ammo_9mm';
  expect(inventory().pickupItem('ammo_9mm', 1_000, source)).toBe(false);
  expect(room('R02')?.status).toBe('cleared');
  inventory().returnPendingPickupToWorld();
  expect(room('R02')).toMatchObject({ status: 'incomplete', remainingHints: ['补给抽屉'] });
});

it('shows all door requirements and clears them as their flags change', () => {
  const labels = () => getDoorMapStatuses(game().flags).map(({ label }) => label);
  expect(labels()).toEqual(['需供电与红卡', '需从另一侧开启', '需恢复供电', '需从另一侧开启']);
  game().unlockDoor('DOOR_LATCH_R02');
  game().unlockDoor('DOOR_SHORTCUT_R06');
  game().restorePower();
  expect(labels()).toEqual(['需供电与红卡', '已开启', '已开启', '已开启']);
  game().markLootCollected('LOOT_RED_CARD_R06:key_card_red');
  expect(labels()).toEqual(['已开启', '已开启', '已开启', '已开启']);
});

it('freezes time on the map and persists it as a resumable pause', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
  } });
  vi.useFakeTimers();
  try {
    game().startGame();
    vi.advanceTimersByTime(2_000);
    game().toggleMap();
    expect(game().mode).toBe('MAP');
    expect(storage.get('re-z-game')).toContain('"mode":"PAUSED"');
    vi.advanceTimersByTime(9_000);
    game().toggleMap();
    expect(game().mode).toBe('PLAYING');
    expect(game().stats.elapsedSec).toBe(2);
    game().toggleMap();
    await useGameStore.persist.rehydrate();
    expect(game().mode).toBe('PAUSED');
    expect(game().stats.elapsedSec).toBe(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
