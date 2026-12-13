import { isRecord } from './primitives';

const QUALITY_PRESETS = ['high', 'medium', 'low'] as const;

export type QualityPreset = (typeof QUALITY_PRESETS)[number];

export interface GraphicsPreferences {
  qualityPreset: QualityPreset;
  postFxEnabled: boolean;
}

function isQualityPreset(value: unknown): value is QualityPreset {
  return typeof value === 'string' && (QUALITY_PRESETS as readonly string[]).includes(value);
}

export function readGraphicsPreferences(value: unknown): GraphicsPreferences | null {
  if (!isRecord(value)) return null;
  const { qualityPreset, postFxEnabled } = value;
  if (!isQualityPreset(qualityPreset) || typeof postFxEnabled !== 'boolean') return null;
  return { qualityPreset, postFxEnabled };
}
