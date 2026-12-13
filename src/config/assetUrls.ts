import { optionalLevelAsset } from '../schemas/blenderLevel';
import { GENERATED_ASSETS } from './generatedAssets';

type Defaults = Partial<Record<keyof typeof GENERATED_ASSETS, string | undefined>>;

function withBase(path: string | undefined, baseUrl: unknown): string | undefined {
  if (!path || !path.startsWith('/')) return path;
  if (typeof baseUrl !== 'string' || baseUrl === '/' || baseUrl.length === 0) return path;
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

export function resolveAssets(env: Readonly<Record<string, unknown>>, generated: Defaults) {
  const resolve = (override: unknown, fallback: string | undefined) =>
    withBase(optionalLevelAsset(override) ?? fallback, env.BASE_URL);
  return {
    level: resolve(env.VITE_LEVEL_GLB_URL, generated.level),
    props: resolve(env.VITE_PROPS_GLB_URL, generated.props),
    zombie: resolve(env.VITE_ZOMBIE_GLB_URL, generated.zombie),
    boss: resolve(env.VITE_BOSS_GLB_URL, generated.boss),
    player: resolve(env.VITE_PLAYER_GLB_URL, generated.player),
    pistol: resolve(env.VITE_PISTOL_GLB_URL, generated.pistol),
    shotgun: resolve(env.VITE_SHOTGUN_GLB_URL, generated.shotgun),
    ktx2: resolve(env.VITE_LEVEL_KTX2_TRANSCODER_PATH, generated.ktx2),
    // A custom level must retain its own scene extras (including intensity).
    lightMap: withBase(optionalLevelAsset(env.VITE_LEVEL_LIGHTMAP_URL), env.BASE_URL),
  };
}

export const ASSET_URLS = resolveAssets(import.meta.env, GENERATED_ASSETS);
