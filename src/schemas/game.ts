import { HEALTH } from '../config/combat';
import type { WeaponId } from '../config/combat';
import { ROOMS } from '../config/level';
import type { RoomId } from '../config/level';
import { isWeaponId } from './inventory';
import { isFiniteBetween, isIntegerBetween, isRecord } from './primitives';

export type GameMode = 'TITLE' | 'PLAYING' | 'INVENTORY' | 'DOCUMENT' | 'KEYPAD' | 'STORAGE' | 'PAUSED' | 'CLEAR' | 'GAMEOVER';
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

export interface GameSave {
  hp: number;
  mode: SaveMode;
  damageReductionUntilMs: number;
  equippedWeapon: WeaponId;
  flashlightOn: boolean;
  currentRoom: RoomId;
  flags: GameFlags;
  stats: GameStats;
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

export function isGameSave(value: unknown): value is GameSave {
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

export function readGameSave(value: unknown): GameSave | null {
  if (!isRecord(value) || !isRecord(value.flags)) return null;
  const candidate = Object.hasOwn(value.flags, 'r02WalkieTriggered')
    ? value
    : { ...value, flags: { ...value.flags, r02WalkieTriggered: false } };
  return isGameSave(candidate) ? candidate : null;
}
