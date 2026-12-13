import { useEffect, useState } from 'react';
import type { AssetBuilder } from './characterAssetLoader';
import { loadOptionalGlb } from './characterAssetLoader';

export function useOptionalGlb<T extends { dispose(): void }>(
  url: unknown, build: AssetBuilder<T>,
): T | undefined {
  const [asset, setAsset] = useState<{ url: unknown; instance: T }>();
  useEffect(() => {
    let active = true;
    setAsset(undefined);
    let release: (() => void) | undefined;
    void loadOptionalGlb(url, build).then((loaded) => {
      if (!loaded) return;
      if (!active) return loaded.dispose();
      release = loaded.dispose;
      setAsset({ url, instance: loaded.instance });
    }).catch((error: unknown) => {
      if (active) console.warn('GLB 加载失败，沿用程序化模型', url, error);
    });
    return () => {
      active = false;
      release?.();
    };
  }, [url, build]);
  return asset && asset.url === url ? asset.instance : undefined;
}
