import { describe, expect, it } from 'vitest';
import type { HitZone } from '../../config/combat';
import { mapZombies, ZOMBIE_IDS } from '../../config/zombies';
import {
  applyZombieDamage, computeShotImpact, createZombieRuntime, getZombieBlockingRadius, resolveEmergencyShove,
} from '../zombieCombat';

function pistol(hitZone: HitZone, isFocused = false, daAssisted = false, isSupervisor = false) {
  return computeShotImpact({
    weaponId: 'wpn_pistol', hitZone, isFocused, distanceMeters: 3, daAssisted, isSupervisor,
  });
}

describe('丧尸受击', () => {
  it.each([
    ['head', 30, 22.5], ['torso', 20, 7.5], ['legs', 14, 37.5],
  ] satisfies [HitZone, number, number][])('按 %s 计算伤害和硬直', (zone, damage, stagger) => {
    expect(pistol(zone)).toMatchObject({ damage, stagger });
  });

  it('三次聚焦爆头击杀 120 HP 丧尸', () => {
    const zombie = createZombieRuntime('zombie_a');
    const shot = pistol('head', true);
    expect(shot).toMatchObject({ damage: 45, stagger: 45 });
    applyZombieDamage(zombie, shot);
    expect(zombie).toMatchObject({ hp: 75, state: 'HIT_STAGGER', stateRemaining: 0.55 });
    applyZombieDamage(zombie, shot);
    expect(zombie.hp).toBe(30);
    applyZombieDamage(zombie, shot);
    expect(zombie).toMatchObject({ hp: 0, state: 'DEAD', blockingRadius: 0 });
  });

  it('累计腿部硬直触发 2.6 秒跪地并缩减阻挡范围', () => {
    const zombie = createZombieRuntime('zombie_a');
    applyZombieDamage(zombie, pistol('legs'));
    expect(zombie).toMatchObject({ kneeStagger: 37.5, blockingRadius: 0.4 });
    applyZombieDamage(zombie, pistol('legs'));
    expect(zombie).toMatchObject({ state: 'KNEEL', stateRemaining: 2.6, kneeStagger: 0, blockingRadius: 0.15 });
    expect(getZombieBlockingRadius('PLAY_DEAD')).toBe(0);
  });

  it('保底降阈，主管保留更高韧性和 160 HP', () => {
    const supervisor = createZombieRuntime('zombie_e');
    expect(supervisor.hp).toBe(160);
    expect(pistol('legs').kneeThreshold).toBe(40);
    expect(pistol('legs', false, true).kneeThreshold).toBe(34);
    expect(pistol('legs', false, false, true).kneeThreshold).toBe(46);
    expect(pistol('legs', false, true, true).kneeThreshold).toBe(39);
    applyZombieDamage(supervisor, pistol('legs', false, true, true));
    expect(supervisor.state).not.toBe('KNEEL');
    const regular = createZombieRuntime('zombie_a');
    applyZombieDamage(regular, pistol('legs', false, true));
    expect(regular.state).toBe('KNEEL');
    expect(ZOMBIE_IDS.reduce((sum, id) => sum + createZombieRuntime(id).hp, 0)).toBe(640);
  });

  it('霰弹按弹丸数量衰减，近距躯干命中也能强制跪地', () => {
    const shot = (distanceMeters: number, pelletsHit?: number) => computeShotImpact({
      weaponId: 'wpn_shotgun', hitZone: 'torso', distanceMeters, pelletsHit,
      daAssisted: false, isFocused: false, isSupervisor: false,
    });
    expect(shot(4)).toMatchObject({ damage: 110, forceKneel: true });
    expect(shot(7).damage).toBe(77.5);
    expect(shot(10)).toMatchObject({ damage: 45, forceKneel: false });
    expect(shot(10, 1).damage).toBe(7.5);
    const zombie = createZombieRuntime('zombie_a');
    applyZombieDamage(zombie, shot(4));
    expect(zombie).toMatchObject({ hp: 10, state: 'KNEEL' });
  });

  it('推击只命中扇形内已刷出活体，并唤醒装死者', () => {
    const { zombie_a: a, zombie_b: b, zombie_c: c, zombie_d: d, zombie_e: e } = mapZombies(createZombieRuntime);
    const angle = 37.5 * Math.PI / 180;
    a.position = { x: 1.45 * Math.sin(angle), y: 0, z: -1.45 * Math.cos(angle) };
    b.position = { x: 0, y: 0, z: -1 };
    c.position = { x: 0, y: 0, z: -1 };
    d.position = { x: 0, y: 0, z: -1.451 };
    e.position = { x: 0.62, y: 0, z: -0.7 };
    const hits = resolveEmergencyShove({ x: 0, y: 0.9, z: 0 }, 0, [a, b, c, d, e]);
    expect(hits.map(({ id }) => id)).toEqual(['zombie_a', 'zombie_c']);
    expect(hits[1]?.knockback).toEqual({ x: 0, y: 0, z: -1.2 });
    expect(c).toMatchObject({ hp: 115, awake: true, state: 'HIT_STAGGER', stateRemaining: 1.1 });
  });
});
