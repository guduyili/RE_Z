import type { RapierCollider, useRapier } from '@react-three/rapier';
import { audioManager } from '../audio/AudioManager';
import { COLLISION, EMERGENCY_SHOVE } from '../config/combat';
import { findRoomAt } from '../config/level';
import type { ZombieId } from '../config/zombies';
import { SHOVE_ANIMATION_SEC } from '../engine/combatFxPool';
import { escapeGrapple } from '../engine/immersion';
import { runtimeState } from '../engine/runtimeState';
import type { Position } from '../engine/runtimeState';
import { getZombieBlockingRadius, resolveEmergencyShove, setZombieState } from '../engine/zombieCombat';
import type { ZombieRuntime } from '../engine/zombieCombat';
import { useGameStore } from '../store/useGameStore';

type PhysicsContext = Pick<ReturnType<typeof useRapier>, 'world' | 'rapier'>;

export function syncZombieCollider(collider: RapierCollider, zombie: ZombieRuntime): void {
  const radius = zombie.spawned ? getZombieBlockingRadius(zombie.state) : 0;
  const enabled = radius > 0;
  if (collider.isEnabled() !== enabled) collider.setEnabled(enabled);
  if (enabled && Math.abs(collider.radius() - radius) > 1e-5) collider.setRadius(radius);
}

export function hasZombieLineOfSight({ world, rapier }: PhysicsContext, from: Position, to: Position): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= 1e-6) return true;
  const ray = new rapier.Ray({ x: from.x, y: 0.78, z: from.z }, { x: dx / distance, y: 0, z: dz / distance });
  return !world.castRay(ray, distance, true, rapier.QueryFilterFlags.ONLY_FIXED);
}

function applyKnockback({ world, rapier }: PhysicsContext, position: Position, velocity: Position): void {
  const origin = { ...position, y: position.y + 0.82 };
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const cast = world.castShape(
    origin, rotation, velocity, new rapier.Capsule(0.35, COLLISION.zombieRadius), 0.01, 1, false,
    rapier.QueryFilterFlags.ONLY_FIXED,
  );
  const travel = cast?.time_of_impact ?? 1;
  const steps = Math.ceil(travel * EMERGENCY_SHOVE.knockbackMeters / 0.1);
  let allowed = 0;
  for (let index = 1; index <= steps; index++) {
    const fraction = travel * index / steps;
    const room = findRoomAt(position.x + velocity.x * fraction, position.z + velocity.z * fraction);
    if (!room || room === 'R04') break;
    allowed = fraction;
  }
  position.x += velocity.x * allowed;
  position.z += velocity.z * allowed;
}

export function publishZombieHit(zombie: ZombieRuntime): void {
  const { id, hp, awake, state } = zombie;
  useGameStore.getState().syncZombieSnapshot(id, { hp, awake });
  audioManager.playSfx(state === 'DEAD' ? 'zombieDeath' : state === 'KNEEL' ? 'zombieKneel' : 'zombieHit');
}

function repelAttacker(physics: PhysicsContext, zombie: ZombieRuntime): ZombieId[] {
  if (!zombie.spawned || zombie.hp <= 0) return [];
  const { playerPosition, yaw } = runtimeState;
  const dx = zombie.position.x - playerPosition.x;
  const dz = zombie.position.z - playerPosition.z;
  const distance = Math.hypot(dx, dz);
  const strength = EMERGENCY_SHOVE.knockbackMeters;
  applyKnockback(physics, zombie.position, {
    x: strength * (distance ? dx / distance : -Math.sin(yaw)), y: 0,
    z: strength * (distance ? dz / distance : -Math.cos(yaw)),
  });
  setZombieState(zombie, 'HIT_STAGGER', EMERGENCY_SHOVE.staggerSec);
  zombie.damagePulse++;
  audioManager.playSfx('zombieHit');
  return [zombie.id];
}

export function performEmergencyShove(physics: PhysicsContext): ZombieId[] {
  if (useGameStore.getState().mode !== 'PLAYING') return [];
  const { playerPosition, yaw, zombies, grapple } = runtimeState;
  if (!grapple.active && runtimeState.shoveCooldownRemaining > 0) return [];
  runtimeState.shoveCooldownRemaining = EMERGENCY_SHOVE.cooldownSec;
  runtimeState.shoveAnimRemaining = SHOVE_ANIMATION_SEC;
  audioManager.playSfx('shoveWhoosh');
  const escape = escapeGrapple(grapple);
  if (escape.escaped) return repelAttacker(physics, zombies[escape.zombieId]);
  const candidates = Object.values(zombies).filter(({ position, hp, spawned }) =>
    spawned && hp > 0 && Math.hypot(position.x - playerPosition.x, position.z - playerPosition.z) <= EMERGENCY_SHOVE.rangeMeters
    && hasZombieLineOfSight(physics, playerPosition, position),
  );
  const hits = resolveEmergencyShove(playerPosition, yaw, candidates);
  for (const { id, knockback } of hits) {
    const zombie = zombies[id];
    applyKnockback(physics, zombie.position, knockback);
    publishZombieHit(zombie);
  }
  return hits.map(({ id }) => id);
}
