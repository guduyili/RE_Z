import { ZOMBIE_IDS } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { assertAttackerId, assertDelta, assertHeadBobInput } from '../schemas/immersion';
import type { HeadBobInput } from '../schemas/immersion';

export const GRAPPLE_SECONDS = 0.85;
const TAU = Math.PI * 2;

export function createHeadBobState() {
  return {
    phase: 0, amplitude: 0, offsetX: 0, offsetY: 0, roll: 0,
    flashlightBobX: 0, flashlightBobY: 0, stepTriggered: false,
  };
}

type HeadBob = ReturnType<typeof createHeadBobState>;

export function stepHeadBob(state: HeadBob, input: HeadBobInput): HeadBob {
  assertHeadBobInput(input);
  const { horizontalSpeed, isSprinting, isAiming, healthStatus, delta } = input;
  const moving = horizontalSpeed > 0.15;
  const limp = healthStatus === 'DANGER' ? 0.17 : 0;
  const rate = (isSprinting ? 13.2 : 8.5) * (1 + limp * Math.sin(state.phase));
  const next = state.phase + (moving ? rate * delta : 0);
  state.stepTriggered = Math.floor(next / Math.PI) > Math.floor(state.phase / Math.PI);
  state.phase = next % TAU;
  const target = Math.min(1, horizontalSpeed) * (isSprinting ? 1.5 : 1);
  state.amplitude += ((moving ? target : 0) - state.amplitude) * (1 - Math.exp(-12 * delta));
  if (state.amplitude < 0.0001) state.amplitude = 0;

  const amplitude = state.amplitude * (isAiming ? 0.06 : 1);
  const sway = amplitude ? amplitude * Math.sin(state.phase) : 0;
  const lift = amplitude ? -amplitude * Math.cos(2 * state.phase) * (1 + limp * Math.cos(state.phase)) : 0;
  state.offsetX = sway * 0.018;
  state.offsetY = lift * 0.016;
  state.roll = sway * 0.006;
  state.flashlightBobX = sway * 0.013;
  state.flashlightBobY = lift * 0.011;
  return state;
}

interface Grapple {
  active: boolean;
  zombieId: ZombieId | null;
  remaining: number;
}

export function createGrappleState(): Grapple {
  return { active: false, zombieId: null, remaining: 0 };
}

export function triggerGrapple(grapple: Grapple, zombieId: unknown): void {
  assertAttackerId(zombieId);
  const id = ZOMBIE_IDS.find((candidate) => candidate === zombieId);
  if (!id) throw new RangeError(`Rule[GRAPPLE_TARGET] 实际为 ${zombieId}，预期 ${ZOMBIE_IDS.join('、')}`);
  if (grapple.active) return;
  grapple.active = true;
  grapple.zombieId = id;
  grapple.remaining = GRAPPLE_SECONDS;
}

export function stepGrapple(grapple: Grapple, delta: number) {
  assertDelta(delta);
  if (!grapple.active) return { finished: false, biteDamage: 0 };
  grapple.remaining -= delta;
  if (grapple.remaining > 1e-9) return { finished: false, biteDamage: 0 };
  Object.assign(grapple, createGrappleState());
  return { finished: true, biteDamage: 6 };
}

export function escapeGrapple(grapple: Grapple) {
  const { zombieId } = grapple;
  if (!grapple.active || !zombieId) return { escaped: false, zombieId: null } as const;
  Object.assign(grapple, createGrappleState());
  return { escaped: true, zombieId } as const;
}
