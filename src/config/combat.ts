export const MOVEMENT_SPEEDS = {
  sprint: 4.1, walk: 2.2, dangerWalk: 1.65, aimWalk: 1.05, zombieChase: 1.55,
} as const;

export const HEALTH = {
  maxHp: 100,
  FINE: { min: 70, max: 100 },
  CAUTION: { min: 36, max: 69 },
  DANGER: { min: 1, max: 35 },
} as const;

export type HealthStatus = 'FINE' | 'CAUTION' | 'DANGER';

export function getHealthStatus(hp: number): HealthStatus {
  if (hp >= HEALTH.FINE.min) return 'FINE';
  if (hp > HEALTH.DANGER.max) return 'CAUTION';
  return 'DANGER';
}

export const FOCUS = {
  focusDurationSec: 1.2,
  maxSpeedForFocus: 0.15,
  maxAngularSpeedForFocus: 0.35,
  radiusMaxPx: 28,
  radiusMinPx: 6,
  focusDamageMultiplier: 1.5,
  focusStaggerMultiplier: 2,
} as const;

export type WeaponId = 'wpn_pistol' | 'wpn_shotgun';

export const WEAPONS = {
  wpn_pistol: {
    damage: 20, magazineSize: 6, fireIntervalSec: 0.42, reloadSec: 1.5,
    baseStagger: 15, ammoItemId: 'ammo_9mm', pellets: 1,
  },
  wpn_shotgun: {
    damage: 110, farDamage: 45, nearRangeMeters: 4, nearKnockdown: true,
    magazineSize: 3, fireIntervalSec: 0.95, reloadSec: 2.1,
    ammoItemId: 'ammo_shell', pellets: 6,
  },
} as const;

export const ALLOW_HIP_FIRE = false;

export const HIT_ZONES = {
  head: { damageMultiplier: 1.5, staggerMultiplier: 1.5 },
  torso: { damageMultiplier: 1, staggerMultiplier: 0.5 },
  legs: { damageMultiplier: 0.7, staggerMultiplier: 2.5 },
} as const;

export type HitZone = keyof typeof HIT_ZONES;

export const KNEE_STAGGER = { threshold: 40, durationSec: 2.6 } as const;

export const EMERGENCY_SHOVE = {
  damage: 5, cooldownSec: 3.5, rangeMeters: 1.45, coneAngleDeg: 75,
  knockbackMeters: 1.2, staggerSec: 1.1,
} as const;

export const DYNAMIC_DIFFICULTY = {
  ammoDamageCoverageThreshold: 0.5, criticalPistolAmmo: 3, criticalShotgunShells: 0,
  effectiveHealthThreshold: 80, prioritizeHealthAtHp: 35, kneeThresholdReduction: 0.15,
  ammoLoot: { itemId: 'ammo_9mm', quantity: 5 },
  healthLoot: { itemId: 'herb_green', quantity: 1 },
} as const;

export const COLLISION = {
  playerRadius: 0.32, playerCapsuleHalfHeight: 0.58, zombieRadius: 0.4, kneelingZombieRadius: 0.15,
} as const;
