import { WEAPONS } from '../config/combat';
import { CRAFTING_RECIPES, ITEMS } from '../config/items';
import type { ItemId } from '../config/items';
import { GRID_COLS, GRID_ROWS, isWeaponId } from '../schemas/inventory';
import type { InventoryItemInstance } from '../schemas/inventory';

export { GRID_ROWS, GRID_COLS };
export type { InventoryItemInstance };
export type InventoryGrid = (string | null)[][];

interface Placement {
  row: number;
  col: number;
  rotated: boolean;
}

interface InventoryChange {
  ok: boolean;
  items: InventoryItemInstance[];
}

interface AddItemResult extends InventoryChange {
  overflowQuantity: number;
}

export function getItemFootprint(itemId: ItemId, rotated: boolean): { width: number; height: number } {
  const { width, height } = ITEMS[itemId];
  return rotated ? { width: height, height: width } : { width, height };
}

export function buildOccupancyGrid(items: InventoryItemInstance[]): InventoryGrid {
  const grid = Array.from({ length: GRID_ROWS }, () => Array<string | null>(GRID_COLS).fill(null));
  for (const item of items) {
    const { width, height } = getItemFootprint(item.itemId, item.rotated);
    for (let row = item.row; row < item.row + height; row++) {
      for (let col = item.col; col < item.col + width; col++) {
        const line = grid[row];
        if (line && col >= 0 && col < GRID_COLS) line[col] = item.instanceId;
      }
    }
  }
  return grid;
}

function fits(grid: InventoryGrid, { row, col, rotated }: Placement, itemId: ItemId): boolean {
  const { width, height } = getItemFootprint(itemId, rotated);
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) return false;
  if (row + height > GRID_ROWS || col + width > GRID_COLS) return false;
  for (let r = row; r < row + height; r++) {
    for (let c = col; c < col + width; c++) {
      if (grid[r]?.[c] !== null) return false;
    }
  }
  return true;
}

export function canPlaceItem(
  items: InventoryItemInstance[], itemId: ItemId, row: number, col: number, rotated: boolean,
  ignoreInstanceId?: string,
): boolean {
  const grid = buildOccupancyGrid(items.filter(({ instanceId }) => instanceId !== ignoreInstanceId));
  return fits(grid, { row, col, rotated }, itemId);
}

export function findFirstFit(items: InventoryItemInstance[], itemId: ItemId): Placement | null {
  const grid = buildOccupancyGrid(items);
  for (const rotated of [false, true]) {
    for (let index = 0; index < GRID_ROWS * GRID_COLS; index++) {
      const placement = { row: Math.floor(index / GRID_COLS), col: index % GRID_COLS, rotated };
      if (fits(grid, placement, itemId)) return placement;
    }
  }
  return null;
}

function nextInstanceId(items: InventoryItemInstance[], itemId: ItemId): string {
  const taken = new Set(items.map(({ instanceId }) => instanceId));
  let suffix = 1;
  while (taken.has(`${itemId}-${suffix}`)) suffix++;
  return `${itemId}-${suffix}`;
}

export function addItemToInventory(
  items: InventoryItemInstance[], itemId: ItemId, quantity: number, loadedAmmo?: number,
): AddItemResult {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new RangeError(`Rule[PICKUP_QUANTITY] 实际为 ${quantity}，请输入正安全整数`);
  }
  if (loadedAmmo !== undefined && (!isWeaponId(itemId) || !Number.isInteger(loadedAmmo)
    || loadedAmmo < 0 || loadedAmmo > WEAPONS[itemId].magazineSize)) {
    throw new RangeError(`Rule[MAGAZINE] ${itemId} 弹匣实际为 ${loadedAmmo}，请输入该武器容量内的整数`);
  }
  const { maxStack } = ITEMS[itemId];
  let remaining = quantity;
  const next = items.map((item) => {
    if (item.itemId !== itemId || !remaining || item.quantity >= maxStack) return item;
    const added = Math.min(remaining, maxStack - item.quantity);
    remaining -= added;
    return { ...item, quantity: item.quantity + added };
  });

  while (remaining > 0) {
    const placement = findFirstFit(next, itemId);
    if (!placement) break;
    const added = Math.min(remaining, maxStack);
    const magazine = isWeaponId(itemId) ? { loadedAmmo: loadedAmmo ?? 0 } : {};
    next.push({ ...placement, ...magazine, itemId, instanceId: nextInstanceId(next, itemId), quantity: added });
    remaining -= added;
  }
  return { ok: remaining === 0, items: remaining === quantity ? items : next, overflowQuantity: remaining };
}

export function moveOrRotateItem(
  items: InventoryItemInstance[], instanceId: string, row: number, col: number, rotated: boolean,
): InventoryChange {
  const item = items.find((entry) => entry.instanceId === instanceId);
  if (!item || !canPlaceItem(items, item.itemId, row, col, rotated, instanceId)) return { ok: false, items };
  return {
    ok: true,
    items: items.map((entry) => entry === item ? { ...entry, row, col, rotated } : entry),
  };
}

export function craftItems(
  items: InventoryItemInstance[], sourceInstanceId: string, targetInstanceId: string,
): InventoryChange {
  const source = items.find(({ instanceId }) => instanceId === sourceInstanceId);
  const target = items.find(({ instanceId }) => instanceId === targetInstanceId);
  if (!source || !target || source === target) return { ok: false, items };
  const recipe = CRAFTING_RECIPES.find(({ ingredients: [a, b] }) =>
    (a === source.itemId && b === target.itemId) || (b === source.itemId && a === target.itemId),
  );
  if (!recipe) return { ok: false, items };

  const remaining = items.filter((entry) => entry !== source && entry !== target);
  if (!canPlaceItem(remaining, recipe.result, target.row, target.col, false)) return { ok: false, items };
  const product = { ...target, itemId: recipe.result, quantity: 1, rotated: false };
  return { ok: true, items: items.filter((entry) => entry !== source).map((entry) => entry === target ? product : entry) };
}

export function reloadWeapon(items: InventoryItemInstance[], weaponInstanceId: string): InventoryChange {
  const weapon = items.find(({ instanceId }) => instanceId === weaponInstanceId);
  if (!weapon || !isWeaponId(weapon.itemId)) return { ok: false, items };
  const { ammoItemId, magazineSize } = WEAPONS[weapon.itemId];
  const loaded = weapon.loadedAmmo ?? 0;
  let needed = magazineSize - loaded;
  if (needed <= 0) return { ok: false, items };

  const next = items.flatMap((entry) => {
    if (entry.itemId !== ammoItemId || needed === 0) return [entry];
    const rounds = Math.min(needed, entry.quantity);
    needed -= rounds;
    return entry.quantity === rounds ? [] : [{ ...entry, quantity: entry.quantity - rounds }];
  });
  const loadedAmmo = magazineSize - needed;
  if (loadedAmmo === loaded) return { ok: false, items };
  return { ok: true, items: next.map((entry) => entry === weapon ? { ...entry, loadedAmmo } : entry) };
}

export function removeItem(items: InventoryItemInstance[], instanceId: string): InventoryChange {
  const remaining = items.filter((item) => item.instanceId !== instanceId);
  return remaining.length === items.length ? { ok: false, items } : { ok: true, items: remaining };
}

export function consumeQuantity(
  items: InventoryItemInstance[], instanceId: string, amount: number,
): InventoryChange {
  const item = items.find((entry) => entry.instanceId === instanceId);
  if (!item || !Number.isSafeInteger(amount) || amount <= 0 || amount > item.quantity) return { ok: false, items };
  if (item.quantity === amount) return removeItem(items, instanceId);
  return {
    ok: true,
    items: items.map((entry) => entry === item ? { ...entry, quantity: entry.quantity - amount } : entry),
  };
}

export function mergeAmmoStacks(
  items: InventoryItemInstance[], sourceInstanceId: string, targetInstanceId: string,
): InventoryChange {
  const source = items.find(({ instanceId }) => instanceId === sourceInstanceId);
  const target = items.find(({ instanceId }) => instanceId === targetInstanceId);
  if (!source || !target || source === target || source.itemId !== target.itemId) return { ok: false, items };
  const { category, maxStack } = ITEMS[source.itemId];
  if (category !== 'ammo' || target.quantity >= maxStack) return { ok: false, items };

  const amount = Math.min(source.quantity, maxStack - target.quantity);
  const change = consumeQuantity(items, sourceInstanceId, amount);
  return { ok: true, items: change.items.map((entry) => entry === target
    ? { ...entry, quantity: entry.quantity + amount } : entry) };
}

export function reloadWeaponFromStack(
  items: InventoryItemInstance[], ammoInstanceId: string, weaponInstanceId: string,
): InventoryChange {
  const ammo = items.find(({ instanceId }) => instanceId === ammoInstanceId);
  const weapon = items.find(({ instanceId }) => instanceId === weaponInstanceId);
  if (!ammo || !weapon || !isWeaponId(weapon.itemId)) return { ok: false, items };
  const { ammoItemId, magazineSize } = WEAPONS[weapon.itemId];
  const loaded = weapon.loadedAmmo ?? 0;
  if (ammo.itemId !== ammoItemId || loaded >= magazineSize) return { ok: false, items };

  const amount = Math.min(ammo.quantity, magazineSize - loaded);
  const change = consumeQuantity(items, ammoInstanceId, amount);
  return { ok: true, items: change.items.map((entry) => entry === weapon
    ? { ...entry, loadedAmmo: loaded + amount } : entry) };
}

export function addItemAt(
  items: InventoryItemInstance[], pickup: Pick<InventoryItemInstance, 'itemId' | 'quantity' | 'loadedAmmo'>,
  { row, col, rotated }: Placement,
): AddItemResult {
  const { itemId, quantity, loadedAmmo } = pickup;
  const { category, maxStack } = ITEMS[itemId];
  const grid = buildOccupancyGrid(items);
  const targetId = grid[row]?.[col];
  if (targetId === null && fits(grid, { row, col, rotated }, itemId)) {
    const added = Math.min(quantity, maxStack);
    const magazine = isWeaponId(itemId) ? { loadedAmmo: loadedAmmo ?? 0 } : {};
    const instance = { row, col, rotated, instanceId: nextInstanceId(items, itemId), itemId, quantity: added, ...magazine };
    return { ok: true, items: [...items, instance], overflowQuantity: quantity - added };
  }
  const target = items.find((item) => item.instanceId === targetId);
  if (category !== 'ammo' || target?.itemId !== itemId || target.quantity >= maxStack) {
    return { ok: false, items, overflowQuantity: quantity };
  }
  const added = Math.min(quantity, maxStack - target.quantity);
  return {
    ok: true, overflowQuantity: quantity - added,
    items: items.map((item) => item === target ? { ...item, quantity: item.quantity + added } : item),
  };
}
