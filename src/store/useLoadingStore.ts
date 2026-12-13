import { create } from 'zustand';

export interface LoadingStages {
  levelReady: boolean;
  propsReady: boolean;
  shadersCompiled: boolean;
}

export interface LoadingProgress {
  percent: number;
  label: string;
  ready: boolean;
}

interface LoadingStore extends LoadingStages {
  markLevelReady: () => void;
  markPropsReady: () => void;
  markShadersCompiled: () => void;
  resetLoading: () => void;
}

const initialStages: LoadingStages = {
  levelReady: false,
  propsReady: false,
  shadersCompiled: false,
};

export function getLoadingProgress({ levelReady, propsReady, shadersCompiled }: LoadingStages): LoadingProgress {
  const ready = levelReady && propsReady && shadersCompiled;
  if (ready) return { percent: 100, label: '冷库场景预热完成', ready: true };
  const percent = (levelReady ? 45 : 0) + (propsReady ? 30 : 0) + (shadersCompiled ? 25 : 0);
  if (!levelReady) return { percent, label: '正在加载冷库建筑与光照…', ready: false };
  if (!propsReady) return { percent, label: '正在加载冷库检疫道具…', ready: false };
  return { percent, label: '正在预热灯光与着色器…', ready: false };
}

export const useLoadingStore = create<LoadingStore>((set) => ({
  ...initialStages,
  markLevelReady: () => set((state) => (state.levelReady ? state : { levelReady: true })),
  markPropsReady: () => set((state) => (state.propsReady ? state : { propsReady: true })),
  markShadersCompiled: () => set((state) => (state.shadersCompiled ? state : { shadersCompiled: true })),
  resetLoading: () => set(initialStages),
}));
