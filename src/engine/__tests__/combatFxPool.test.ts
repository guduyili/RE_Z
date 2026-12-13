import { afterEach, expect, it, vi } from 'vitest';
import {
  createShellCasingPool, spawnShellCasing, stepShellCasings,
  applyHurtImpulse, applyShotRecoil, createBulletDecalPool, createCombatFeedback, createImpactParticlePool,
  decayCombatFeedback, MAX_BULLET_DECALS, MAX_IMPACT_PARTICLES, spawnBulletDecal, spawnImpactBurst, stepImpactParticles,
} from '../combatFxPool';
import { resetRuntimeState, runtimeState } from '../runtimeState';

const point = { x: 1, y: 2, z: 3 };
const normal = { x: 0, y: 0, z: 5 };

afterEach(() => {
  vi.restoreAllMocks();
  resetRuntimeState();
});

it('reuses the oldest of 32 decal slots and offsets along a unit world normal', () => {
  const pool = createBulletDecalPool();
  const oldest = pool.entries[0];
  for (let nowMs = 0; nowMs < 32; nowMs++) {
    spawnBulletDecal(pool, { point, normal, weaponId: 'wpn_pistol', nowMs });
  }
  expect(MAX_BULLET_DECALS).toBe(32);
  expect(pool.entries.filter(({ active }) => active)).toHaveLength(32);
  expect(oldest).toMatchObject({
    active: true, position: { x: 1, y: 2, z: 3.008 }, normal: { x: 0, y: 0, z: 1 }, radius: 0.065, createdAtMs: 0,
  });
  const oldId = oldest?.id;
  spawnBulletDecal(pool, { point, normal, weaponId: 'wpn_shotgun', nowMs: 32 });
  expect(pool.entries[0]).toBe(oldest);
  expect(oldest).toMatchObject({ radius: 0.045, createdAtMs: 32 });
  expect(oldest?.id).not.toBe(oldId);
  expect(pool.entries[1]?.createdAtMs).toBe(1);
});

it.each(['blood', 'spark'] as const)('launches %s along the hit hemisphere, applies drag and gravity, then recycles it', (kind) => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const pool = createImpactParticlePool();
  spawnImpactBurst(pool, { point, normal, kind, count: 4, nowMs: 100 });
  const particle = pool.entries[0];
  if (!particle) throw new Error('Expected an impact particle slot');
  expect(pool.entries.filter(({ active }) => active)).toHaveLength(4);
  expect(particle).toMatchObject({ kind, createdAtMs: 100, age: 0 });
  expect(particle.velocity.z).toBeGreaterThan(0);
  const { y, z } = particle.velocity;
  stepImpactParticles(pool, 0.12);
  expect(particle.position.z).toBeGreaterThan(point.z);
  expect(particle.velocity.z).toBeLessThan(z);
  expect(particle.velocity.y).toBeLessThan(y);
  expect(particle.active).toBe(true);
  stepImpactParticles(pool, 0.3);
  expect(pool.entries.some(({ active }) => active)).toBe(false);
  spawnImpactBurst(pool, { point, normal, kind, count: 100, nowMs: 520 });
  expect(MAX_IMPACT_PARTICLES).toBe(36);
  expect(pool.entries.filter(({ active }) => active)).toHaveLength(36);
});

it('differentiates pistol and shotgun recoil and exponentially recovers from damage', () => {
  const pistol = createCombatFeedback();
  const shotgun = createCombatFeedback();
  applyShotRecoil(pistol, 'wpn_pistol');
  applyShotRecoil(shotgun, 'wpn_shotgun');
  expect(pistol).toMatchObject({ recoilPitch: 0.022, screenShakeIntensity: 0.18 });
  expect(shotgun).toMatchObject({ recoilPitch: 0.055, screenShakeIntensity: 0.45 });
  expect(shotgun.weaponKick).toBeGreaterThan(pistol.weaponKick);
  applyHurtImpulse(shotgun, 12);
  expect(shotgun.playerHurtFlash).toBeCloseTo(0.75);
  expect(shotgun.screenShakeIntensity).toBeGreaterThan(0.45);
  shotgun.shoveAnimRemaining = 0.28;
  const before = { ...shotgun };
  decayCombatFeedback(shotgun, 0.1);
  for (const key of ['recoilPitch', 'screenShakeIntensity', 'playerHurtFlash', 'weaponKick', 'shoveAnimRemaining'] as const) {
    expect(shotgun[key]).toBeGreaterThan(0);
    expect(shotgun[key]).toBeLessThan(before[key]);
  }
  decayCombatFeedback(shotgun, 1);
  expect(shotgun.shoveAnimRemaining).toBe(0);
  applyHurtImpulse(shotgun, 100);
  expect(shotgun.playerHurtFlash).toBe(1);
});

it('resets every transient combat field without shrinking the fixed pools', () => {
  const { bulletDecals, impactParticles } = runtimeState;
  const slots = runtimeState.tracers.length;
  expect(slots).toBeGreaterThan(0);
  spawnBulletDecal(bulletDecals, { point, normal, weaponId: 'wpn_pistol', nowMs: 100 });
  spawnImpactBurst(impactParticles, { point, normal, kind: 'spark', count: 1, nowMs: 100 });
  applyShotRecoil(runtimeState, 'wpn_pistol');
  applyHurtImpulse(runtimeState, 15);
  runtimeState.shoveAnimRemaining = 0.28;
  runtimeState.muzzleFlash.active = true;
  runtimeState.muzzlePosition.x = 5;
  const tracer = runtimeState.tracers[0];
  if (!tracer) throw new Error('Expected a tracer slot');
  tracer.durationMs = 55;

  resetRuntimeState();
  expect(runtimeState).toMatchObject({
    muzzlePosition: { x: 0, y: 0, z: 0 }, muzzleFlash: { active: false },
    recoilPitch: 0, playerHurtFlash: 0, screenShakeIntensity: 0, weaponKick: 0, shoveAnimRemaining: 0,
  });
  expect(runtimeState.tracers).toHaveLength(slots);
  expect(runtimeState.tracers.every(({ durationMs }) => durationMs === 0)).toBe(true);
  expect(runtimeState.bulletDecals.entries.every(({ active }) => !active)).toBe(true);
  expect(runtimeState.impactParticles.entries.every(({ active }) => !active)).toBe(true);
});

it('reuses eight casing slots and ejects to the local right above the gun', () => {
  const pool = createShellCasingPool();
  const first = pool.entries[0];
  for (let i = 0; i < 8; i++) spawnShellCasing(pool, point, 0, 'wpn_pistol');
  expect(pool.entries.filter(({ active }) => active)).toHaveLength(8);
  expect(first?.position.x).toBeGreaterThan(point.x);
  expect(first?.velocity.x).toBeGreaterThan(0);
  spawnShellCasing(pool, point, Math.PI / 2, 'wpn_shotgun');
  expect(pool.entries[0]).toBe(first);
  expect(first).toMatchObject({ active: true, weaponId: 'wpn_shotgun', age: 0 });
  expect(first?.velocity.z).toBeLessThan(0);
  expect(pool.entries[1]?.weaponId).toBe('wpn_pistol');
});

it('spins, falls and expires after 0.7 seconds of simulation', () => {
  const pool = createShellCasingPool();
  spawnShellCasing(pool, point, 0, 'wpn_pistol');
  const slot = pool.entries[0];
  if (!slot) throw new Error('缺少抛壳槽位，预期至少 1 个');
  const initial = slot.rotation;
  stepShellCasings(pool, 0.1);
  expect(slot.rotation).not.toBe(initial);
  expect(slot.position.y).toBeGreaterThan(point.y);
  stepShellCasings(pool, 0.59);
  expect(slot.position.y).toBeLessThan(point.y);
  expect(slot.active).toBe(true);
  stepShellCasings(pool, 0.01);
  expect(slot.active).toBe(false);
});

it('rejects invalid ejection coordinates and frame deltas without losing a pool slot', () => {
  const pool = createShellCasingPool();
  expect(() => spawnShellCasing(pool, { ...point, y: NaN }, 0, 'wpn_pistol')).toThrow(/NaN/);
  expect(() => spawnShellCasing(pool, point, Infinity, 'wpn_shotgun')).toThrow(/Infinity/);
  expect(pool.next).toBe(0);
  spawnShellCasing(pool, point, 0, 'wpn_pistol');
  expect(() => stepShellCasings(pool, NaN)).toThrow(/NaN/);
  expect(pool.entries[0]?.age).toBe(0);
});
