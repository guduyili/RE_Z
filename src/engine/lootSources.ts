import type { LootDrop } from '../config/level';
import type { PendingPickup } from '../schemas/inventory';

export function lootSourceId(id: string, { itemId }: LootDrop): string {
  return `${id}:${itemId}`;
}

export function isLootRemaining(
  id: string, collectedIds: readonly string[], returnedLoot: Readonly<Record<string, PendingPickup>>,
): boolean {
  return Object.hasOwn(returnedLoot, id) || !collectedIds.includes(id);
}
