import { create } from 'zustand';

interface GraphicsPreferences {
  perfOverlayEnabled: boolean;
  togglePerfOverlay: () => void;
  postFxEnabled: boolean;
  togglePostFx: () => void;
}

export const useGraphicsStore = create<GraphicsPreferences>((set) => ({
  perfOverlayEnabled: false,
  togglePerfOverlay: () => set(({ perfOverlayEnabled }) => ({ perfOverlayEnabled: !perfOverlayEnabled })),
  postFxEnabled: true,
  togglePostFx: () => set(({ postFxEnabled }) => ({ postFxEnabled: !postFxEnabled })),
}));
