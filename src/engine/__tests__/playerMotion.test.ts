import { expect, it } from 'vitest';
import { getMovement, updateFocus } from '../playerMotion';
import { resetRuntimeState, runtimeState } from '../runtimeState';

it.each([
  [0, 1, true, false, 'FINE', 4.1],
  [1, 1, true, false, 'FINE', 2.2],
  [0, -1, true, false, 'FINE', 2.2],
  [1, 0, true, false, 'DANGER', 1.65],
  [0, 1, true, true, 'FINE', 1.05],
  [0, 0, true, false, 'FINE', 0],
] as const)('chooses movement speed for input (%s,%s,%s,%s,%s)', (right, forward, sprint, aiming, status, speed) => {
  const movement = getMovement(right, forward, sprint, aiming, status, 0);
  expect(Math.hypot(movement.x, movement.z)).toBeCloseTo(speed);
  expect(movement.sprinting).toBe(speed === 4.1);
});

it('rotates local movement to match the camera heading', () => {
  const { x, z } = getMovement(0, 1, false, false, 'FINE', Math.PI / 2);
  expect(x).toBeCloseTo(-2.2);
  expect(z).toBeCloseTo(0);
});

it('focuses linearly in 1.2s and resets at either strict movement threshold', () => {
  resetRuntimeState();
  runtimeState.isAiming = true;
  for (let frame = 0; frame < 36; frame++) updateFocus(1 / 60, 0);
  expect(runtimeState.crosshairRadiusPx).toBeCloseTo(17);
  expect(runtimeState.isFocused).toBe(false);
  for (let frame = 0; frame < 36; frame++) updateFocus(1 / 60, 0);
  expect(runtimeState.crosshairRadiusPx).toBe(6);
  expect(runtimeState.isFocused).toBe(true);
  updateFocus(1 / 60, 0.35);
  expect(runtimeState.focusProgress).toBe(0);
  runtimeState.horizontalSpeed = 0.15;
  updateFocus(1 / 60, 0);
  expect(runtimeState.crosshairRadiusPx).toBe(28);
  expect(runtimeState.isFocused).toBe(false);
});
