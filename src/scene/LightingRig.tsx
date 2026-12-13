import { Environment } from '@react-three/drei/core/Environment.js';
import { Lightformer } from '@react-three/drei/core/Lightformer.js';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { AdditiveBlending, MathUtils, Object3D, Vector3 } from 'three';
import type { Mesh, SpotLight, Texture } from 'three';
import { EMERGENCY_LIGHTS } from '../config/level';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { getQualitySettings, useGraphicsStore } from '../store/useGraphicsStore';
import { useLoadingStore } from '../store/useLoadingStore';
import { devTuning } from './devTuning';
import { createFlashlightCookieTexture } from './proceduralMaterials';

const BEAM_LENGTH = 5;
const INITIAL_SHADOW_MAP_SIZE: [number, number] = [1024, 1024];

function Flashlight({ shadowMapSize }: { shadowMapSize: number }) {
  const light = useRef<SpotLight>(null);
  const beam = useRef<Mesh>(null);
  const [cookie, setCookie] = useState<Texture>();
  useEffect(() => {
    const texture = createFlashlightCookieTexture();
    setCookie(texture);
    return () => texture.dispose();
  }, []);
  useEffect(() => {
    const spot = light.current;
    if (!spot) return;
    if (spot.shadow.mapSize.x === shadowMapSize && spot.shadow.mapSize.y === shadowMapSize) return;
    spot.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    spot.shadow.map?.dispose();
    spot.shadow.map = null;
    spot.shadow.needsUpdate = true;
  }, [shadowMapSize]);
  const [vectors] = useState(() => ({
    target: new Object3D(), nose: new Vector3(), direction: new Vector3(), up: new Vector3(0, 1, 0),
  }));

  useFrame((_, delta) => {
    const spot = light.current;
    const cone = beam.current;
    if (!spot || !cone) return;
    const { playerPosition: { x, y, z }, yaw, pitch, flashlightOn } = runtimeState;
    const { direction, target, nose, up } = vectors;
    const { breathPhase, headBob } = runtimeState;
    const beamYaw = yaw - headBob.flashlightBobX + 0.002 * Math.sin(breathPhase);
    const beamPitch = pitch + headBob.flashlightBobY + 0.004 * Math.cos(breathPhase);
    direction.set(-Math.sin(beamYaw) * Math.cos(beamPitch), Math.sin(beamPitch), -Math.cos(beamYaw) * Math.cos(beamPitch));
    nose.set(x + Math.cos(yaw) * 0.31, y + 0.4, z - Math.sin(yaw) * 0.31).addScaledVector(direction, 0.25);
    const blend = 1 - Math.exp(-19 * delta);
    spot.position.lerp(nose, blend);
    target.position.lerp(nose.addScaledVector(direction, 9), blend);
    target.updateMatrixWorld();
    direction.subVectors(target.position, spot.position).normalize();

    spot.angle = devTuning.flashlightAngle;
    spot.intensity = MathUtils.damp(spot.intensity, flashlightOn ? 65 : 0, 18, delta);
    cone.visible = spot.intensity > 0.1;
    cone.position.copy(spot.position).addScaledVector(direction, BEAM_LENGTH / 2);
    cone.quaternion.setFromUnitVectors(up, direction.negate());
    const coneRadius = Math.tan(spot.angle) * BEAM_LENGTH;
    cone.scale.set(coneRadius, 1, coneRadius);
  });

  return (
    <>
      <primitive object={vectors.target} />
      <spotLight ref={light} castShadow={true} map={cookie} target={vectors.target} intensity={0} angle={0.45} penumbra={0.65}
        decay={2} distance={17} shadow-mapSize={INITIAL_SHADOW_MAP_SIZE} shadow-bias={-0.00015} shadow-normalBias={0.025} />
      <mesh ref={beam} visible={false} renderOrder={1}>
        <coneGeometry args={[1, BEAM_LENGTH, 32, 1, true]} />
        <meshBasicMaterial color="#a7c7d6" transparent opacity={0.022} depthWrite={false}
          blending={AdditiveBlending} toneMapped={false} />
      </mesh>
    </>
  );
}

function EmergencyLights() {
  const powered = useGameStore((state) => state.flags.powerRestored);
  return EMERGENCY_LIGHTS.map((lamp) => (
    <group key={lamp.room} name={`LIGHT_${lamp.room}`} position={lamp.position}>
      <pointLight castShadow={false} color={lamp.color} intensity={powered ? lamp.after : lamp.before} decay={2} distance={8} />
      <mesh position={[0, 0.2, 0]}>
        <boxGeometry args={[1.15, 0.07, 0.15]} />
        <meshStandardMaterial color="#424d51" emissive={lamp.color}
          emissiveIntensity={powered ? lamp.emissiveAfter : lamp.emissiveBefore} />
      </mesh>
    </group>
  ));
}

function ColdStorageEnvironment({ intensity }: { intensity: number }) {
  return (
    <Environment resolution={64} frames={1} environmentIntensity={intensity}>
      <Lightformer form="rect" color="#c3e3fa" intensity={1.25} position={[0, 4, 0]}
        rotation={[Math.PI / 2, 0, 0]} scale={[7, 0.65, 1]} />
      <Lightformer form="rect" color="#527992" intensity={0.48} position={[-4, 1, -2]}
        target={[0, 0, 0]} scale={[2.2, 2.8, 1]} />
      <Lightformer form="rect" color="#678691" intensity={0.35} position={[4, 1, 2]}
        target={[0, 0, 0]} scale={[3.8, 1.7, 1]} />
      <Lightformer form="rect" color="#ad6261" intensity={0.42} position={[-2, 1, 4]}
        target={[0, 0, 0]} scale={[1.8, 1.1, 1]} />
    </Environment>
  );
}

export function LightingRig() {
  const { gl, scene, camera } = useThree();
  const qualityPreset = useGraphicsStore((state) => state.qualityPreset);
  const quality = getQualitySettings(qualityPreset);
  const compiled = useRef(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (compiled.current) return;
      gl.compile(scene, camera);
      compiled.current = true;
      useLoadingStore.getState().markShadersCompiled();
    });
    return () => cancelAnimationFrame(frame);
  }, [gl, scene, camera]);

  return (
    <>
      <color attach="background" args={['#080d13']} />
      <fogExp2 attach="fog" args={['#0e1720', 0.062]} />
      <ambientLight castShadow={false} color="#a1bdd0" intensity={0.13} />
      <ColdStorageEnvironment intensity={quality.environmentIntensity} />
      <EmergencyLights />
      <Flashlight shadowMapSize={quality.shadowMapSize} />
    </>
  );
}
