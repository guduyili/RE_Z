import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { button, Leva, useControls } from 'leva';
import { Suspense } from 'react';
import { useGameStore } from '../store/useGameStore';
import { devTuning, togglePowerPreview } from './devTuning';
import { LightingRig } from './LightingRig';
import { PlayerController } from './PlayerController';
import { requestGamePointerLock, usePointerLockLifecycle } from './pointerLock';
import { WhiteboxLevel } from './WhiteboxLevel';
import { ZombieSystem } from './ZombieSystem';

function DeveloperControls() {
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
  });
  return <div className="game-dev"><Leva collapsed titleBar={{ title: '白盒调试' }} /></div>;
}

function GameWorld() {
  const isPlaying = useGameStore((state) => state.mode === 'PLAYING');
  return (
    <Physics paused={!isPlaying} colliders={false} timeStep={1 / 60}>
      <PlayerController />
      <WhiteboxLevel />
      <ZombieSystem />
      <LightingRig />
    </Physics>
  );
}

export function SceneRoot() {
  usePointerLockLifecycle();
  return (
    <>
      <div id="game-viewport" className="game-viewport" onClick={() => { void requestGamePointerLock(); }}>
        <Canvas shadows dpr={[1, 1.5]} gl={{ antialias: true, powerPreference: 'high-performance' }}
          camera={{ fov: 61, near: 0.055, far: 55 }}>
          <Suspense fallback={null}><GameWorld /></Suspense>
        </Canvas>
      </div>
      {import.meta.env.DEV && <DeveloperControls />}
    </>
  );
}
