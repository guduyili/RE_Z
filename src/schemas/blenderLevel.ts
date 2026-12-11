import { isRecord } from './primitives';

interface LightmapReference {
  url: string;
  intensity: number;
}

export function optionalLevelAsset(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function readLightmapReference(value: unknown): LightmapReference | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || typeof value.url !== 'string' || !value.url.trim()) {
    throw new TypeError(`Rule[GLB_LIGHTMAP_REFERENCE] 光照图引用为 ${JSON.stringify(value)}，需要包含非空 url 的对象`);
  }
  const intensity = value.intensity === undefined ? 1 : value.intensity;
  if (typeof intensity !== 'number' || !Number.isFinite(intensity) || intensity < 0) {
    throw new RangeError(`Rule[GLB_LIGHTMAP_INTENSITY] 光照图强度为 ${String(intensity)}，需要非负有限数值`);
  }
  return { url: value.url, intensity };
}
