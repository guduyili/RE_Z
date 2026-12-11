import type { WeaponId } from '../config/combat';

export const MAX_BULLET_DECALS = 32;
export const MAX_IMPACT_PARTICLES = 36;
export const IMPACT_LIFETIME_SEC = 0.42;
export const SHOVE_ANIMATION_SEC = 0.28;

const DECAL_OFFSET = 0.008;
const SHOVE_DECAY = 10;
const SHOVE_END = SHOVE_ANIMATION_SEC * Math.exp(-SHOVE_DECAY * SHOVE_ANIMATION_SEC);

export interface Position {
  x: number;
  y: number;
  z: number;
}

interface ImpactContact {
  point: Position;
  normal: Position;
  nowMs: number;
}

export interface BulletDecal {
  active: boolean;
  id: number;
  position: Position;
  normal: Position;
  radius: number;
  rotation: number;
  createdAtMs: number;
}

export type ImpactKind = 'blood' | 'spark';

interface ImpactParticle {
  active: boolean;
  kind: ImpactKind;
  position: Position;
  velocity: Position;
  age: number;
  size: number;
  shade: number;
  createdAtMs: number;
}

interface RingPool<T> {
  entries: T[];
  next: number;
}

export interface CombatFeedback {
  recoilPitch: number;
  screenShakeIntensity: number;
  playerHurtFlash: number;
  weaponKick: number;
  shoveAnimRemaining: number;
}

function position(): Position {
  return { x: 0, y: 0, z: 0 };
}

export function createBulletDecalPool(): RingPool<BulletDecal> {
  return {
    next: 0,
    entries: Array.from({ length: MAX_BULLET_DECALS }, () => ({
      active: false, id: 0, position: position(), normal: position(), radius: 0, rotation: 0, createdAtMs: 0,
    })),
  };
}

export function createImpactParticlePool(): RingPool<ImpactParticle> {
  return {
    next: 0,
    entries: Array.from({ length: MAX_IMPACT_PARTICLES }, () => ({
      active: false, kind: 'spark', position: position(), velocity: position(), age: 0, size: 0, shade: 0, createdAtMs: 0,
    })),
  };
}

export function createCombatFeedback(): CombatFeedback {
  return { recoilPitch: 0, screenShakeIntensity: 0, playerHurtFlash: 0, weaponKick: 0, shoveAnimRemaining: 0 };
}

function normalize(target: Position, { x, y, z }: Position): void {
  const length = Math.hypot(x, y, z);
  if (length > 0 && Number.isFinite(length)) {
    target.x = x / length;
    target.y = y / length;
    target.z = z / length;
  } else {
    target.x = 0;
    target.y = 1;
    target.z = 0;
  }
}

export function spawnBulletDecal(
  pool: RingPool<BulletDecal>, { point, normal, weaponId, nowMs }: ImpactContact & { weaponId: WeaponId },
): BulletDecal | undefined {
  const slot = pool.entries[pool.next % MAX_BULLET_DECALS];
  if (!slot) return;
  slot.id = ++pool.next;
  slot.active = true;
  normalize(slot.normal, normal);
  slot.position.x = point.x + slot.normal.x * DECAL_OFFSET;
  slot.position.y = point.y + slot.normal.y * DECAL_OFFSET;
  slot.position.z = point.z + slot.normal.z * DECAL_OFFSET;
  slot.radius = weaponId === 'wpn_pistol' ? 0.065 : 0.045;
  slot.rotation = Math.random() * 2 * Math.PI;
  slot.createdAtMs = nowMs;
  return slot;
}

function launchParticle(velocity: Position, normal: Position, speed: number): void {
  const y = Math.random() * 2 - 1;
  const angle = Math.random() * 2 * Math.PI;
  const radius = Math.sqrt(1 - y * y);
  const x = radius * Math.cos(angle);
  const z = radius * Math.sin(angle);
  // Reflect directions on the inward half of the sphere back out of the surface.
  const outward = 0.24 - 2 * Math.min(0, x * normal.x + y * normal.y + z * normal.z);
  velocity.x = speed * (x + outward * normal.x);
  velocity.y = speed * (y + outward * normal.y);
  velocity.z = speed * (z + outward * normal.z);
}

export function spawnImpactBurst(
  pool: RingPool<ImpactParticle>, { point, normal, kind, count, nowMs }: ImpactContact & { kind: ImpactKind; count: number },
): void {
  const unitNormal = position();
  normalize(unitNormal, normal);
  const blood = kind === 'blood';
  const limit = Math.min(MAX_IMPACT_PARTICLES, Math.floor(count));
  for (let index = 0; index < limit; index++) {
    const slot = pool.entries[pool.next % MAX_IMPACT_PARTICLES];
    if (!slot) return;
    pool.next++;
    slot.active = true;
    slot.kind = kind;
    slot.createdAtMs = nowMs;
    slot.age = 0;
    slot.size = blood ? 0.055 + Math.random() * 0.055 : 0.014 + Math.random() * 0.023;
    slot.shade = Math.random();
    slot.position.x = point.x + unitNormal.x * DECAL_OFFSET;
    slot.position.y = point.y + unitNormal.y * DECAL_OFFSET;
    slot.position.z = point.z + unitNormal.z * DECAL_OFFSET;
    launchParticle(slot.velocity, unitNormal, (blood ? 0.75 : 1.45) + Math.random() * 2);
  }
}

export function stepImpactParticles(pool: RingPool<ImpactParticle>, delta: number): void {
  if (delta <= 0) return;
  const bloodDrag = Math.exp(-5.5 * delta);
  const sparkDrag = Math.exp(-2.6 * delta);
  for (const particle of pool.entries) {
    if (!particle.active) continue;
    particle.age += delta;
    if (particle.age >= IMPACT_LIFETIME_SEC) {
      particle.active = false;
      continue;
    }
    const { position, velocity, kind } = particle;
    const drag = kind === 'blood' ? bloodDrag : sparkDrag;
    velocity.x *= drag;
    velocity.y = velocity.y * drag - (kind === 'blood' ? 2.4 : 8.6) * delta;
    velocity.z *= drag;
    position.x += velocity.x * delta;
    position.y += velocity.y * delta;
    position.z += velocity.z * delta;
  }
}

export function applyShotRecoil(state: CombatFeedback, weaponId: WeaponId): void {
  const pistol = weaponId === 'wpn_pistol';
  state.recoilPitch += pistol ? 0.022 : 0.055;
  state.screenShakeIntensity = Math.max(state.screenShakeIntensity, pistol ? 0.18 : 0.45);
  state.weaponKick = pistol ? 0.45 : 1;
}

export function applyHurtImpulse(state: CombatFeedback, damage: number): void {
  if (!Number.isFinite(damage) || damage <= 0) return;
  const pulse = Math.min(1, 0.45 + damage / 40);
  state.playerHurtFlash = pulse;
  state.screenShakeIntensity = Math.max(state.screenShakeIntensity, pulse);
}

function decay(value: number, rate: number, delta: number, cutoff = 0.001): number {
  const next = value * Math.exp(-rate * delta);
  return next > cutoff ? next : 0;
}

export function decayCombatFeedback(state: CombatFeedback, delta: number): void {
  if (delta <= 0) return;
  state.recoilPitch = decay(state.recoilPitch, 12, delta);
  state.screenShakeIntensity = decay(state.screenShakeIntensity, 13, delta);
  state.playerHurtFlash = decay(state.playerHurtFlash, 7, delta);
  state.weaponKick = decay(state.weaponKick, 15, delta);
  state.shoveAnimRemaining = decay(state.shoveAnimRemaining, SHOVE_DECAY, delta, SHOVE_END);
}

export function shoveAnimationProgress(remaining: number): number {
  return remaining > SHOVE_END ? Math.log(SHOVE_ANIMATION_SEC / remaining) / (SHOVE_DECAY * SHOVE_ANIMATION_SEC) : 1;
}
