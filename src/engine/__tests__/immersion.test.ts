import { expect, it } from 'vitest';
import {
  createGrappleState, createHeadBobState, escapeGrapple, stepGrapple, stepHeadBob, triggerGrapple,
} from '../immersion';

const walk = { horizontalSpeed: 2.2, isSprinting: false, isAiming: false, healthStatus: 'FINE', delta: 0.01 } as const;

it('keeps idle still, then damps the last stride without another footfall', () => {
  const state = createHeadBobState();
  const idle = { ...walk, horizontalSpeed: 0 };
  expect(stepHeadBob(state, idle)).toMatchObject({ offsetY: 0, roll: 0, stepTriggered: false });
  stepHeadBob(state, { ...walk, delta: 0.1 });
  const before = Math.abs(state.offsetX);
  expect(before).toBeGreaterThan(0);
  stepHeadBob(state, idle);
  expect(Math.abs(state.offsetX)).toBeLessThan(before);
  expect(Math.abs(state.offsetX)).toBeGreaterThan(0);
  for (let i = 0; i < 120; i++) expect(stepHeadBob(state, idle).stepTriggered).toBe(false);
  expect(state).toMatchObject({ offsetX: 0, offsetY: 0, roll: 0, flashlightBobX: 0, flashlightBobY: 0 });
});

it.each([false, true])('emits exactly one contact per half stride, sprint=%s', (sprint) => {
  const state = createHeadBobState();
  const contacts: number[] = [];
  for (let i = 1; i <= 100; i++) {
    const result = stepHeadBob(state, { ...walk, isSprinting: sprint, horizontalSpeed: sprint ? 4.1 : 2.2 });
    if (result.stepTriggered) contacts.push(i);
  }
  expect(contacts).toEqual(sprint ? [24, 48, 72, 96] : [37, 74]);
});

it('alternates the loaded and limping stride durations in DANGER', () => {
  const state = createHeadBobState();
  const contacts: number[] = [];
  for (let i = 1; i <= 120; i++) {
    if (stepHeadBob(state, { ...walk, healthStatus: 'DANGER' }).stepTriggered) contacts.push(i);
  }
  const [a = 0, b = 0, c = 0] = contacts;
  expect(contacts).toHaveLength(3);
  expect(Math.abs((c - b) - (b - a))).toBeGreaterThan(3);
});

it('suppresses all camera offsets immediately while aiming without stopping the cadence', () => {
  const state = createHeadBobState();
  stepHeadBob(state, { ...walk, delta: 0.08 });
  const aim = { ...state };
  const normal = stepHeadBob(state, walk);
  const steady = stepHeadBob(aim, { ...walk, isAiming: true });
  for (const key of ['offsetX', 'offsetY', 'roll'] as const) {
    expect(Math.abs(steady[key])).toBeLessThan(0.08 * Math.abs(normal[key]));
  }
  expect(aim.phase).toBe(state.phase);
  expect(normal.flashlightBobX * normal.flashlightBobY).not.toBe(0);
});

it('charges one bite at 850 ms even on overlapping hits', () => {
  const grapple = createGrappleState();
  triggerGrapple(grapple, 'zombie_a');
  expect(stepGrapple(grapple, 0.84)).toEqual({ finished: false, biteDamage: 0 });
  triggerGrapple(grapple, 'zombie_d');
  expect(stepGrapple(grapple, 0.01)).toEqual({ finished: true, biteDamage: 6 });
  expect(grapple.active).toBe(false);
  expect(stepGrapple(grapple, 1).biteDamage).toBe(0);
  expect(escapeGrapple(grapple).escaped).toBe(false);
});

it('releases the original attacker and cancels the delayed bite', () => {
  const grapple = createGrappleState();
  triggerGrapple(grapple, 'zombie_e');
  stepGrapple(grapple, 0.849);
  expect(escapeGrapple(grapple)).toEqual({ escaped: true, zombieId: 'zombie_e' });
  expect(grapple.active).toBe(false);
  expect(stepGrapple(grapple, 1).biteDamage).toBe(0);
});

it('rejects invalid frame input without poisoning subsequent updates', () => {
  const bob = createHeadBobState();
  expect(() => stepHeadBob(bob, { ...walk, delta: NaN })).toThrow(/NaN/);
  expect(bob.phase).toBe(0);
  const grapple = createGrappleState();
  expect(() => triggerGrapple(grapple, 'ghost')).toThrow(/ghost/);
  expect(grapple.active).toBe(false);
});

it('rejects a delta that would overflow the phase accumulator', () => {
  const state = createHeadBobState();
  expect(() => stepHeadBob(state, { ...walk, delta: Number.MAX_VALUE })).toThrow(/FRAME_DELTA/);
  expect(state.phase).toBe(0);
});
