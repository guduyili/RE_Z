import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { readControlPreferences } from '../schemas/controls';
import type { ControlPreferences, ControlScheme } from '../schemas/controls';
import { safeStorage } from './storage';

export type { ControlScheme };
export type EffectiveControlScheme = Exclude<ControlScheme, 'auto'>;

interface ControlStore extends ControlPreferences {
  cycleControlScheme: () => void;
  toggleAimMode: () => void;
}

const nextScheme: Record<ControlScheme, ControlScheme> = {
  auto: 'mouse', mouse: 'trackpad', trackpad: 'touch', touch: 'auto',
};

export function resolveControlScheme(scheme: ControlScheme, isCoarseTouch: boolean): EffectiveControlScheme {
  return scheme === 'auto' ? (isCoarseTouch ? 'touch' : 'mouse') : scheme;
}

export function detectCoarseTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(pointer: coarse)')?.matches && !window.matchMedia?.('(pointer: fine)')?.matches);
}

export function requiresPointerLock(effective: EffectiveControlScheme): boolean {
  return effective === 'mouse';
}

const isCoarseTouch = detectCoarseTouchDevice();

export function selectEffectiveControlScheme({ controlScheme }: ControlPreferences): EffectiveControlScheme {
  return resolveControlScheme(controlScheme, isCoarseTouch);
}

export const useControlStore = create<ControlStore>()(persist((set) => ({
  controlScheme: 'auto',
  aimMode: 'hold',
  cycleControlScheme: () => set(({ controlScheme }) => ({ controlScheme: nextScheme[controlScheme] })),
  toggleAimMode: () => set(({ aimMode }) => ({ aimMode: aimMode === 'hold' ? 'toggle' : 'hold' })),
}), {
  name: 're-z-controls',
  storage: createJSONStorage(() => safeStorage),
  partialize: ({ controlScheme, aimMode }): ControlPreferences => ({ controlScheme, aimMode }),
  merge: (persisted, current) => {
    const preferences = readControlPreferences(persisted);
    return preferences ? { ...current, ...preferences } : current;
  },
}));

export function getEffectiveControlScheme(): EffectiveControlScheme {
  return selectEffectiveControlScheme(useControlStore.getState());
}
