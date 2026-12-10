import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeState } from '../../engine/runtimeState';
import { useGameStore } from '../useGameStore';
import { useInventoryStore } from '../useInventoryStore';

const game = useGameStore.getState;
const inventory = useInventoryStore.getState;

beforeEach(() => {
  game().resetGame();
  inventory().resetInventory();
});

afterEach(() => vi.restoreAllMocks());

describe('game state', () => {
  it('gates modal transitions and restores PLAYING after inventory and pause', () => {
    game().toggleInventory();
    game().togglePause();
    expect(game().mode).toBe('TITLE');
    game().startGame();
    game().toggleInventory();
    expect(game()).toMatchObject({ mode: 'INVENTORY', previousMode: 'PLAYING' });
    game().togglePause();
    expect(game().mode).toBe('INVENTORY');
    game().toggleInventory();
    game().togglePause();
    expect(game()).toMatchObject({ mode: 'PAUSED', previousMode: 'PLAYING' });
    game().togglePause();
    expect(game().mode).toBe('PLAYING');
  });

  it('only pauses on pointer loss during play', () => {
    game().pauseFromPointerUnlock();
    expect(game().mode).toBe('TITLE');
    game().startGame();
    game().toggleInventory();
    game().pauseFromPointerUnlock();
    expect(game().mode).toBe('INVENTORY');
    game().toggleInventory();
    game().pauseFromPointerUnlock();
    expect(game().mode).toBe('PAUSED');
  });

  it('keeps a direct GAMEOVER transition consistent with health and restart', () => {
    game().startGame();
    game().setMode('GAMEOVER');
    expect(game()).toMatchObject({ mode: 'GAMEOVER', hp: 0, healthStatus: 'DANGER' });
    game().startGame();
    expect(game().mode).toBe('GAMEOVER');
  });

  it('tracks only time in PLAYING', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    game().startGame();
    now.mockReturnValue(6_000);
    game().togglePause();
    expect(game().stats.elapsedSec).toBe(5);
    now.mockReturnValue(100_000);
    game().togglePause();
    now.mockReturnValue(102_000);
    game().toggleInventory();
    expect(game().stats.elapsedSec).toBe(7);
  });

  it('restores power and extinguishes R02 in the same update', () => {
    expect(game().openGunCabinet()).toBe(false);
    game().restorePower();
    expect(game().flags).toMatchObject({ powerRestored: true, r02LightExploded: true });
    expect(game().openGunCabinet()).toBe(true);
    expect(game().flags.r01GunCabinetOpened).toBe(true);
  });

  it('crosses exact health thresholds, enters GAMEOVER and resets runtime', () => {
    game().startGame();
    game().applyDamage(30);
    expect(game()).toMatchObject({ hp: 70, healthStatus: 'FINE' });
    game().applyDamage(1);
    expect(game()).toMatchObject({ hp: 69, healthStatus: 'CAUTION' });
    game().applyDamage(34);
    expect(game()).toMatchObject({ hp: 35, healthStatus: 'DANGER' });
    game().applyDamage(100);
    expect(game()).toMatchObject({ hp: 0, healthStatus: 'DANGER', mode: 'GAMEOVER' });
    expect(game().stats.damageTakenCount).toBe(4);
    runtimeState.shoveCooldownRemaining = 3;
    game().resetGame();
    expect(runtimeState.shoveCooldownRemaining).toBe(0);
    expect(game()).toMatchObject({ hp: 100, mode: 'TITLE' });
  });
});

describe('inventory state', () => {
  it('moves only the unplaced amount into pending pickup and opens inventory', () => {
    game().startGame();
    inventory().pickupItem('ammo_9mm', 14);
    inventory().pickupItem('herb_red', 21);
    expect(inventory().pickupItem('ammo_9mm', 4, 'drawer-1')).toBe(false);
    expect(inventory().pendingPickup).toEqual({ itemId: 'ammo_9mm', quantity: 3, sourceId: 'drawer-1' });
    expect(game().mode).toBe('INVENTORY');
    expect(inventory().items.find(({ itemId }) => itemId === 'ammo_9mm')?.quantity).toBe(15);
    expect(inventory().pickupItem('herb_green', 1, 'drawer-2')).toBe(false);
    expect(inventory().pendingPickup?.sourceId).toBe('drawer-1');
  });

  it('uses green and red-green herbs with exact duration and damage reduction', () => {
    game().startGame();
    const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    game().applyDamage(70);
    inventory().pickupItem('herb_green', 1);
    const green = inventory().items.find(({ itemId }) => itemId === 'herb_green');
    expect(green).toBeDefined();
    expect(inventory().useHerb(green?.instanceId ?? '')).toBe(true);
    expect(game().hp).toBe(70);
    expect(inventory().items).toHaveLength(1);

    inventory().pickupItem('herb_gr', 1);
    const mixed = inventory().items.find(({ itemId }) => itemId === 'herb_gr');
    expect(mixed).toBeDefined();
    expect(inventory().useHerb(mixed?.instanceId ?? '')).toBe(true);
    expect(inventory().items).toHaveLength(1);
    expect(game()).toMatchObject({ hp: 100, damageReductionUntilMs: 25_000 });
    game().applyDamage(20);
    expect(game().hp).toBe(84);
    now.mockReturnValue(25_000);
    game().applyDamage(20);
    expect(game().hp).toBe(64);
  });

  it('moves a loaded weapon through storage without changing its magazine', () => {
    expect(inventory().pickupItem('wpn_shotgun', 1, undefined, 2)).toBe(true);
    const gun = inventory().items.find(({ itemId }) => itemId === 'wpn_shotgun');
    expect(gun).toBeDefined();
    expect(inventory().moveToStorage(gun?.instanceId ?? '')).toBe(true);
    const stored = inventory().storageItems[0];
    expect(stored?.loadedAmmo).toBe(2);
    expect(inventory().takeFromStorage(stored?.instanceId ?? '')).toBe(true);
    expect(inventory().storageItems).toEqual([]);
    expect(inventory().items.find(({ itemId }) => itemId === 'wpn_shotgun')?.loadedAmmo).toBe(2);
  });

  it('preserves the source and destination when a storage transfer cannot fit', () => {
    inventory().pickupItem('ammo_shell', 6);
    const shells = inventory().items.find(({ itemId }) => itemId === 'ammo_shell');
    expect(inventory().moveToStorage(shells?.instanceId ?? '')).toBe(true);
    inventory().pickupItem('herb_red', 22);
    const { items, storageItems } = inventory();
    expect(inventory().takeFromStorage(storageItems[0]?.instanceId ?? '')).toBe(false);
    expect(inventory().items).toBe(items);
    expect(inventory().storageItems).toBe(storageItems);
  });
});

describe('persist hydration', () => {
  it('resumes a saved run paused and preserves the discrete state', async () => {
    game().startGame();
    game().applyDamage(40);
    game().restorePower();
    const options = useGameStore.persist.getOptions();
    const saved = options.partialize?.(game());
    const storage = options.storage;
    expect(saved).toBeDefined();
    useGameStore.persist.setOptions({
      storage: {
        getItem: () => ({ state: saved }),
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    try {
      game().resetGame();
      await useGameStore.persist.rehydrate();
      expect(game()).toMatchObject({ mode: 'PAUSED', hp: 60, healthStatus: 'CAUTION', flags: { powerRestored: true } });
    } finally {
      useGameStore.persist.setOptions({ storage });
    }
  });

  it('ignores persisted inventory whose cells overlap', async () => {
    const options = useInventoryStore.persist.getOptions();
    const original = inventory().items;
    const state = {
      items: [...original, { instanceId: 'overlap', itemId: 'herb_green', row: 0, col: 1, rotated: false, quantity: 1 }],
      storageItems: [], pendingPickup: null,
    };
    useInventoryStore.persist.setOptions({
      storage: {
        getItem: () => ({ state }),
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    try {
      await useInventoryStore.persist.rehydrate();
      expect(inventory().items).toBe(original);
    } finally {
      useInventoryStore.persist.setOptions({ storage: options.storage });
    }
  });
});
