import { FOCUS, MOVEMENT_SPEEDS } from '../config/combat';
import type { HealthStatus } from '../config/combat';
import { runtimeState } from './runtimeState';

export function getMovement(
  right: number, forward: number, sprint: boolean, aiming: boolean, status: HealthStatus, yaw: number,
): { x: number; z: number; sprinting: boolean } {
  const sprinting = sprint && forward > 0 && Math.abs(right) <= 0.35 && !aiming;
  let speed: number = status === 'DANGER' ? MOVEMENT_SPEEDS.dangerWalk : MOVEMENT_SPEEDS.walk;
  if (aiming) speed = MOVEMENT_SPEEDS.aimWalk;
  if (sprinting) speed = MOVEMENT_SPEEDS.sprint;
  const length = Math.max(1, Math.hypot(right, forward));
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: (right * cos - forward * sin) / length * speed,
    z: (-right * sin - forward * cos) / length * speed,
    sprinting,
  };
}

export function updateFocus(delta: number, angularSpeed: number): void {
  const steady = runtimeState.isAiming && runtimeState.horizontalSpeed < FOCUS.maxSpeedForFocus
    && angularSpeed < FOCUS.maxAngularSpeedForFocus;
  let progress = steady ? Math.min(1, runtimeState.focusProgress + delta / FOCUS.focusDurationSec) : 0;
  // Snap the last floating-point increment to the exact fully focused state.
  if (1 - progress < 1e-9) progress = 1;
  runtimeState.focusProgress = progress;
  runtimeState.isFocused = progress === 1;
  runtimeState.crosshairRadiusPx = FOCUS.radiusMaxPx - progress * (FOCUS.radiusMaxPx - FOCUS.radiusMinPx);
}
