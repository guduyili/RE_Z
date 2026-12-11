import { HEALTH } from '../config/combat';
import type { WeaponId } from '../config/combat';
import { ROOMS } from '../config/level';
import type { RoomId } from '../config/level';
import { mapZombies, ZOMBIES, ZOMBIE_IDS } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { isWeaponId } from './inventory';
import { isFiniteBetween, isIntegerBetween, isRecord } from './primitives';

export type GameMode = 'TITLE' | 'PLAYING' | 'INVENTORY' | 'DOCUMENT' | 'KEYPAD' | 'STORAGE' | 'MAP' | 'PAUSED' | 'CLEAR' | 'GAMEOVER';
type SaveMode = 'TITLE' | 'PAUSED' | 'CLEAR' | 'GAMEOVER';

export interface GameFlags {
  powerRestored: boolean;
  r02LatchUnlocked: boolean;
  r03SafeOpened: boolean;
  r01GunCabinetOpened: boolean;
  r06ShortcutUnlocked: boolean;
  r02LightExploded: boolean;
  r02WalkieTriggered: boolean;
  openedDrawers: string[];
  readDocuments: string[];
  collectedLootIds: string[];
}

export interface GameStats {
  startedAtMs: number | null;
  elapsedSec: number;
  savesCount: number;
  shotsFired: number;
  shotsHit: number;
  damageTakenCount: number;
}

export interface ZombieSnapshot {
  hp: number;
  spawned: boolean;
  awake: boolean;
}

export function initialZombieSnapshots(powerRestored = false): Record<ZombieId, ZombieSnapshot> {
  return mapZombies((id) => {
    const { maxHp, spawned, awake } = ZOMBIES[id];
    const powerSpawn = id === 'zombie_b' && powerRestored;
    return { hp: maxHp, spawned: spawned || powerSpawn, awake: awake || powerSpawn };
  });
}

export function isZombieSnapshot(id: ZombieId, value: unknown): value is ZombieSnapshot {
  return isRecord(value)
    && isFiniteBetween(value.hp, 0, ZOMBIES[id].maxHp)
    && typeof value.spawned === 'boolean'
    && typeof value.awake === 'boolean'
    && (value.spawned || (!value.awake && value.hp === ZOMBIES[id].maxHp))
    && (value.hp > 0 || value.awake);
}

export interface GameSave {
  hp: number;
  mode: SaveMode;
  damageReductionUntilMs: number;
  equippedWeapon: WeaponId;
  flashlightOn: boolean;
  currentRoom: RoomId;
  flags: GameFlags;
  stats: GameStats;
  zombies: Record<ZombieId, ZombieSnapshot>;
}

function isRoomId(value: unknown): value is RoomId {
  return typeof value === 'string' && Object.hasOwn(ROOMS, value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry: unknown) => typeof entry === 'string');
}

function validFlags(value: unknown): value is GameFlags {
  return isRecord(value)
    && typeof value.powerRestored === 'boolean'
    && typeof value.r02LatchUnlocked === 'boolean'
    && typeof value.r03SafeOpened === 'boolean'
    && typeof value.r01GunCabinetOpened === 'boolean'
    && typeof value.r06ShortcutUnlocked === 'boolean'
    && value.r02LightExploded === value.powerRestored
    && typeof value.r02WalkieTriggered === 'boolean'
    && isStringList(value.openedDrawers)
    && isStringList(value.readDocuments)
    && isStringList(value.collectedLootIds);
}

function validStats(value: unknown): value is GameStats {
  const max = Number.MAX_SAFE_INTEGER;
  return isRecord(value)
    && (value.startedAtMs === null || isIntegerBetween(value.startedAtMs, 0, max))
    && isFiniteBetween(value.elapsedSec, 0, max)
    && isIntegerBetween(value.savesCount, 0, max)
    && isIntegerBetween(value.shotsFired, 0, max)
    && isIntegerBetween(value.shotsHit, 0, value.shotsFired)
    && isIntegerBetween(value.damageTakenCount, 0, max);
}

type LegacyGameSave = Omit<GameSave, 'zombies'>;

function validSaveFields(value: unknown): value is LegacyGameSave {
  if (!isRecord(value)) return false;
  const { hp, mode, damageReductionUntilMs, equippedWeapon, flashlightOn, currentRoom, flags, stats } = value;
  return isFiniteBetween(hp, 0, HEALTH.maxHp)
    && (mode === 'TITLE' || mode === 'PAUSED' || mode === 'CLEAR' || mode === 'GAMEOVER')
    && (mode === 'GAMEOVER' ? hp === 0 : hp > 0)
    && isIntegerBetween(damageReductionUntilMs, 0, Number.MAX_SAFE_INTEGER)
    && isWeaponId(equippedWeapon)
    && typeof flashlightOn === 'boolean'
    && isRoomId(currentRoom)
    && validFlags(flags)
    && validStats(stats);
}

function validZombieSnapshots(value: unknown): value is GameSave['zombies'] {
  return isRecord(value) && ZOMBIE_IDS.every((id) => isZombieSnapshot(id, value[id]));
}

export function isGameSave(value: unknown): value is GameSave | LegacyGameSave {
  if (!isRecord(value)) return false;
  const validZombies = !Object.hasOwn(value, 'zombies') || validZombieSnapshots(value.zombies);
  return validZombies && validSaveFields(value);
}

export function readGameSave(value: unknown): GameSave | null {
  if (!isRecord(value) || !isRecord(value.flags)) return null;
  const candidate = {
    ...value,
    flags: Object.hasOwn(value.flags, 'r02WalkieTriggered')
      ? value.flags
      : { ...value.flags, r02WalkieTriggered: false },
  } satisfies Record<string, unknown>;
  if (!validSaveFields(candidate)) return null;
  const { flags } = candidate;
  if (!Object.hasOwn(value, 'zombies')) return { ...candidate, zombies: initialZombieSnapshots(flags.powerRestored) };
  if (!validZombieSnapshots(value.zombies)) return null;
  return { ...candidate, zombies: value.zombies };
}
