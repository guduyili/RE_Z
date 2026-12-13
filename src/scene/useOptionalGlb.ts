import { ASSET_URLS } from '../config/assetUrls';
import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import type { AssetBuilder } from './characterAssetLoader';
import { loadOptionalGlb } from './characterAssetLoader';

export function useOptionalGlb<T extends { dispose(): void }>(
  url: unknown, build: AssetBuilder<T>, onSettled?: () => void,
): T | undefined {
  const renderer = useThree((state) => state.gl);
  const [asset, setAsset] = useState<{ url: unknown; instance: T }>();
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  useEffect(() => {
    let active = true;
    setAsset(undefined);
    let release: (() => void) | undefined;
    void loadOptionalGlb(url, build, renderer, ASSET_URLS.ktx2).then((loaded) => {
      if (!loaded) return;
      if (!active) return loaded.dispose();
      release = loaded.dispose;
      setAsset({ url, instance: loaded.instance });
    }).catch((error: unknown) => {
      if (active) console.warn('GLB 加载失败，沿用程序化模型', url, error);
    }).finally(() => {
      if (active) settledRef.current?.();
    });
    return () => {
      active = false;
      release?.();
    };
  }, [url, build, renderer]);
  return asset && asset.url === url ? asset.instance : undefined;
}
