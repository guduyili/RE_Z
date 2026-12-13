import type { RoomId, Vec3 } from './level';

export const ZOMBIE_IDS = ['zombie_a', 'zombie_b', 'zombie_c', 'zombie_d', 'zombie_e'] as const;
export type ZombieId = typeof ZOMBIE_IDS[number];

interface ZombieDefinition {
  room: RoomId;
  position: Vec3;
  yaw: number;
  maxHp: number;
  spawned: boolean;
  awake: boolean;
  attackDamage: number;
  isSupervisor: boolean;
}

export const ZOMBIES = {
  zombie_a: { room: 'R02', position: [-6.5, 0, -1.2], yaw: 0, maxHp: 120, spawned: true, awake: true, attackDamage: 18, isSupervisor: false },
  zombie_b: { room: 'R02', position: [-6.5, 0, 1.5], yaw: 0, maxHp: 120, spawned: false, awake: false, attackDamage: 18, isSupervisor: false },
  zombie_c: { room: 'R03', position: [-6.8, 0, -12.6], yaw: 0, maxHp: 120, spawned: true, awake: false, attackDamage: 18, isSupervisor: false },
  zombie_d: { room: 'R06', position: [7.8, 0, -6.2], yaw: 0, maxHp: 120, spawned: true, awake: true, attackDamage: 18, isSupervisor: false },
  zombie_e: { room: 'R06', position: [9.2, 0, -9.2], yaw: 0, maxHp: 160, spawned: true, awake: true, attackDamage: 24, isSupervisor: true },
} satisfies Record<ZombieId, ZombieDefinition>;

export function mapZombies<T>(create: (id: ZombieId) => T): Record<ZombieId, T> {
  return {
    zombie_a: create('zombie_a'), zombie_b: create('zombie_b'), zombie_c: create('zombie_c'),
    zombie_d: create('zombie_d'), zombie_e: create('zombie_e'),
  };
}
