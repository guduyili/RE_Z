import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { WEAPONS } from '../config/combat';
import { ITEMS } from '../config/items';
import type { ItemDefinition, ItemId } from '../config/items';
import {
  addItemToInventory, canPlaceItem, consumeQuantity, craftItems, moveOrRotateItem, reloadWeapon, removeItem,
} from '../engine/gridLogic';
import { isInventorySave } from '../schemas/inventory';
import type { InventoryItemInstance, InventorySave, PendingPickup } from '../schemas/inventory';
import { safeStorage } from './storage';
import { useGameStore } from './useGameStore';

type InventoryArea = 'items' | 'storageItems';

interface InventoryActions {
  pickupItem: (itemId: ItemId, quantity: number, sourceId?: string, loadedAmmo?: number) => boolean;
  moveOrRotate: (instanceId: string, row: number, col: number, rotated: boolean) => boolean;
  craft: (sourceInstanceId: string, targetInstanceId: string) => boolean;
  reloadActiveWeapon: () => boolean;
  consumeShotFromEquipped: () => boolean;
  useHerb: (instanceId: string) => boolean;
  moveToStorage: (instanceId: string) => boolean;
  takeFromStorage: (instanceId: string) => boolean;
  discardItem: (instanceId: string) => boolean;
  clearPendingPickup: () => void;
  resetInventory: () => void;
}

type InventoryStore = InventorySave & InventoryActions;

function initialInventory(): InventorySave {
  return {
    items: [{
      instanceId: 'wpn_pistol-1', itemId: 'wpn_pistol', row: 0, col: 0, rotated: false,
      quantity: 1, loadedAmmo: WEAPONS.wpn_pistol.magazineSize,
    }],
    storageItems: [], pendingPickup: null,
  };
}

function isValidLayout(items: InventoryItemInstance[]): boolean {
  const placed: InventoryItemInstance[] = [];
  for (const item of items) {
    if (placed.some(({ instanceId }) => instanceId === item.instanceId)
      || !canPlaceItem(placed, item.itemId, item.row, item.col, item.rotated)) return false;
    placed.push(item);
  }
  return true;
}

function openPendingInventory(): void {
  const { mode, toggleInventory } = useGameStore.getState();
  if (mode === 'PLAYING' || mode === 'STORAGE') toggleInventory();
}

type SetInventory = (update: Partial<InventorySave>) => void;
type GetInventory = () => InventoryStore;

function createPickupAction(set: SetInventory, get: GetInventory): InventoryActions['pickupItem'] {
  return (itemId, quantity, sourceId, loadedAmmo) => {
    const { items, pendingPickup } = get();
    const game = useGameStore.getState();
    if (pendingPickup) {
      openPendingInventory();
      return false;
    }
    if (sourceId && game.flags.collectedLootIds.includes(sourceId)) return false;

    const result = addItemToInventory(items, itemId, quantity, loadedAmmo);
    const pending: PendingPickup | null = result.overflowQuantity > 0
      ? { itemId, quantity: result.overflowQuantity, ...(sourceId === undefined ? {} : { sourceId }) }
      : null;
    set({ items: result.items, pendingPickup: pending });
    if (sourceId) game.markLootCollected(sourceId);
    if (pending) openPendingInventory();
    return result.ok;
  };
}

function createInventoryActions(set: SetInventory, get: GetInventory): InventoryActions {
  const equippedItem = (): InventoryItemInstance | undefined => {
    const { equippedWeapon } = useGameStore.getState();
    return get().items.find(({ itemId }) => itemId === equippedWeapon);
  };

  const commit = (change: { ok: boolean; items: InventoryItemInstance[] }): boolean => {
    if (change.ok) set({ items: change.items });
    return change.ok;
  };

  const transfer = (instanceId: string, from: InventoryArea, to: InventoryArea): boolean => {
    const state = get();
    const item = state[from].find((entry) => entry.instanceId === instanceId);
    if (!item) return false;
    const added = addItemToInventory(state[to], item.itemId, item.quantity, item.loadedAmmo);
    if (!added.ok) return false;
    set({ [from]: removeItem(state[from], instanceId).items, [to]: added.items });
    return true;
  };

  return {
    pickupItem: createPickupAction(set, get),
    moveOrRotate: (instanceId, row, col, rotated) => commit(moveOrRotateItem(get().items, instanceId, row, col, rotated)),
    craft: (source, target) => commit(craftItems(get().items, source, target)),
    reloadActiveWeapon: () => {
      const weapon = equippedItem();
      return weapon ? commit(reloadWeapon(get().items, weapon.instanceId)) : false;
    },
    consumeShotFromEquipped: () => {
      const weapon = equippedItem();
      const loadedAmmo = weapon?.loadedAmmo ?? 0;
      if (!weapon || loadedAmmo <= 0) return false;
      set({ items: get().items.map((item) => item === weapon ? { ...item, loadedAmmo: loadedAmmo - 1 } : item) });
      return true;
    },
    useHerb: (instanceId) => {
      const { items } = get();
      const item = items.find((entry) => entry.instanceId === instanceId);
      if (!item) return false;
      const definition: ItemDefinition = ITEMS[item.itemId];
      if (definition.category !== 'consumable' || !definition.heal) return false;
      const change = consumeQuantity(items, instanceId, 1);
      if (!change.ok || !useGameStore.getState().healPlayer(definition.heal, definition.damageReduction?.durationSec)) {
        return false;
      }
      return commit(change);
    },
    moveToStorage: (instanceId) => transfer(instanceId, 'items', 'storageItems'),
    takeFromStorage: (instanceId) => transfer(instanceId, 'storageItems', 'items'),
    discardItem: (instanceId) => commit(removeItem(get().items, instanceId)),
    clearPendingPickup: () => set({ pendingPickup: null }),
    resetInventory: () => set(initialInventory()),
  };
}

export const useInventoryStore = create<InventoryStore>()(persist((set, get) => ({
  ...initialInventory(),
  ...createInventoryActions(set, get),
}), {
  name: 're-z-inventory',
  storage: createJSONStorage(() => safeStorage),
  partialize: ({ items, storageItems, pendingPickup }): InventorySave => ({ items, storageItems, pendingPickup }),
  merge: (saved, current) => {
    if (!isInventorySave(saved) || !isValidLayout(saved.items) || !isValidLayout(saved.storageItems)) return current;
    const { items, storageItems, pendingPickup } = saved;
    return { ...current, items, storageItems, pendingPickup };
  },
}));
