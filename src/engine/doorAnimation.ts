import type { DoorId } from '../config/level';

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function stepDoorOpenProgress(current: number, isOpen: boolean, deltaSec: number): number {
  const step = Math.max(0, deltaSec) / 0.55;
  const next = clamp(current) + (isOpen ? step : -step);
  if (next < 1e-9) return 0;
  return next > 1 - 1e-9 ? 1 : next;
}

export function getDoorTransform(doorId: DoorId, progress: number) {
  const eased = 1 - (1 - clamp(progress)) ** 3;
  const hinged = doorId === 'DOOR_LATCH_R02' || doorId === 'DOOR_SHORTCUT_R06';
  return {
    rotationY: hinged ? eased * 98 * Math.PI / 180 : 0,
    offsetX: doorId === 'DOOR_POWER_R06' ? eased * 2.05 : 0,
    offsetY: doorId === 'DOOR_EXIT_R01' ? eased * 2 : 0,
  };
}
