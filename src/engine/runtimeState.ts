import { FOCUS, WEAPONS } from '../config/combat';
import type { HitZone } from '../config/combat';
import { PLAYER_SPAWN } from '../config/level';
import type { DoorId, RoomId } from '../config/level';
import { mapZombies } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import type { ZombieSnapshot } from '../schemas/game';
import { createBulletDecalPool, createCombatFeedback, createImpactParticlePool, createShellCasingPool } from './combatFxPool';
import type { CombatFeedback, Position } from './combatFxPool';
import { createGrappleState, createHeadBobState } from './immersion';
import { createZombieRuntime } from './zombieCombat';
import type { ZombieRuntime } from './zombieCombat';

export type { Position } from './combatFxPool';

interface HitMarker extends Position {
  atMs: number;
  hitZone: HitZone | null;
}

function initialVirtualInput() {
  return {
    moveX: 0, moveY: 0, sprint: false, lookYawDelta: 0, lookPitchDelta: 0,
    aimActive: false, shotQueued: false, shoveQueued: false, reloadQueued: false,
  };
}

interface RuntimeState extends CombatFeedback {
  doorProgress: Record<DoorId, number>;
  perfStats: { fps: number; drawCalls: number; triangles: number; geometries: number; textures: number };
  virtualInput: ReturnType<typeof initialVirtualInput>;
  playerPosition: Position;
  yaw: number;
  pitch: number;
  horizontalSpeed: number;
  headBob: ReturnType<typeof createHeadBobState>;
  grapple: ReturnType<typeof createGrappleState>;
  breathPhase: number;
  lastHeartbeatMs: number;
  lastEmptyToastMs: number;
  shellCasings: ReturnType<typeof createShellCasingPool>;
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
  muzzlePosition: Position;
  muzzleFlash: { active: boolean; atMs: number; durationMs: number; scale: number; roll: number };
  tracers: { start: Position; end: Position; atMs: number; durationMs: number }[];
  bulletDecals: ReturnType<typeof createBulletDecalPool>;
  impactParticles: ReturnType<typeof createImpactParticlePool>;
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
    doorProgress: { DOOR_EXIT_R01: 0, DOOR_LATCH_R02: 0, DOOR_POWER_R06: 0, DOOR_SHORTCUT_R06: 0 },
    perfStats: { fps: 0, drawCalls: 0, triangles: 0, geometries: 0, textures: 0 },
    virtualInput: initialVirtualInput(),
    zombies: mapZombies((id) => createZombieRuntime(id)),
    lastPointerUnlockTime: -Infinity, pointerLockNeedsClick: false, lastHitMarker: null, resetCount: 0,
    ...createCombatFeedback(),
    headBob: createHeadBobState(), grapple: createGrappleState(), breathPhase: 0,
    lastHeartbeatMs: -Infinity, lastEmptyToastMs: -Infinity, shellCasings: createShellCasingPool(),
    muzzlePosition: { x: 0, y: 0, z: 0 },
    muzzleFlash: { active: false, atMs: 0, durationMs: 0, scale: 0, roll: 0 },
    tracers: Array.from({ length: WEAPONS.wpn_shotgun.pellets }, () => ({
      start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 0, z: 0 }, atMs: 0, durationMs: 0,
    })),
    bulletDecals: createBulletDecalPool(),
    impactParticles: createImpactParticlePool(),
  };
}

export const runtimeState = initialRuntime();

export function clearVirtualInput(): void {
  Object.assign(runtimeState.virtualInput, initialVirtualInput());
}

export function resetRuntimeState(): void {
  const resetCount = runtimeState.resetCount + 1;
  Object.assign(runtimeState, initialRuntime(), { resetCount });
}

export function restoreZombieRuntime(snapshots: Record<ZombieId, ZombieSnapshot>): void {
  runtimeState.zombies = mapZombies((id) => createZombieRuntime(id, snapshots[id]));
}
