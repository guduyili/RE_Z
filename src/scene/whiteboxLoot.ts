import { PROPS, SAFE_CONTENTS_R03, WALKIE_R02 } from '../config/level';
import { audioManager } from '../audio/AudioManager';
import { WEAPONS } from '../config/combat';
import { ITEMS } from '../config/items';
import type { ItemDefinition } from '../config/items';
import type { LootDrop, Prop } from '../config/level';
import { evaluateDynamicDifficulty } from '../engine/dynamicDifficulty';
import { isLootRemaining, lootSourceId } from '../engine/lootSources';
import { useGameStore } from '../store/useGameStore';
import type { PendingPickup } from '../schemas/inventory';
import { useInventoryStore } from '../store/useInventoryStore';

export function propHasLoot(
  prop: Prop, collectedIds: readonly string[], returnedLoot: Record<string, PendingPickup>,
): boolean {
  return prop.loot?.some((drop) =>
    isLootRemaining(lootSourceId(prop.lootSource ?? prop.id, drop), collectedIds, returnedLoot)) ?? false;
}

export function visibleLevelProps(
  safeOpened: boolean, collected: readonly string[], returned: Record<string, PendingPickup>,
): Prop[] {
  return PROPS.filter((prop) => {
    if (prop.solid || prop.id === WALKIE_R02.id || (prop.id === SAFE_CONTENTS_R03.id && !safeOpened)) return false;
    return !prop.loot || propHasLoot(prop, collected, returned);
  });
}

function pickupBlocked(): boolean {
  if (!useInventoryStore.getState().pendingPickup) return false;
  const game = useGameStore.getState();
  if (game.mode === 'PLAYING') game.toggleInventory();
  game.showToast('请先整理待拾取物品');
  return true;
}

function takeLoot(id: string, loot: readonly LootDrop[]): void {
  if (pickupBlocked()) return;
  const game = useGameStore.getState();
  const found: string[] = [];
  for (const drop of loot) {
    const sourceId = lootSourceId(id, drop);
    const { returnedLoot, pickupItem } = useInventoryStore.getState();
    const returned = Object.hasOwn(returnedLoot, sourceId) ? returnedLoot[sourceId] : undefined;
    if (!returned && game.flags.collectedLootIds.includes(sourceId)) continue;
    const quantity = returned?.quantity ?? drop.quantity;
    const complete = pickupItem(drop.itemId, quantity, sourceId);
    const obtained = quantity - (useInventoryStore.getState().pendingPickup?.quantity ?? 0);
    if (obtained > 0) found.push(`${ITEMS[drop.itemId].name} ×${obtained}`);
    if (!complete) break;
  }
  const pending = useInventoryStore.getState().pendingPickup;
  if (found.length > 0) audioManager.playSfx('pickupChime');
  const message = found.length > 0 ? `已拾取 ${found.join('、')}` : '';
  if (pending) {
    const remainder = `${ITEMS[pending.itemId].name} ×${pending.quantity} 待整理`;
    game.showToast(message ? `${message}。背包空间不足，${remainder}` : `背包空间不足，${remainder}`);
  } else if (message) {
    game.showToast(message);
  }
}

export function takePropLoot(prop: Prop): void {
  if (prop.requiresPower && !useGameStore.getState().openGunCabinet()) return;
  takeLoot(prop.lootSource ?? prop.id, prop.loot ?? []);
}

export function getRemainingThreat() {
  let remainingEnemiesTotalHp = 0;
  let remainingEnemiesCount = 0;
  for (const { hp } of Object.values(useGameStore.getState().zombies)) {
    if (hp <= 0) continue;
    remainingEnemiesTotalHp += hp;
    remainingEnemiesCount++;
  }
  return { remainingEnemiesTotalHp, remainingEnemiesCount };
}

export function evaluateCurrentDifficulty() {
  const input = {
    totalPistolAmmo: 0, totalShotgunShells: 0, herbHealEquivalent: 0,
    currentHp: useGameStore.getState().hp, ...getRemainingThreat(),
  };
  for (const item of useInventoryStore.getState().items) {
    if (item.itemId === 'ammo_9mm' || item.itemId === 'wpn_pistol') {
      input.totalPistolAmmo += item.itemId === WEAPONS.wpn_pistol.ammoItemId ? item.quantity : item.loadedAmmo ?? 0;
    }
    if (item.itemId === 'ammo_shell' || item.itemId === 'wpn_shotgun') {
      input.totalShotgunShells += item.itemId === WEAPONS.wpn_shotgun.ammoItemId ? item.quantity : item.loadedAmmo ?? 0;
    }
    const definition: ItemDefinition = ITEMS[item.itemId];
    if (definition.category === 'consumable') input.herbHealEquivalent += (definition.heal ?? 0) * item.quantity;
  }
  return evaluateDynamicDifficulty(input);
}

function evaluateDrawerLoot(): LootDrop {
  return evaluateCurrentDifficulty().overrideLoot ?? { itemId: 'ammo_9mm', quantity: 2 };
}

export function returnedDrawerLoot(drawerId: string): LootDrop | undefined {
  return Object.values(useInventoryStore.getState().returnedLoot)
    .find(({ sourceId }) => sourceId?.startsWith(`${drawerId}:`));
}

export function openDrawer(drawerId: string): void {
  if (pickupBlocked()) return;
  const game = useGameStore.getState();
  const returned = returnedDrawerLoot(drawerId);
  if (game.flags.openedDrawers.includes(drawerId) && !returned) return;
  const loot = returned ?? evaluateDrawerLoot();
  game.markDrawerOpened(drawerId);
  takeLoot(drawerId, [loot]);
}
