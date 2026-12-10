import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { WEAPONS } from '../config/combat';
import { ITEMS } from '../config/items';
import type { ItemDefinition, ItemId } from '../config/items';
import {
  addItemAt, addItemToInventory, canPlaceItem, consumeQuantity, craftItems, mergeAmmoStacks, moveOrRotateItem,
  reloadWeapon, reloadWeaponFromStack, removeItem,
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
  mergeStacks: (sourceInstanceId: string, targetInstanceId: string) => boolean;
  reloadFromAmmoStack: (ammoInstanceId: string, weaponInstanceId: string) => boolean;
  reloadWeaponById: (instanceId: string) => boolean;
  reloadActiveWeapon: () => boolean;
  consumeFuse: () => boolean;
  placePendingPickup: (row: number, col: number, rotated: boolean) => boolean;
  autoClaimPendingPickup: () => boolean;
  returnPendingPickupToWorld: () => void;
  consumeShotFromEquipped: () => boolean;
  useHerb: (instanceId: string) => boolean;
  moveToStorage: (instanceId: string) => boolean;
  takeFromStorage: (instanceId: string) => boolean;
  discardItem: (instanceId: string) => boolean;
  clearPendingPickup: () => void;
  resetInventory: () => void;
}

type InventoryState = InventorySave & { returnedLoot: Record<string, PendingPickup> };
type InventoryStore = InventoryState & InventoryActions;

function initialInventory(): InventoryState {
  return {
    items: [{
      instanceId: 'wpn_pistol-1', itemId: 'wpn_pistol', row: 0, col: 0, rotated: false,
      quantity: 1, loadedAmmo: WEAPONS.wpn_pistol.magazineSize,
    }],
    storageItems: [], pendingPickup: null, returnedLoot: {},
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

type SetInventory = (update: Partial<InventoryState>) => void;
type GetInventory = () => InventoryStore;

function pendingAfterPlacement(pickup: PendingPickup, remainder: number): PendingPickup | null {
  if (remainder === 0) return null;
  const { itemId, sourceId, loadedAmmo } = pickup;
  return { itemId, sourceId, loadedAmmo, quantity: remainder };
}

function createPickupAction(set: SetInventory, get: GetInventory): InventoryActions['pickupItem'] {
  return (itemId, quantity, sourceId, loadedAmmo) => {
    const { items, pendingPickup, returnedLoot } = get();
    const game = useGameStore.getState();
    if (pendingPickup) {
      openPendingInventory();
      return false;
    }
    const returned = sourceId && Object.hasOwn(returnedLoot, sourceId) ? returnedLoot[sourceId] : undefined;
    if (returned && returned.itemId !== itemId) return false;
    if (!returned && sourceId && game.flags.collectedLootIds.includes(sourceId)) return false;

    const requested = returned?.quantity ?? quantity;
    const magazine = returned?.loadedAmmo ?? loadedAmmo;
    const result = addItemToInventory(items, itemId, requested, magazine);
    const pending: PendingPickup | null = result.overflowQuantity > 0 ? {
      itemId, quantity: result.overflowQuantity,
      ...(sourceId === undefined ? {} : { sourceId }),
      ...(magazine === undefined ? {} : { loadedAmmo: magazine }),
      ...(sourceId && result.overflowQuantity === requested && (!returned || returned.intact) ? { intact: true } : {}),
    } : null;
    const remainingLoot = { ...returnedLoot };
    if (sourceId && returned) delete remainingLoot[sourceId];
    set({ items: result.items, pendingPickup: pending, returnedLoot: remainingLoot });
    if (sourceId) game.markLootCollected(sourceId);
    if (pending) openPendingInventory();
    return result.ok;
  };
}

function createPendingActions(set: SetInventory, get: GetInventory) {
  const returnPendingPickupToWorld = () => {
    const { pendingPickup, returnedLoot } = get();
    if (!pendingPickup) return;
    const { sourceId, intact } = pendingPickup;
    if (!sourceId) {
      set({ pendingPickup: null });
      return;
    }
    set({ pendingPickup: null, returnedLoot: { ...returnedLoot, [sourceId]: pendingPickup } });
    if (intact) useGameStore.getState().unmarkLootCollected(sourceId);
  };

  return {
    placePendingPickup: (row, col, rotated) => {
      const { items, pendingPickup } = get();
      if (!pendingPickup) return false;
      const change = addItemAt(items, pendingPickup, { row, col, rotated });
      if (!change.ok) return false;
      set({ items: change.items, pendingPickup: pendingAfterPlacement(pendingPickup, change.overflowQuantity) });
      return true;
    },
    autoClaimPendingPickup: () => {
      const { items, pendingPickup } = get();
      if (!pendingPickup) return false;
      const { itemId, quantity, loadedAmmo } = pendingPickup;
      const change = addItemToInventory(items, itemId, quantity, loadedAmmo);
      if (change.overflowQuantity === quantity) return false;
      set({ items: change.items, pendingPickup: pendingAfterPlacement(pendingPickup, change.overflowQuantity) });
      return change.ok;
    },
    returnPendingPickupToWorld,
    clearPendingPickup: returnPendingPickupToWorld,
  } satisfies Partial<InventoryActions>;
}

function createInventoryActions(set: SetInventory, get: GetInventory) {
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
    mergeStacks: (source, target) => commit(mergeAmmoStacks(get().items, source, target)),
    reloadFromAmmoStack: (ammo, weapon) => commit(reloadWeaponFromStack(get().items, ammo, weapon)),
    reloadWeaponById: (instanceId) => commit(reloadWeapon(get().items, instanceId)),
    consumeFuse: () => {
      const { items } = get();
      const fuse = items.find(({ itemId }) => itemId === 'key_fuse');
      return fuse ? commit(consumeQuantity(items, fuse.instanceId, 1)) : false;
    },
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
    discardItem: (instanceId) => {
      const { items } = get();
      const item = items.find((entry) => entry.instanceId === instanceId);
      if (item && ITEMS[item.itemId].category === 'key') {
        useGameStore.getState().showToast('关键道具不可丢弃');
        return false;
      }
      return commit(removeItem(items, instanceId));
    },
    resetInventory: () => set(initialInventory()),
  } satisfies Partial<InventoryActions>;
}

export const useInventoryStore = create<InventoryStore>()(persist((set, get) => ({
  ...initialInventory(),
  ...createInventoryActions(set, get),
  ...createPendingActions(set, get),
}), {
  name: 're-z-inventory',
  storage: createJSONStorage(() => safeStorage),
  partialize: ({ items, storageItems, pendingPickup, returnedLoot }): InventorySave => ({
    items, storageItems, pendingPickup, returnedLoot,
  }),
  merge: (saved, current) => {
    if (!isInventorySave(saved) || !isValidLayout(saved.items) || !isValidLayout(saved.storageItems)) return current;
    const { items, storageItems, pendingPickup, returnedLoot = {} } = saved;
    return { ...current, items, storageItems, pendingPickup, returnedLoot };
  },
}));
