import type { WeaponId } from '../config/combat';
import { WEAPONS } from '../config/combat';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';

export function equipPlayerWeapon(weapon: WeaponId): void {
  const game = useGameStore.getState();
  if (game.equippedWeapon === weapon) return;
  if (!useInventoryStore.getState().items.some(({ itemId }) => itemId === weapon)) return;
  runtimeState.reloadCooldownRemaining = 0;
  game.equipWeapon(weapon);
}

export function beginReload(): void {
  if (runtimeState.reloadCooldownRemaining > 0) return;
  const { equippedWeapon } = useGameStore.getState();
  const { items } = useInventoryStore.getState();
  const config = WEAPONS[equippedWeapon];
  const active = items.find(({ itemId }) => itemId === equippedWeapon);
  if (active && (active.loadedAmmo ?? 0) < config.magazineSize && items.some(({ itemId }) => itemId === config.ammoItemId)) {
    runtimeState.reloadCooldownRemaining = config.reloadSec;
  }
}
