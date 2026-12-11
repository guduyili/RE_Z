import { isRecord } from './primitives';

const CONTROL_SCHEMES = ['auto', 'mouse', 'trackpad', 'touch'] as const;
const AIM_MODES = ['hold', 'toggle'] as const;

export type ControlScheme = (typeof CONTROL_SCHEMES)[number];
export type AimMode = (typeof AIM_MODES)[number];

export interface ControlPreferences {
  controlScheme: ControlScheme;
  aimMode: AimMode;
}

function isControlScheme(value: unknown): value is ControlScheme {
  return typeof value === 'string' && (CONTROL_SCHEMES as readonly string[]).includes(value);
}

function isAimMode(value: unknown): value is AimMode {
  return typeof value === 'string' && (AIM_MODES as readonly string[]).includes(value);
}

export function readControlPreferences(value: unknown): ControlPreferences | null {
  if (!isRecord(value)) return null;
  const { controlScheme, aimMode } = value;
  if (!isControlScheme(controlScheme) || !isAimMode(aimMode)) return null;
  return { controlScheme, aimMode };
}
