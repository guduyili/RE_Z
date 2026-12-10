import { DYNAMIC_DIFFICULTY as DA, KNEE_STAGGER, WEAPONS } from '../config/combat';

export interface DynamicDifficultyInput {
  totalPistolAmmo: number;
  totalShotgunShells: number;
  remainingEnemiesTotalHp: number;
  remainingEnemiesCount: number;
  currentHp: number;
  herbHealEquivalent: number;
}

export interface DynamicDifficultyResult {
  ammoPotentialDamage: number;
  effectiveHealth: number;
  ammoTriggered: boolean;
  healthTriggered: boolean;
  overrideLoot: { itemId: 'ammo_9mm' | 'herb_green'; quantity: number } | null;
  kneeStaggerThreshold: number;
  reason: 'ammo' | 'health' | 'both' | 'none';
}

export function evaluateDynamicDifficulty(input: DynamicDifficultyInput): DynamicDifficultyResult {
  const { totalPistolAmmo, totalShotgunShells, remainingEnemiesTotalHp, remainingEnemiesCount,
    currentHp, herbHealEquivalent } = input;
  const ammoPotentialDamage = totalPistolAmmo * WEAPONS.wpn_pistol.damage
    + totalShotgunShells * WEAPONS.wpn_shotgun.damage;
  const effectiveHealth = currentHp + herbHealEquivalent;
  const emergencyAmmo = remainingEnemiesCount > 0
    && totalPistolAmmo <= DA.criticalPistolAmmo && totalShotgunShells === DA.criticalShotgunShells;
  const ammoTriggered = ammoPotentialDamage < remainingEnemiesTotalHp * DA.ammoDamageCoverageThreshold
    || emergencyAmmo;
  const healthTriggered = effectiveHealth < DA.effectiveHealthThreshold;
  const assist = ammoTriggered || healthTriggered;
  const prioritizeHealth = healthTriggered && (!ammoTriggered || currentHp <= DA.prioritizeHealthAtHp);
  let reason: DynamicDifficultyResult['reason'] = 'none';
  if (ammoTriggered) reason = healthTriggered ? 'both' : 'ammo';
  else if (healthTriggered) reason = 'health';
  const overrideLoot = prioritizeHealth ? DA.healthLoot : ammoTriggered ? DA.ammoLoot : null;
  return {
    ammoPotentialDamage, effectiveHealth, ammoTriggered, healthTriggered, overrideLoot, reason,
    kneeStaggerThreshold: assist ? KNEE_STAGGER.threshold * (1 - DA.kneeThresholdReduction) : KNEE_STAGGER.threshold,
  };
}
