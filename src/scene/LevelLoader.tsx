import { useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ASSET_URLS } from '../config/assetUrls';
import { useLoadingStore } from '../store/useLoadingStore';
import { loadBlenderLevel } from './blenderLevelAssets';
import type { BlenderLevelOptions } from './blenderLevelAssets';
import type { ParsedBlenderLevel } from './levelParser';
import { LevelWithInteractions } from './WhiteboxLevel';

export interface LevelLoaderProps extends Partial<BlenderLevelOptions> {
  children?: (level?: ParsedBlenderLevel, navReady?: boolean) => ReactNode;
}

type LoadedLevel = Awaited<ReturnType<typeof loadBlenderLevel>>;

function useBlenderLevel({ glbUrl, lightMapUrl, ktx2TranscoderPath }: BlenderLevelOptions) {
  const renderer = useThree((state) => state.gl);
  const [state, setState] = useState<{ status: 'loading' | 'loaded' | 'fallback'; asset?: LoadedLevel }>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    let allocated: LoadedLevel | undefined;
    void loadBlenderLevel({ glbUrl, lightMapUrl, ktx2TranscoderPath }, renderer)
      .then((loaded) => {
        if (!active) loaded.dispose();
        else {
          allocated = loaded;
          setState({ status: 'loaded', asset: loaded });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          console.warn('冷库 GLB 加载失败，已使用程序化冷库', error);
          setState({ status: 'fallback' });
        }
      })
      .finally(() => {
        if (active) useLoadingStore.getState().markLevelReady();
      });
    return () => {
      active = false;
      allocated?.dispose();
    };
  }, [glbUrl, lightMapUrl, ktx2TranscoderPath, renderer]);
  return state;
}

function ImportedLevel({ asset }: { asset: LoadedLevel }) {
  return (
    <>
      <primitive object={asset.root} />
      <RigidBody type="fixed" colliders={false} name="Blender 关卡碰撞">
        {asset.parsed.colliders.map(({ name, center, size: [x, y, z] }, index) => (
          <CuboidCollider key={`${name}-${index}`} position={center} args={[x / 2, y / 2, z / 2]} />
        ))}
      </RigidBody>
    </>
  );
}

function BlenderLevel({ children, ...options }: BlenderLevelOptions & Pick<LevelLoaderProps, 'children'>) {
  const { status, asset } = useBlenderLevel(options);
  return (
    <>
      <LevelWithInteractions anchors={asset?.parsed.doors} loading={status === 'loading'}>
        {asset && <ImportedLevel asset={asset} />}
      </LevelWithInteractions>
      {children?.(asset?.parsed, status !== 'loading')}
    </>
  );
}

export function LevelLoader({
  glbUrl = ASSET_URLS.level, lightMapUrl = ASSET_URLS.lightMap, ktx2TranscoderPath = ASSET_URLS.ktx2, children,
}: LevelLoaderProps) {
  useEffect(() => {
    if (!glbUrl) useLoadingStore.getState().markLevelReady();
  }, [glbUrl]);
  if (!glbUrl) return <><LevelWithInteractions />{children?.(undefined, true)}</>;
  return (
    <BlenderLevel key={JSON.stringify([glbUrl, lightMapUrl, ktx2TranscoderPath])}
      glbUrl={glbUrl} lightMapUrl={lightMapUrl} ktx2TranscoderPath={ktx2TranscoderPath}>
      {children}
    </BlenderLevel>
  );
}
