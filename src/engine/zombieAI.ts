import { MOVEMENT_SPEEDS } from '../config/combat';
import { CONNECTIONS, findRoomAt, PROPS } from '../config/level';
import type { RoomId } from '../config/level';
import { ZOMBIES } from '../config/zombies';
import type { GameFlags } from '../schemas/game';
import type { Position } from './runtimeState';
import { setZombieState, ZOMBIE_TIMING } from './zombieCombat';
import type { ZombieRuntime } from './zombieCombat';

export type DoorFlags = Pick<GameFlags, 'powerRestored' | 'r02LatchUnlocked' | 'r06ShortcutUnlocked'>;

export const ZOMBIE_DOORS = {
  DOOR_LATCH_R02: 'r02LatchUnlocked',
  DOOR_POWER_R06: 'powerRestored',
  DOOR_SHORTCUT_R06: 'r06ShortcutUnlocked',
} as const satisfies Record<string, keyof DoorFlags>;

export function isPositionInSafeRoom(x: number, z: number): boolean {
  return findRoomAt(x, z) === 'R04';
}

function flagForDoor(id: string): keyof DoorFlags | undefined {
  if (id === 'DOOR_LATCH_R02' || id === 'DOOR_POWER_R06' || id === 'DOOR_SHORTCUT_R06') return ZOMBIE_DOORS[id];
}

export function canCrossBetweenRooms(from: RoomId, to: RoomId, flags: DoorFlags, crossing?: Position): boolean {
  if (from === 'R04' || to === 'R04') return false;
  if (from === to) return true;
  return CONNECTIONS.some(({ id, rooms, position: [x, , z], axis, width }) => {
    if (!rooms.includes(from) || !rooms.includes(to)) return false;
    const flag = flagForDoor(id);
    if (flag && !flags[flag]) return false;
    if (!crossing) return true;
    const offset = axis === 'x' ? crossing.x - x : crossing.z - z;
    return Math.abs(offset) < width / 2;
  });
}

const distance = (a: Position, b: Position): number => Math.hypot(a.x - b.x, a.z - b.z);
const safe = PROPS.find(({ id }) => id === 'PROP_SAFE_R03');

interface ZombieAIInput {
  delta: number;
  playerPosition: Position;
  flags: DoorFlags;
  path: Position[];
  hasLineOfSight: boolean;
}

function wakeIfNear(zombie: ZombieRuntime, player: Position, room: RoomId | null): void {
  if (room !== 'R03') return;
  const nearSafe = safe && Math.hypot(player.x - safe.position[0], player.z - safe.position[2]) <= 3.2;
  if (!nearSafe && distance(zombie.position, player) > 2.4) return;
  zombie.awake = true;
  zombie.attackCooldown = ZOMBIE_TIMING.initialGrace;
  setZombieState(zombie, 'RISING', ZOMBIE_TIMING.rise);
}

function canMoveTo(from: Position, next: Position, flags: DoorFlags): boolean {
  const origin = findRoomAt(from.x, from.z);
  const destination = findRoomAt(next.x, next.z);
  return !!origin && !!destination && canCrossBetweenRooms(origin, destination, flags, next);
}

function walkPath(zombie: ZombieRuntime, { delta, path, flags }: ZombieAIInput): void {
  let budget = delta * MOVEMENT_SPEEDS.zombieChase;
  while (budget > 0 && path[0]) {
    const { position } = zombie;
    const waypoint = path[0];
    const span = distance(position, waypoint);
    const step = Math.min(budget, span);
    const fraction = span > 0 ? step / span : 0;
    const dx = waypoint.x - position.x;
    const dz = waypoint.z - position.z;
    const next = { x: position.x + dx * fraction, y: position.y, z: position.z + dz * fraction };
    if (!canMoveTo(position, next, flags)) return;
    if (step > 0) zombie.yaw = Math.atan2(dx, dz);
    Object.assign(position, next);
    zombie.gaitPhase += step * 5;
    budget -= step;
    if (step >= span) path.shift();
  }
}

function resolveTimedState(zombie: ZombieRuntime, input: ZombieAIInput, canAttack: boolean): number | null {
  const { state } = zombie;
  if (state === 'IDLE' || state === 'CHASE') return null;
  zombie.stateRemaining = Math.max(0, zombie.stateRemaining - input.delta);
  if (zombie.stateRemaining > 0) return 0;
  if (zombie.needsRise) {
    setZombieState(zombie, 'RISING', ZOMBIE_TIMING.rise);
    return 0;
  }
  const { x, z } = input.playerPosition;
  setZombieState(zombie, isPositionInSafeRoom(x, z) ? 'IDLE' : 'CHASE');
  if (state !== 'ATTACK') return 0;
  zombie.attackCooldown = ZOMBIE_TIMING.attackCooldown;
  return canAttack ? ZOMBIES[zombie.id].attackDamage : 0;
}

function chase(zombie: ZombieRuntime, input: ZombieAIInput, canAttack: boolean, playerRoom: RoomId | null): void {
  const { position } = zombie;
  if (zombie.state === 'IDLE') {
    if (findRoomAt(position.x, position.z) !== playerRoom) return;
    setZombieState(zombie, 'CHASE');
  }
  if (!canAttack) {
    walkPath(zombie, input);
    return;
  }
  zombie.yaw = Math.atan2(input.playerPosition.x - position.x, input.playerPosition.z - position.z);
  if (zombie.attackCooldown === 0) setZombieState(zombie, 'ATTACK', ZOMBIE_TIMING.windup);
}

export function stepZombieAI(zombie: ZombieRuntime, input: ZombieAIInput): number {
  if (!zombie.spawned || zombie.state === 'DEAD') return 0;
  const { playerPosition, delta, flags, hasLineOfSight } = input;
  const playerRoom = findRoomAt(playerPosition.x, playerPosition.z);
  if (zombie.state === 'PLAY_DEAD') {
    wakeIfNear(zombie, playerPosition, playerRoom);
    return 0;
  }
  if (zombie.state !== 'IDLE' || findRoomAt(zombie.position.x, zombie.position.z) === playerRoom) {
    zombie.attackCooldown = Math.max(0, zombie.attackCooldown - delta);
  }
  if (playerRoom === 'R04' && (zombie.state === 'CHASE' || zombie.state === 'ATTACK')) setZombieState(zombie, 'IDLE');
  const { position } = zombie;
  const inRange = distance(position, playerPosition) <= 1.15;
  const canAttack = inRange && hasLineOfSight && canMoveTo(position, playerPosition, flags);
  const timed = resolveTimedState(zombie, input, canAttack);
  if (playerRoom !== 'R04' && timed === null) chase(zombie, input, canAttack, playerRoom);
  return timed ?? 0;
}
