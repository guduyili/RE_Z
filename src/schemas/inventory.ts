import { WEAPONS } from '../config/combat';
import type { WeaponId } from '../config/combat';
import { isItemId, ITEMS } from '../config/items';
import type { ItemId } from '../config/items';
import { isRecord, isIntegerBetween } from './primitives';

export const GRID_ROWS = 4;
export const GRID_COLS = 6;

export interface InventoryItemInstance {
  instanceId: string;
  itemId: ItemId;
  row: number;
  col: number;
  rotated: boolean;
  quantity: number;
  loadedAmmo?: number;
}

export interface PendingPickup {
  itemId: ItemId;
  quantity: number;
  sourceId?: string;
  intact?: true;
  loadedAmmo?: number;
}

export function isWeaponId(value: unknown): value is WeaponId {
  return value === 'wpn_pistol' || value === 'wpn_shotgun';
}

export function isInventoryItem(value: unknown): value is InventoryItemInstance {
  if (!isRecord(value) || !isItemId(value.itemId)) return false;
  const definition = ITEMS[value.itemId];
  const width = value.rotated ? definition.height : definition.width;
  const height = value.rotated ? definition.width : definition.height;
  return typeof value.instanceId === 'string' && value.instanceId.length > 0
    && typeof value.rotated === 'boolean'
    && isIntegerBetween(value.row, 0, GRID_ROWS - height)
    && isIntegerBetween(value.col, 0, GRID_COLS - width)
    && isIntegerBetween(value.quantity, 1, definition.maxStack)
    && (value.loadedAmmo === undefined || (isWeaponId(value.itemId)
      && isIntegerBetween(value.loadedAmmo, 0, WEAPONS[value.itemId].magazineSize)));
}

export function isPendingPickup(value: unknown): value is PendingPickup {
  return isRecord(value) && isItemId(value.itemId)
    && isIntegerBetween(value.quantity, 1, Number.MAX_SAFE_INTEGER)
    && (value.sourceId === undefined || typeof value.sourceId === 'string')
    && (value.intact === undefined || (value.intact === true && typeof value.sourceId === 'string'))
    && (value.loadedAmmo === undefined || (isWeaponId(value.itemId)
      && isIntegerBetween(value.loadedAmmo, 0, WEAPONS[value.itemId].magazineSize)));
}

export interface InventorySave {
  items: InventoryItemInstance[];
  storageItems: InventoryItemInstance[];
  pendingPickup: PendingPickup | null;
  returnedLoot?: Record<string, PendingPickup>;
}

export function isInventorySave(value: unknown): value is InventorySave {
  return isRecord(value) && Array.isArray(value.items) && value.items.every(isInventoryItem)
    && Array.isArray(value.storageItems) && value.storageItems.every(isInventoryItem)
    && (value.pendingPickup === null || isPendingPickup(value.pendingPickup))
    && (value.returnedLoot === undefined || (isRecord(value.returnedLoot)
      && Object.entries(value.returnedLoot).every(([id, item]) => isPendingPickup(item) && item.sourceId === id)));
}
