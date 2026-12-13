import { COLLISION, DYNAMIC_DIFFICULTY, EMERGENCY_SHOVE, FOCUS, HIT_ZONES, KNEE_STAGGER, WEAPONS } from '../config/combat';
import type { HitZone, WeaponId } from '../config/combat';
import { ZOMBIES } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import type { ZombieSnapshot } from '../schemas/game';
import type { Position } from './runtimeState';

export type ZombieState = 'IDLE' | 'PLAY_DEAD' | 'RISING' | 'CHASE' | 'HIT_STAGGER' | 'KNEEL' | 'ATTACK' | 'DEAD';

export const ZOMBIE_TIMING = { rise: 1, headStagger: 0.55, windup: 0.45, attackCooldown: 1.8, initialGrace: 1.2 } as const;

export interface ZombieRuntime extends ZombieSnapshot {
  id: ZombieId;
  position: Position;
  yaw: number;
  state: ZombieState;
  stateRemaining: number;
  attackCooldown: number;
  kneeStagger: number;
  blockingRadius: number;
  damagePulse: number;
  gaitPhase: number;
  needsRise: boolean;
}

export function getZombieBlockingRadius(state: ZombieState): number {
  if (state === 'DEAD' || state === 'PLAY_DEAD') return 0;
  return state === 'KNEEL' ? COLLISION.kneelingZombieRadius : COLLISION.zombieRadius;
}

export function createZombieRuntime(id: ZombieId, snapshot?: ZombieSnapshot): ZombieRuntime {
  const config = ZOMBIES[id];
  const [x, y, z] = config.position;
  const { hp, spawned, awake } = snapshot ?? { ...config, hp: config.maxHp };
  const state = hp === 0 ? 'DEAD' : awake ? 'IDLE' : 'PLAY_DEAD';
  return {
    id, hp, spawned, awake, position: { x, y, z }, yaw: config.yaw, state,
    stateRemaining: 0, attackCooldown: ZOMBIE_TIMING.initialGrace, kneeStagger: 0,
    blockingRadius: spawned ? getZombieBlockingRadius(state) : 0, damagePulse: 0, gaitPhase: 0, needsRise: false,
  };
}

export function setZombieState(zombie: ZombieRuntime, state: ZombieState, remaining = 0): void {
  zombie.state = state;
  zombie.stateRemaining = remaining;
  if (state === 'RISING' || state === 'DEAD') zombie.needsRise = false;
  zombie.blockingRadius = zombie.spawned ? getZombieBlockingRadius(state) : 0;
}

interface ShotImpactInput {
  weaponId: WeaponId;
  hitZone: HitZone;
  isFocused: boolean;
  distanceMeters: number;
  daAssisted: boolean;
  isSupervisor: boolean;
  pelletsHit?: number;
}

export interface ShotImpact {
  damage: number;
  stagger: number;
  forceKneel: boolean;
  kneeThreshold: number;
  hitZone: HitZone;
}

export function computeShotImpact(input: ShotImpactInput): ShotImpact {
  const { weaponId, hitZone, isFocused, distanceMeters, daAssisted, isSupervisor } = input;
  const baseThreshold = isSupervisor ? 46 : KNEE_STAGGER.threshold;
  const kneeThreshold = daAssisted ? Math.round(baseThreshold * (1 - DYNAMIC_DIFFICULTY.kneeThresholdReduction)) : baseThreshold;
  const zone = HIT_ZONES[hitZone];
  const damageScale = zone.damageMultiplier * (isFocused ? FOCUS.focusDamageMultiplier : 1);
  const staggerScale = zone.staggerMultiplier * (isFocused ? FOCUS.focusStaggerMultiplier : 1);
  const pistol = WEAPONS.wpn_pistol;
  if (weaponId === 'wpn_pistol') {
    return { hitZone, damage: pistol.damage * damageScale, stagger: pistol.baseStagger * staggerScale, forceKneel: false, kneeThreshold };
  }
  const shotgun = WEAPONS.wpn_shotgun;
  const falloff = Math.min(1, Math.max(0, (distanceMeters - shotgun.nearRangeMeters) / (10 - shotgun.nearRangeMeters)));
  const baseDamage = shotgun.damage + (shotgun.farDamage - shotgun.damage) * falloff;
  const fraction = Math.max(0, Math.min(shotgun.pellets, input.pelletsHit ?? shotgun.pellets)) / shotgun.pellets;
  const forceKneel = fraction > 0 && distanceMeters <= shotgun.nearRangeMeters;
  const stagger = Math.max(baseDamage / 2 * fraction * staggerScale, forceKneel ? kneeThreshold : 0);
  return { hitZone, damage: baseDamage * fraction * damageScale, stagger, forceKneel, kneeThreshold };
}

function takeHit(zombie: ZombieRuntime, damage: number): boolean {
  zombie.needsRise ||= zombie.state === 'PLAY_DEAD';
  zombie.hp = Math.max(0, zombie.hp - damage);
  zombie.awake = true;
  zombie.damagePulse++;
  if (zombie.hp === 0) setZombieState(zombie, 'DEAD');
  return zombie.hp > 0;
}

export function applyZombieDamage(zombie: ZombieRuntime, impact: ShotImpact | readonly ShotImpact[]): void {
  if (!zombie.spawned || zombie.hp <= 0) return;
  const impacts = 'damage' in impact ? [impact] : impact;
  const damage = impacts.reduce((sum, hit) => sum + hit.damage, 0);
  const wasAsleep = zombie.state === 'PLAY_DEAD';
  if (damage <= 0 || !takeHit(zombie, damage)) return;

  let headStagger = 0;
  let forceKneel = false;
  let threshold = Infinity;
  for (const hit of impacts) {
    if (hit.hitZone === 'legs') {
      zombie.kneeStagger += hit.stagger;
      threshold = Math.min(threshold, hit.kneeThreshold);
    }
    if (hit.hitZone === 'head') headStagger += hit.stagger;
    forceKneel ||= hit.forceKneel;
  }
  if (forceKneel || zombie.kneeStagger >= threshold) {
    zombie.kneeStagger = 0;
    setZombieState(zombie, 'KNEEL', KNEE_STAGGER.durationSec);
  } else if (zombie.state !== 'KNEEL' && headStagger >= 22.5) {
    setZombieState(zombie, 'HIT_STAGGER', ZOMBIE_TIMING.headStagger);
  } else if (wasAsleep) {
    setZombieState(zombie, 'RISING', ZOMBIE_TIMING.rise);
  }
}

export function resolveEmergencyShove(
  playerPos: Position, playerYaw: number, zombies: readonly ZombieRuntime[],
): { id: ZombieId; knockback: Position }[] {
  const forwardX = -Math.sin(playerYaw);
  const forwardZ = -Math.cos(playerYaw);
  const minDot = Math.cos(EMERGENCY_SHOVE.coneAngleDeg * Math.PI / 360);
  const hits: { id: ZombieId; knockback: Position }[] = [];
  for (const zombie of zombies) {
    if (!zombie.spawned || zombie.hp <= 0) continue;
    const dx = zombie.position.x - playerPos.x;
    const dz = zombie.position.z - playerPos.z;
    const distance = Math.hypot(dx, dz);
    if (distance > EMERGENCY_SHOVE.rangeMeters + 1e-9) continue;
    const x = distance === 0 ? forwardX : dx / distance;
    const z = distance === 0 ? forwardZ : dz / distance;
    if (x * forwardX + z * forwardZ < minDot - 1e-9) continue;
    if (takeHit(zombie, EMERGENCY_SHOVE.damage)) setZombieState(zombie, 'HIT_STAGGER', EMERGENCY_SHOVE.staggerSec);
    hits.push({ id: zombie.id, knockback: { x: x * EMERGENCY_SHOVE.knockbackMeters, y: 0, z: z * EMERGENCY_SHOVE.knockbackMeters } });
  }
  return hits;
}
