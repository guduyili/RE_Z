import { create } from 'zustand';

interface GraphicsPreferences {
  postFxEnabled: boolean;
  togglePostFx: () => void;
}

export const useGraphicsStore = create<GraphicsPreferences>((set) => ({
  postFxEnabled: true,
  togglePostFx: () => set(({ postFxEnabled }) => ({ postFxEnabled: !postFxEnabled })),
}));
