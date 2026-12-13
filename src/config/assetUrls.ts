import { optionalLevelAsset } from '../schemas/blenderLevel';
import { GENERATED_ASSETS } from './generatedAssets';

type Defaults = Partial<Record<keyof typeof GENERATED_ASSETS, string | undefined>>;

export function resolveAssets(env: Readonly<Record<string, unknown>>, generated: Defaults) {
  return {
    level: optionalLevelAsset(env.VITE_LEVEL_GLB_URL) ?? generated.level,
    props: optionalLevelAsset(env.VITE_PROPS_GLB_URL) ?? generated.props,
    pistol: optionalLevelAsset(env.VITE_PISTOL_GLB_URL) ?? generated.pistol,
    shotgun: optionalLevelAsset(env.VITE_SHOTGUN_GLB_URL) ?? generated.shotgun,
    ktx2: optionalLevelAsset(env.VITE_LEVEL_KTX2_TRANSCODER_PATH) ?? generated.ktx2,
    // A custom level must retain its own scene extras (including intensity).
    lightMap: optionalLevelAsset(env.VITE_LEVEL_LIGHTMAP_URL),
  };
}

export const ASSET_URLS = resolveAssets(import.meta.env, GENERATED_ASSETS);
