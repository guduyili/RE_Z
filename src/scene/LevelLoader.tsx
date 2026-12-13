import { useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ASSET_URLS } from '../config/assetUrls';
import type { BlenderLevelOptions } from './blenderLevelAssets';
import type { ParsedBlenderLevel } from './levelParser';
import { LevelWithInteractions } from './WhiteboxLevel';

export interface LevelLoaderProps extends Partial<BlenderLevelOptions> {
  children?: (level?: ParsedBlenderLevel) => ReactNode;
}

type LoadedLevel = Awaited<ReturnType<typeof import('./blenderLevelAssets').loadBlenderLevel>>;

function useBlenderLevel({ glbUrl, lightMapUrl, ktx2TranscoderPath }: BlenderLevelOptions) {
  const renderer = useThree((state) => state.gl);
  const [asset, setAsset] = useState<LoadedLevel>();
  useEffect(() => {
    let active = true;
    let allocated: LoadedLevel | undefined;
    void import('./blenderLevelAssets')
      .then(({ loadBlenderLevel }) => active ? loadBlenderLevel({ glbUrl, lightMapUrl, ktx2TranscoderPath }, renderer) : undefined)
      .then((loaded) => {
        if (!loaded) return;
        if (!active) loaded.dispose();
        else {
          allocated = loaded;
          setAsset(loaded);
        }
      })
      .catch((error: unknown) => {
        if (active) console.warn('冷库 GLB 加载失败，已使用程序化冷库', error);
      });
    return () => {
      active = false;
      allocated?.dispose();
    };
  }, [glbUrl, lightMapUrl, ktx2TranscoderPath, renderer]);
  return asset;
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
  const asset = useBlenderLevel(options);
  return (
    <>
      <LevelWithInteractions anchors={asset?.parsed.doors}>
        {asset && <ImportedLevel asset={asset} />}
      </LevelWithInteractions>
      {children?.(asset?.parsed)}
    </>
  );
}

export function LevelLoader({
  glbUrl = ASSET_URLS.level, lightMapUrl = ASSET_URLS.lightMap, ktx2TranscoderPath = ASSET_URLS.ktx2, children,
}: LevelLoaderProps) {
  if (!glbUrl) return <><LevelWithInteractions />{children?.()}</>;
  return (
    <BlenderLevel key={JSON.stringify([glbUrl, lightMapUrl, ktx2TranscoderPath])}
      glbUrl={glbUrl} lightMapUrl={lightMapUrl} ktx2TranscoderPath={ktx2TranscoderPath}>
      {children}
    </BlenderLevel>
  );
}
