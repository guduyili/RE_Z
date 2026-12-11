import { useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { SHOT_SURFACES_NAME } from '../config/level';
import type { BlenderLevelOptions } from './blenderLevelAssets';
import type { ParsedBlenderLevel } from './levelParser';
import { LevelDoors, WhiteboxLevel } from './WhiteboxLevel';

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
    <group name={SHOT_SURFACES_NAME}>
      <primitive object={asset.root} />
      <RigidBody type="fixed" colliders={false} name="Blender 关卡碰撞">
        {asset.parsed.colliders.map(({ name, center, size: [x, y, z] }, index) => (
          <CuboidCollider key={`${name}-${index}`} position={center} args={[x / 2, y / 2, z / 2]} />
        ))}
      </RigidBody>
      <LevelDoors anchors={asset.parsed.doors} />
    </group>
  );
}

function BlenderLevel({ children, ...options }: BlenderLevelOptions & Pick<LevelLoaderProps, 'children'>) {
  const asset = useBlenderLevel(options);
  return (
    <>
      {asset ? <ImportedLevel asset={asset} /> : <WhiteboxLevel />}
      {children?.(asset?.parsed)}
    </>
  );
}

export function LevelLoader({ glbUrl, lightMapUrl, ktx2TranscoderPath, children }: LevelLoaderProps) {
  if (!glbUrl) return <><WhiteboxLevel />{children?.()}</>;
  return (
    <BlenderLevel key={JSON.stringify([glbUrl, lightMapUrl, ktx2TranscoderPath])}
      glbUrl={glbUrl} lightMapUrl={lightMapUrl} ktx2TranscoderPath={ktx2TranscoderPath}>
      {children}
    </BlenderLevel>
  );
}
