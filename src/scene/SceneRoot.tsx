import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { button, Leva, useControls } from 'leva';
import { Suspense, useLayoutEffect, useRef } from 'react';
import { ACESFilmicToneMapping } from 'three';
import { runtimeState } from '../engine/runtimeState';
import { ASSET_URLS } from '../config/assetUrls';
import { useGameStore } from '../store/useGameStore';
import { getQualitySettings, useGraphicsStore } from '../store/useGraphicsStore';
import { CombatEffects } from './CombatEffects';
import { devTuning, togglePowerPreview } from './devTuning';
import { LevelLoader } from './LevelLoader';
import type { LevelLoaderProps } from './LevelLoader';
import { LightingRig } from './LightingRig';
import { PlayerController } from './PlayerController';
import { requestGamePointerLock, usePointerLockLifecycle, usesGamePointerLock } from './pointerLock';
import { PostFX } from './PostFX';
import { ZombieSystem } from './ZombieSystem';

function DeveloperControls() {
  const postFxEnabled = useGraphicsStore((state) => state.postFxEnabled);
  const togglePostFx = useGraphicsStore((state) => state.togglePostFx);
  useControls('白盒调试', {
    '移速倍率': {
      value: 1, min: 0.5, max: 2, step: 0.05,
      onChange: (value: number) => { devTuning.moveMultiplier = value; },
    },
    '手电角度': {
      value: 0.45, min: 0.2, max: 0.75, step: 0.01,
      onChange: (value: number) => { devTuning.flashlightAngle = value; },
    },
    '切换供电': button(togglePowerPreview),
    [`画面后处理：${postFxEnabled ? '开启' : '关闭'}`]: button(togglePostFx),
  }, [postFxEnabled, togglePostFx]);
  return <div className="game-dev"><Leva collapsed titleBar={{ title: '白盒调试' }} /></div>;
}

type SceneLevelOptions = Omit<LevelLoaderProps, 'children'>;
const rendererOptions = { antialias: true, powerPreference: 'high-performance', toneMapping: ACESFilmicToneMapping } as const;

function PerfSampler() {
  const info = useThree(({ gl }) => gl.info);
  const sample = useRef({ seconds: 0, frames: 0, stats: runtimeState.perfStats, started: false });
  useLayoutEffect(() => {
    const previous = info.autoReset;
    info.autoReset = false;
    return () => { info.autoReset = previous; };
  }, [info]);

  // Read the previous complete frame before the composer starts its next set of passes.
  useFrame((_, delta) => {
    const interval = sample.current;
    if (!interval.started || interval.stats !== runtimeState.perfStats) {
      interval.started = true;
      interval.stats = runtimeState.perfStats;
      interval.seconds = interval.frames = 0;
      info.reset();
      return;
    }
    interval.seconds += delta;
    interval.frames++;
    if (interval.seconds >= 0.25) {
      const { render, memory } = info;
      Object.assign(interval.stats, {
        fps: Math.round(interval.frames / interval.seconds),
        drawCalls: render.calls, triangles: render.triangles,
        geometries: memory.geometries, textures: memory.textures,
      });
      interval.seconds = interval.frames = 0;
    }
    info.reset();
  }, -2);
  return null;
}

function GameWorld(levelOptions: SceneLevelOptions) {
  const isPlaying = useGameStore((state) => state.mode === 'PLAYING');
  return (
    <Physics paused={!isPlaying} colliders={false} timeStep={1 / 60}>
      <PlayerController />
      <LevelLoader {...levelOptions}>{(level, navReady) => <ZombieSystem level={level} navReady={navReady} />}</LevelLoader>
      <LightingRig />
      <CombatEffects />
    </Physics>
  );
}

export function SceneRoot({
  glbUrl = ASSET_URLS.level,
  lightMapUrl = ASSET_URLS.lightMap,
  ktx2TranscoderPath = ASSET_URLS.ktx2,
}: SceneLevelOptions) {
  usePointerLockLifecycle();
  const qualityPreset = useGraphicsStore((state) => state.qualityPreset);
  const { dpr } = getQualitySettings(qualityPreset);
  return (
    <>
      <div id="game-viewport" className="game-viewport" onClick={() => { if (usesGamePointerLock()) void requestGamePointerLock(); }}>
        <Canvas shadows dpr={dpr} gl={rendererOptions}
          camera={{ fov: 61, near: 0.055, far: 55 }}>
          <Suspense fallback={null}>
            <PerfSampler />
            <GameWorld glbUrl={glbUrl} lightMapUrl={lightMapUrl} ktx2TranscoderPath={ktx2TranscoderPath} />
            <PostFX />
          </Suspense>
        </Canvas>
      </div>
      {import.meta.env.DEV && <DeveloperControls />}
    </>
  );
}
