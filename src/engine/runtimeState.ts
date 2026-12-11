import { FOCUS } from '../config/combat';
import type { HitZone } from '../config/combat';
import { PLAYER_SPAWN } from '../config/level';
import type { RoomId } from '../config/level';
import { mapZombies } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import type { ZombieSnapshot } from '../schemas/game';
import { createZombieRuntime } from './zombieCombat';
import type { ZombieRuntime } from './zombieCombat';

export interface Position {
  x: number;
  y: number;
  z: number;
}

interface HitMarker extends Position {
  atMs: number;
  hitZone: HitZone | null;
}

interface RuntimeState {
  playerPosition: Position;
  yaw: number;
  pitch: number;
  horizontalSpeed: number;
  isSprinting: boolean;
  isAiming: boolean;
  isFocused: boolean;
  focusProgress: number;
  crosshairRadiusPx: number;
  shoveCooldownRemaining: number;
  fireCooldownRemaining: number;
  reloadCooldownRemaining: number;
  flashlightOn: boolean;
  currentRoomId: RoomId;
  isPointerLocked: boolean;
  lastPointerUnlockTime: number;
  pointerLockNeedsClick: boolean;
  lastHitMarker: HitMarker | null;
  resetCount: number;
  zombies: Record<ZombieId, ZombieRuntime>;
}

function initialRuntime(): RuntimeState {
  const [x, y, z] = PLAYER_SPAWN.position;
  return {
    playerPosition: { x, y, z }, yaw: PLAYER_SPAWN.yaw, pitch: PLAYER_SPAWN.pitch, horizontalSpeed: 0,
    isSprinting: false, isAiming: false, isFocused: false, focusProgress: 0,
    crosshairRadiusPx: FOCUS.radiusMaxPx, shoveCooldownRemaining: 0, fireCooldownRemaining: 0,
    reloadCooldownRemaining: 0, flashlightOn: true, currentRoomId: 'R01', isPointerLocked: false,
    zombies: mapZombies((id) => createZombieRuntime(id)),
    lastPointerUnlockTime: -Infinity, pointerLockNeedsClick: false, lastHitMarker: null, resetCount: 0,
  };
}

export const runtimeState = initialRuntime();

export function resetRuntimeState(): void {
  const resetCount = runtimeState.resetCount + 1;
  Object.assign(runtimeState, initialRuntime(), { resetCount });
}

export function restoreZombieRuntime(snapshots: Record<ZombieId, ZombieSnapshot>): void {
  runtimeState.zombies = mapZombies((id) => createZombieRuntime(id, snapshots[id]));
}
