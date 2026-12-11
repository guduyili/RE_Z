import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { getHealthStatus, HEALTH } from '../config/combat';
import type { HealthStatus, WeaponId } from '../config/combat';
import type { DocumentId } from '../config/documents';
import { ITEMS } from '../config/items';
import type { DoorId, RoomId } from '../config/level';
import type { ZombieId } from '../config/zombies';
import { applyHurtImpulse } from '../engine/combatFxPool';
import { resetRuntimeState, restoreZombieRuntime, runtimeState } from '../engine/runtimeState';
import { setZombieState } from '../engine/zombieCombat';
import { initialZombieSnapshots, isZombieSnapshot, readGameSave } from '../schemas/game';
import type { GameFlags, GameMode, GameSave, GameStats, ZombieSnapshot } from '../schemas/game';
import { safeStorage } from './storage';

export type { GameMode };
type ShortcutId = Extract<DoorId, 'DOOR_LATCH_R02' | 'DOOR_SHORTCUT_R06'>;

interface GameState extends Omit<GameSave, 'mode'> {
  mode: GameMode;
  previousMode: GameMode;
  healthStatus: HealthStatus;
  activeDocumentId: DocumentId | null;
  toastMessage: string | null;
  toastId: number;
}

interface GameActions {
  startGame: () => void;
  openDocument: (docId: DocumentId) => void;
  openKeypad: () => void;
  openStorage: () => void;
  closeModal: () => void;
  markDrawerOpened: (drawerId: string) => void;
  markWalkieTriggered: () => void;
  unmarkLootCollected: (sourceId: string) => void;
  showToast: (message: string) => void;
  clearToast: () => void;
  manualSave: () => boolean;
  attemptExit: (hasRedCard: boolean) => boolean;
  setMode: (mode: GameMode) => void;
  pauseFromPointerUnlock: () => void;
  toggleInventory: () => void;
  togglePause: () => void;
  toggleMap: () => void;
  applyDamage: (amount: number) => void;
  healPlayer: (amount: number, reductionSec?: number) => boolean;
  toggleFlashlight: () => void;
  equipWeapon: (weapon: WeaponId) => void;
  setCurrentRoom: (room: RoomId) => void;
  restorePower: () => void;
  syncZombieSnapshot: (id: ZombieId, patch: Partial<ZombieSnapshot>) => void;
  spawnPowerZombies: () => void;
  unlockDoor: (door: ShortcutId) => void;
  openSafe: () => void;
  openGunCabinet: () => boolean;
  recordShot: (hit?: boolean) => void;
  incrementSaveCount: () => void;
  markLootCollected: (id: string) => void;
  resetGame: () => void;
}

type GameStore = GameState & GameActions;

const modalModes: readonly GameMode[] = ['INVENTORY', 'DOCUMENT', 'KEYPAD', 'STORAGE', 'MAP'];

const transitions: Record<GameMode, readonly GameMode[]> = {
  TITLE: ['PLAYING'],
  PLAYING: ['INVENTORY', 'DOCUMENT', 'KEYPAD', 'STORAGE', 'MAP', 'PAUSED', 'CLEAR', 'GAMEOVER'],
  INVENTORY: ['PLAYING', 'STORAGE'],
  DOCUMENT: ['PLAYING'],
  KEYPAD: ['PLAYING'],
  STORAGE: ['PLAYING', 'INVENTORY'],
  MAP: ['PLAYING'],
  PAUSED: ['PLAYING'],
  CLEAR: [],
  GAMEOVER: [],
};

function initialState(): GameState {
  return {
    mode: 'TITLE', previousMode: 'TITLE', hp: HEALTH.maxHp, healthStatus: 'FINE',
    damageReductionUntilMs: 0, equippedWeapon: 'wpn_pistol', flashlightOn: true, currentRoom: 'R01',
    flags: {
      powerRestored: false, r02LatchUnlocked: false, r03SafeOpened: false, r01GunCabinetOpened: false,
      r06ShortcutUnlocked: false, r02LightExploded: false, r02WalkieTriggered: false,
      openedDrawers: [], readDocuments: [], collectedLootIds: [],
    },
    zombies: initialZombieSnapshots(),
    activeDocumentId: null, toastMessage: null, toastId: 0,
    stats: { startedAtMs: null, elapsedSec: 0, savesCount: 0, shotsFired: 0, shotsHit: 0, damageTakenCount: 0 },
  };
}

let playSegmentStartedAtMs: number | null = null;

function statsWithElapsed(stats: GameStats, now = Date.now()): GameStats {
  return playSegmentStartedAtMs === null ? stats : {
    ...stats, elapsedSec: stats.elapsedSec + Math.max(0, now - playSegmentStartedAtMs) / 1_000,
  };
}

function modeUpdate(state: GameState, mode: GameMode): Pick<GameState, 'mode' | 'previousMode' | 'stats'> {
  const now = Date.now();
  const stats = statsWithElapsed(state.stats, now);
  playSegmentStartedAtMs = mode === 'PLAYING' ? now : null;
  return {
    mode, previousMode: state.mode,
    stats: { ...stats, startedAtMs: stats.startedAtMs ?? (mode === 'PLAYING' ? now : null) },
  };
}

function gameSave(state: GameStore): GameSave {
  const { mode, hp, damageReductionUntilMs, equippedWeapon, flashlightOn, currentRoom, flags, stats, zombies } = state;
  const savedMode = mode === 'TITLE' || mode === 'GAMEOVER' || mode === 'CLEAR' ? mode : 'PAUSED';
  return {
    mode: savedMode, hp, damageReductionUntilMs, equippedWeapon, flashlightOn, currentRoom, flags,
    stats: statsWithElapsed(stats), zombies,
  };
}

type SetGameState = (update: Partial<GameState>) => void;
type GetGameState = () => GameStore;

function createModeActions(set: SetGameState, get: GetGameState) {
  return {
    startGame: () => {
      if (get().mode === 'TITLE') get().setMode('PLAYING');
    },
    setMode: (mode) => {
      const state = get();
      if (!transitions[state.mode].includes(mode)) return;
      const update = { ...modeUpdate(state, mode), activeDocumentId: null };
      if (mode === 'GAMEOVER') set({ ...update, hp: 0, healthStatus: 'DANGER' });
      else set(update);
    },
    pauseFromPointerUnlock: () => {
      if (get().mode === 'PLAYING') get().setMode('PAUSED');
    },
    toggleInventory: () => {
      const { mode, previousMode, setMode } = get();
      if (mode === 'INVENTORY') setMode(previousMode === 'STORAGE' ? 'STORAGE' : 'PLAYING');
      if (mode === 'PLAYING' || mode === 'STORAGE') setMode('INVENTORY');
    },
    togglePause: () => {
      const { mode, setMode } = get();
      if (mode === 'PLAYING') setMode('PAUSED');
      if (mode === 'PAUSED') setMode('PLAYING');
    },
    resetGame: () => {
      playSegmentStartedAtMs = null;
      resetRuntimeState();
      set(initialState());
    },
  } satisfies Partial<GameActions>;
}

function createPlayerActions(set: SetGameState, get: GetGameState) {
  return {
    applyDamage: (amount) => {
      const state = get();
      if (!Number.isFinite(amount) || amount <= 0 || state.hp === 0 || state.mode === 'CLEAR') return;
      const reduction = Date.now() < state.damageReductionUntilMs ? ITEMS.herb_gr.damageReduction.fraction : 0;
      const hp = Math.max(0, state.hp - amount * (1 - reduction));
      if (hp === state.hp) return;
      const update = hp === 0 ? modeUpdate(state, 'GAMEOVER') : { stats: state.stats };
      applyHurtImpulse(runtimeState, state.hp - hp);
      set({ ...update, hp, healthStatus: getHealthStatus(hp),
        stats: { ...update.stats, damageTakenCount: update.stats.damageTakenCount + 1 } });
    },
    healPlayer: (amount, reductionSec = 0) => {
      const state = get();
      if (state.hp <= 0 || state.mode === 'CLEAR' || !Number.isFinite(amount) || amount <= 0
        || !Number.isFinite(reductionSec) || reductionSec < 0) return false;
      const hp = Math.min(HEALTH.maxHp, state.hp + amount);
      const until = reductionSec > 0 ? Math.round(Date.now() + reductionSec * 1_000) : 0;
      set({ hp, healthStatus: getHealthStatus(hp), damageReductionUntilMs: Math.max(state.damageReductionUntilMs, until) });
      return true;
    },
    toggleFlashlight: () => {
      const flashlightOn = !get().flashlightOn;
      runtimeState.flashlightOn = flashlightOn;
      set({ flashlightOn });
    },
    equipWeapon: (equippedWeapon) => {
      if (equippedWeapon !== get().equippedWeapon) set({ equippedWeapon });
    },
  } satisfies Partial<GameActions>;
}

function createProgressActions(set: SetGameState, get: GetGameState) {
  const setFlag = (flag: keyof Pick<GameFlags,
    'r02LatchUnlocked' | 'r06ShortcutUnlocked' | 'r03SafeOpened' | 'r01GunCabinetOpened' | 'r02WalkieTriggered'>): void => {
    const { flags } = get();
    if (!flags[flag]) set({ flags: { ...flags, [flag]: true } });
  };

  return {
    setCurrentRoom: (currentRoom) => {
      if (currentRoom !== get().currentRoom) set({ currentRoom });
    },
    unlockDoor: (door) => setFlag(door === 'DOOR_LATCH_R02' ? 'r02LatchUnlocked' : 'r06ShortcutUnlocked'),
    openSafe: () => setFlag('r03SafeOpened'),
    markWalkieTriggered: () => setFlag('r02WalkieTriggered'),
    openGunCabinet: () => {
      if (!get().flags.powerRestored) return false;
      setFlag('r01GunCabinetOpened');
      return true;
    },
    recordShot: (hit = false) => {
      const { stats } = get();
      set({ stats: { ...stats, shotsFired: stats.shotsFired + 1, shotsHit: stats.shotsHit + Number(hit) } });
    },
    incrementSaveCount: () => {
      const { stats } = get();
      set({ stats: { ...stats, savesCount: stats.savesCount + 1 } });
    },
    markLootCollected: (id) => {
      const { flags } = get();
      if (!flags.collectedLootIds.includes(id)) set({ flags: { ...flags, collectedLootIds: [...flags.collectedLootIds, id] } });
    },
  } satisfies Partial<GameActions>;
}

function createModalActions(set: SetGameState, get: GetGameState) {
  return {
    openDocument: (docId) => {
      const state = get();
      if (state.mode !== 'PLAYING') return;
      const { flags } = state;
      const readDocuments = flags.readDocuments.includes(docId) ? flags.readDocuments : [...flags.readDocuments, docId];
      set({ ...modeUpdate(state, 'DOCUMENT'), activeDocumentId: docId, flags: { ...flags, readDocuments } });
    },
    openKeypad: () => {
      const state = get();
      if (state.mode === 'PLAYING' && !state.flags.r03SafeOpened) state.setMode('KEYPAD');
    },
    openStorage: () => {
      const state = get();
      if (state.mode === 'PLAYING') state.setMode('STORAGE');
    },
    toggleMap: () => {
      const { mode, setMode } = get();
      if (mode === 'PLAYING') setMode('MAP');
      if (mode === 'MAP') setMode('PLAYING');
    },
    closeModal: () => {
      const state = get();
      if (modalModes.includes(state.mode)) state.setMode('PLAYING');
    },
    showToast: (toastMessage) => set({ toastMessage, toastId: get().toastId + 1 }),
    clearToast: () => {
      if (get().toastMessage !== null) set({ toastMessage: null });
    },
  } satisfies Partial<GameActions>;
}

function powerZombieSnapshots(zombies: GameState['zombies']): GameState['zombies'] {
  if (zombies.zombie_b.spawned) return zombies;
  const snapshot = { ...zombies.zombie_b, spawned: true, awake: true };
  const zombie = runtimeState.zombies.zombie_b;
  Object.assign(zombie, snapshot);
  setZombieState(zombie, 'CHASE');
  return { ...zombies, zombie_b: snapshot };
}

function createZombieActions(set: SetGameState, get: GetGameState) {
  return {
    restorePower: () => {
      const { flags, zombies } = get();
      if (flags.powerRestored) return;
      set({ flags: { ...flags, powerRestored: true, r02LightExploded: true }, zombies: powerZombieSnapshots(zombies) });
    },
    spawnPowerZombies: () => {
      const { flags, zombies } = get();
      if (flags.powerRestored && !zombies.zombie_b.spawned) set({ zombies: powerZombieSnapshots(zombies) });
    },
    syncZombieSnapshot: (id, patch) => {
      const { zombies } = get();
      const previous = zombies[id];
      const snapshot = { ...previous, ...patch };
      if (!isZombieSnapshot(id, snapshot)) {
        throw new RangeError(`Rule[ZOMBIE_SNAPSHOT] ${id} 实际为 ${JSON.stringify(snapshot)}，请传入合法血量、刷出与唤醒状态`);
      }
      const zombie = runtimeState.zombies[id];
      Object.assign(zombie, snapshot);
      if (snapshot.hp === 0) setZombieState(zombie, 'DEAD');
      if (snapshot.hp === previous.hp && snapshot.spawned === previous.spawned && snapshot.awake === previous.awake) return;
      set({ zombies: { ...zombies, [id]: snapshot } });
    },
  } satisfies Pick<GameActions, 'restorePower' | 'spawnPowerZombies' | 'syncZombieSnapshot'>;
}

function createObjectiveActions(set: SetGameState, get: GetGameState) {
  return {
    markDrawerOpened: (drawerId) => {
      const { flags } = get();
      if (!flags.openedDrawers.includes(drawerId)) set({ flags: { ...flags, openedDrawers: [...flags.openedDrawers, drawerId] } });
    },
    unmarkLootCollected: (sourceId) => {
      const { flags } = get();
      if (flags.collectedLootIds.includes(sourceId)) {
        set({ flags: { ...flags, collectedLootIds: flags.collectedLootIds.filter((id) => id !== sourceId) } });
      }
    },
    manualSave: () => {
      const state = get();
      if (state.mode !== 'PLAYING' || state.currentRoom !== 'R04') return false;
      state.incrementSaveCount();
      state.showToast('已在 R04 检疫记录本存档');
      return true;
    },
    attemptExit: (hasRedCard) => {
      const state = get();
      if (state.mode !== 'PLAYING') return false;
      const { powerRestored } = state.flags;
      if (powerRestored && hasRedCard) {
        state.setMode('CLEAR');
        return true;
      }
      const missing = [];
      if (!powerRestored) missing.push('供电');
      if (!hasRedCard) missing.push('主管红色离场卡');
      state.showToast(`撤离卷帘门缺少${missing.join('与')}`);
      return false;
    },
  } satisfies Partial<GameActions>;
}

export const useGameStore = create<GameStore>()(persist((set, get) => ({
  ...initialState(),
  ...createModeActions(set, get),
  ...createPlayerActions(set, get),
  ...createProgressActions(set, get),
  ...createZombieActions(set, get),
  ...createModalActions(set, get),
  ...createObjectiveActions(set, get),
}), {
  name: 're-z-game',
  storage: createJSONStorage(() => safeStorage),
  partialize: gameSave,
  merge: (persisted, current) => {
    const saved = readGameSave(persisted);
    if (!saved) return current;
    playSegmentStartedAtMs = null;
    runtimeState.flashlightOn = saved.flashlightOn;
    runtimeState.currentRoomId = saved.currentRoom;
    restoreZombieRuntime(saved.zombies);
    // Copy only schema fields, including against persisted keys with action names.
    const { mode, hp, currentRoom, damageReductionUntilMs, equippedWeapon, flashlightOn, flags, stats, zombies } = saved;
    return {
      ...current, mode, hp, currentRoom, damageReductionUntilMs, equippedWeapon, flashlightOn, flags, stats, zombies,
      previousMode: mode === 'PAUSED' ? 'PLAYING' : mode, healthStatus: getHealthStatus(hp),
    };
  },
}));
