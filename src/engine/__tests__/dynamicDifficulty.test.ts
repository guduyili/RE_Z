import { describe, expect, it } from 'vitest';
import { evaluateDynamicDifficulty } from '../dynamicDifficulty';

const healthy = {
  totalPistolAmmo: 18,
  totalShotgunShells: 2,
  remainingEnemiesTotalHp: 480,
  remainingEnemiesCount: 4,
  currentHp: 100,
  herbHealEquivalent: 0,
};

describe('split dynamic difficulty assistance', () => {
  it('rescues low ammo independently of a full health pool', () => {
    expect(evaluateDynamicDifficulty({ ...healthy, totalPistolAmmo: 4, totalShotgunShells: 0 })).toEqual({
      ammoPotentialDamage: 80, effectiveHealth: 100, ammoTriggered: true, healthTriggered: false,
      overrideLoot: { itemId: 'ammo_9mm', quantity: 5 }, kneeStaggerThreshold: 34, reason: 'ammo',
    });
  });

  it('rescues low health independently of ample ammunition', () => {
    expect(evaluateDynamicDifficulty({ ...healthy, currentHp: 30 })).toEqual({
      ammoPotentialDamage: 580, effectiveHealth: 30, ammoTriggered: false, healthTriggered: true,
      overrideLoot: { itemId: 'herb_green', quantity: 1 }, kneeStaggerThreshold: 34, reason: 'health',
    });
  });

  it.each([[35, 'herb_green', 1], [50, 'ammo_9mm', 5]] as const)(
    'resolves both triggers at %i HP', (currentHp, itemId, quantity) => {
      expect(evaluateDynamicDifficulty({ ...healthy, currentHp, totalPistolAmmo: 4, totalShotgunShells: 0 }))
        .toMatchObject({ ammoTriggered: true, healthTriggered: true, overrideLoot: { itemId, quantity },
          kneeStaggerThreshold: 34, reason: 'both' });
    },
  );

  it('uses strict thresholds for otherwise healthy resources', () => {
    expect(evaluateDynamicDifficulty({
      ...healthy, totalPistolAmmo: 12, totalShotgunShells: 0, currentHp: 40, herbHealEquivalent: 40,
    })).toEqual({
      ammoPotentialDamage: 240, effectiveHealth: 80, ammoTriggered: false, healthTriggered: false,
      overrideLoot: null, kneeStaggerThreshold: 40, reason: 'none',
    });
  });

  it('only triggers the emergency ammo floor with living enemies and zero shells', () => {
    const low = { ...healthy, totalPistolAmmo: 3, totalShotgunShells: 0, remainingEnemiesTotalHp: 20 };
    expect(evaluateDynamicDifficulty(low).ammoTriggered).toBe(true);
    expect(evaluateDynamicDifficulty({ ...low, totalShotgunShells: 1 }).ammoTriggered).toBe(false);
    expect(evaluateDynamicDifficulty({ ...low, remainingEnemiesTotalHp: 0, remainingEnemiesCount: 0 })
      .ammoTriggered).toBe(false);
  });
});
