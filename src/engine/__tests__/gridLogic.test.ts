import { describe, expect, it } from 'vitest';
import {
  addItemToInventory, buildOccupancyGrid, canPlaceItem, consumeQuantity, craftItems,
  findFirstFit, getItemFootprint, mergeAmmoStacks, moveOrRotateItem, reloadWeapon, reloadWeaponFromStack, removeItem,
} from '../gridLogic';
import type { InventoryItemInstance } from '../gridLogic';

function item(
  itemId: InventoryItemInstance['itemId'],
  row: number,
  col: number,
  values: Partial<InventoryItemInstance> = {},
): InventoryItemInstance {
  return { itemId, instanceId: `${row}:${col}`, row, col, rotated: false, quantity: 1, ...values };
}

const fullGrid = () => Array.from({ length: 24 }, (_, i) => item('herb_red', Math.floor(i / 6), i % 6));

describe('inventory grid', () => {
  it.each([[-1, 0], [0, -1], [4, 0], [0, 6], [1.5, 0]])('rejects invalid coordinate %s,%s', (row, col) => {
    expect(canPlaceItem([], 'herb_green', row, col, false)).toBe(false);
  });

  it.each([['wpn_pistol', 2], ['wpn_shotgun', 3]] as const)('rotates %s at the board edge', (id, length) => {
    expect(getItemFootprint(id, true)).toEqual({ width: 1, height: length });
    expect(canPlaceItem([], id, 4 - length, 5, true)).toBe(true);
    expect(canPlaceItem([], id, 5 - length, 5, true)).toBe(false);
    expect(canPlaceItem([], id, 3, 6 - length, false)).toBe(true);
    expect(canPlaceItem([], id, 3, 7 - length, false)).toBe(false);
  });

  it('builds 4×6 occupancy and permits rotation over own cells only', () => {
    const gun = item('wpn_pistol', 0, 0);
    const items = [gun, item('herb_green', 1, 1)];
    expect(buildOccupancyGrid(items)).toEqual([
      ['0:0', '0:0', null, null, null, null],
      [null, '1:1', null, null, null, null],
      Array(6).fill(null), Array(6).fill(null),
    ]);
    expect(moveOrRotateItem(items, gun.instanceId, 0, 0, true).items[0]?.rotated).toBe(true);
    expect(moveOrRotateItem(items, gun.instanceId, 0, 1, true)).toEqual({ ok: false, items });
    expect(gun.rotated).toBe(false);
  });

  it('searches all upright placements before trying rotation', () => {
    const available = fullGrid().filter(({ row, col }) => !(col === 0 && row <= 2) && !(row === 3 && col >= 3));
    expect(findFirstFit(available, 'wpn_shotgun')).toEqual({ row: 3, col: 3, rotated: false });
    expect(findFirstFit([...available, item('herb_red', 3, 4)], 'wpn_shotgun')).toEqual({
      row: 0, col: 0, rotated: true,
    });
    expect(findFirstFit(fullGrid(), 'wpn_pistol')).toBeNull();
  });

  it('merges ammunition before placing a fresh stack', () => {
    const stack = item('ammo_9mm', 0, 0, { quantity: 13 });
    const result = addItemToInventory([stack], 'ammo_9mm', 5);
    expect(result).toMatchObject({ ok: true, overflowQuantity: 0 });
    expect(result.items.map(({ quantity }) => quantity)).toEqual([15, 3]);
    expect(stack.quantity).toBe(13);
  });

  it('keeps the fitted part and reports only the remainder on a full grid', () => {
    const items = fullGrid().map((entry, index) => index === 0
      ? { ...entry, itemId: 'ammo_shell' as const, quantity: 5 } : entry);
    const result = addItemToInventory(items, 'ammo_shell', 4);
    expect(result).toMatchObject({ ok: false, overflowQuantity: 3 });
    expect(result.items[0]?.quantity).toBe(6);
    expect(items[0]?.quantity).toBe(5);
  });

  it.each([
    ['herb_green', 'herb_green', 'herb_gg'],
    ['herb_green', 'herb_red', 'herb_gr'],
    ['herb_red', 'herb_green', 'herb_gr'],
  ] as const)('crafts %s and %s into %s at the target', (source, target, product) => {
    const targetItem = item(target, 2, 1, { rotated: true });
    const items = [item(source, 1, 2), targetItem];
    expect(craftItems(items, '1:2', '2:1')).toEqual({
      ok: true,
      items: [expect.objectContaining({ itemId: product, row: 2, col: 1, quantity: 1 })],
    });
    expect(items[1]).toEqual(targetItem);
  });

  it('rejects invalid recipes, self-crafting and over-consumption', () => {
    const items = [item('herb_green', 0, 0), item('ammo_shell', 0, 1)];
    expect(craftItems(items, '0:0', '0:1')).toEqual({ ok: false, items });
    expect(craftItems(items, '0:0', '0:0')).toEqual({ ok: false, items });
    expect(consumeQuantity(items, '0:0', 2)).toEqual({ ok: false, items });
    expect(removeItem(items, '0:0').items).toEqual([items[1]]);
  });

  it.each([
    ['wpn_pistol', 'ammo_9mm', 6],
    ['wpn_shotgun', 'ammo_shell', 3],
  ] as const)('reloads %s from multiple matching stacks', (id, ammo, capacity) => {
    const gun = item(id, 0, 0, { loadedAmmo: 1 });
    const items = [
      gun,
      item(ammo, 1, 0),
      item(ammo, 1, 1, { quantity: capacity }),
      item('herb_green', 1, 2),
    ];
    const result = reloadWeapon(items, gun.instanceId);
    expect(result.ok).toBe(true);
    expect(result.items).toEqual([
      { ...gun, loadedAmmo: capacity },
      { ...items[2], quantity: 2 },
      items[3],
    ]);
    expect(gun.loadedAmmo).toBe(1);
    expect(reloadWeapon(result.items, gun.instanceId)).toEqual({ ok: false, items: result.items });
  });

  it('allows a partial reload and removes the depleted reserve', () => {
    const gun = item('wpn_shotgun', 0, 0);
    expect(reloadWeapon([gun, item('ammo_shell', 1, 0)], gun.instanceId)).toEqual({
      ok: true, items: [{ ...gun, loadedAmmo: 1 }],
    });
  });
});

describe('directed inventory drops', () => {
  const rounds = item('ammo_9mm', 0, 0, { quantity: 4 });
  const spare = item('ammo_9mm', 0, 1, { quantity: 13 });
  const shells = item('ammo_shell', 0, 2, { quantity: 2 });
  const pistol = item('wpn_pistol', 1, 0, { loadedAmmo: 3 });

  it('combines only up to capacity and retains source overflow', () => {
    const items = [rounds, spare];
    const result = mergeAmmoStacks(items, rounds.instanceId, spare.instanceId);
    expect(result).toEqual({ ok: true, items: [{ ...rounds, quantity: 2 }, { ...spare, quantity: 15 }] });
    expect(items).toEqual([rounds, spare]);
  });

  it('removes a depleted stack', () => {
    const target = { ...spare, quantity: 5 };
    expect(mergeAmmoStacks([rounds, target], rounds.instanceId, target.instanceId)).toEqual({
      ok: true, items: [{ ...target, quantity: 9 }],
    });
  });

  it.each([['0:0', '0:0'], ['0:0', '0:1'], ['0:0', '0:2'], ['missing', '0:0'], ['0:0', 'missing']])(
    'rejects invalid stack merge %s → %s with the original array', (source, target) => {
      const items = [rounds, { ...spare, quantity: 15 }, shells, pistol];
      const result = mergeAmmoStacks(items, source, target);
      expect(result.ok).toBe(false);
      expect(result.items).toBe(items);
    },
  );

  it('draws only from the selected ammo stack and updates the magazine', () => {
    const result = reloadWeaponFromStack([rounds, spare, pistol], rounds.instanceId, pistol.instanceId);
    expect(result).toEqual({ ok: true, items: [
      { ...rounds, quantity: 1 }, spare, { ...pistol, loadedAmmo: 6 },
    ] });
  });

  it('removes a fully used stack and accepts an empty magazine', () => {
    const emptyGun = { ...pistol, loadedAmmo: undefined };
    expect(reloadWeaponFromStack([rounds, emptyGun], rounds.instanceId, emptyGun.instanceId)).toEqual({
      ok: true, items: [{ ...pistol, loadedAmmo: 4 }],
    });
  });

  it.each([['0:2', '1:0'], ['0:0', '1:0'], ['0:0', '0:1'], ['missing', '1:0'], ['0:0', 'missing']])(
    'rejects invalid reload %s → %s with the original array', (source, target) => {
      const items = [rounds, spare, shells, { ...pistol, loadedAmmo: target === '1:0' && source === '0:0' ? 6 : 3 }];
      const result = reloadWeaponFromStack(items, source, target);
      expect(result.ok).toBe(false);
      expect(result.items).toBe(items);
    },
  );
});
