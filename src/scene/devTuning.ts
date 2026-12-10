import { useGameStore } from '../store/useGameStore';

export const devTuning = { moveMultiplier: 1, flashlightAngle: 0.45 };

export function togglePowerPreview(): void {
  if (!import.meta.env.DEV) return;
  const { flags, restorePower } = useGameStore.getState();
  if (!flags.powerRestored) restorePower();
  else useGameStore.setState({ flags: { ...flags, powerRestored: false, r02LightExploded: false } });
}
