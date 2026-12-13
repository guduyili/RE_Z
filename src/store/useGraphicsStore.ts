import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { PersistStorage } from 'zustand/middleware';
import { readGraphicsPreferences } from '../schemas/graphics';
import type { GraphicsPreferences, QualityPreset } from '../schemas/graphics';
import { safeStorage } from './storage';

export type { QualityPreset };

export interface QualitySettings {
  label: string;
  dpr: [number, number];
  shadowMapSize: number;
  environmentIntensity: number;
  defaultPostFx: boolean;
}

const QUALITY_SETTINGS: Record<QualityPreset, QualitySettings> = {
  high: { label: '高', dpr: [1, 1.5], shadowMapSize: 1024, environmentIntensity: 0.14, defaultPostFx: true },
  medium: { label: '中', dpr: [1, 1.25], shadowMapSize: 1024, environmentIntensity: 0.14, defaultPostFx: true },
  low: { label: '低', dpr: [1, 1], shadowMapSize: 512, environmentIntensity: 0.1, defaultPostFx: false },
};

const NEXT_QUALITY: Record<QualityPreset, QualityPreset> = {
  high: 'medium',
  medium: 'low',
  low: 'high',
};

export function getQualitySettings(preset: QualityPreset): QualitySettings {
  return QUALITY_SETTINGS[preset];
}

interface GraphicsStore extends GraphicsPreferences {
  perfOverlayEnabled: boolean;
  cycleQualityPreset: () => void;
  togglePostFx: () => void;
  togglePerfOverlay: () => void;
}

const baseJsonStorage = createJSONStorage<GraphicsPreferences>(() => safeStorage);

const graphicsStorage: PersistStorage<GraphicsPreferences> | undefined = baseJsonStorage
  ? {
      getItem(name) {
        try {
          return baseJsonStorage.getItem(name);
        } catch {
          return null;
        }
      },
      setItem: (name, value) => baseJsonStorage.setItem(name, value),
      removeItem: (name) => baseJsonStorage.removeItem(name),
    }
  : undefined;

export const useGraphicsStore = create<GraphicsStore>()(persist((set) => ({
  qualityPreset: 'high',
  postFxEnabled: QUALITY_SETTINGS.high.defaultPostFx,
  perfOverlayEnabled: false,
  cycleQualityPreset: () => set(({ qualityPreset }) => {
    const next = NEXT_QUALITY[qualityPreset];
    return { qualityPreset: next, postFxEnabled: QUALITY_SETTINGS[next].defaultPostFx };
  }),
  togglePostFx: () => set(({ postFxEnabled }) => ({ postFxEnabled: !postFxEnabled })),
  togglePerfOverlay: () => set(({ perfOverlayEnabled }) => ({ perfOverlayEnabled: !perfOverlayEnabled })),
}), {
  name: 're-z-graphics',
  storage: graphicsStorage,
  partialize: ({ qualityPreset, postFxEnabled }): GraphicsPreferences => ({ qualityPreset, postFxEnabled }),
  merge: (persisted, current) => {
    const preferences = readGraphicsPreferences(persisted);
    return preferences ? { ...current, ...preferences } : current;
  },
}));
