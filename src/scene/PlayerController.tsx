import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Group, Mesh } from 'three';
import { audioManager } from '../audio/AudioManager';
import { ALLOW_HIP_FIRE, COLLISION } from '../config/combat';
import { findRoomAt, PLAYER_SPAWN, ROOMS, WALKIE_R02 } from '../config/level';
import { getMovement, updateFocus } from '../engine/playerMotion';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { devTuning } from './devTuning';
import { mountE2EBridge } from './e2eBridge';
import { createCameraRig, updateShoulderCamera } from './playerCamera';
import { usePlayerInput } from './usePlayerInput';
import { createShotRay, fireWhiteboxShot } from './whiteboxShooting';
import { performEmergencyShove } from './zombieActions';

function updateCooldowns(delta: number): void {
  runtimeState.shoveCooldownRemaining = Math.max(0, runtimeState.shoveCooldownRemaining - delta);
  runtimeState.fireCooldownRemaining = Math.max(0, runtimeState.fireCooldownRemaining - delta);
  if (runtimeState.reloadCooldownRemaining > 0) {
    runtimeState.reloadCooldownRemaining = Math.max(0, runtimeState.reloadCooldownRemaining - delta);
    if (runtimeState.reloadCooldownRemaining === 0 && useInventoryStore.getState().reloadActiveWeapon()) {
      audioManager.playSfx('reloadClick');
    }
  }
}

function updatePlayerPose(player: RapierRigidBody, playing: boolean): void {
  const { x, y, z } = player.translation();
  Object.assign(runtimeState.playerPosition, { x, y, z });
  const velocity = player.linvel();
  runtimeState.horizontalSpeed = playing ? Math.hypot(velocity.x, velocity.z) : 0;
  if (!playing) return;
  const room = findRoomAt(x, z);
  if (!room || room === runtimeState.currentRoomId) return;
  runtimeState.currentRoomId = room;
  useGameStore.getState().setCurrentRoom(room);
}

function updateSpatialAudio(): void {
  const { playerPosition, yaw, currentRoomId } = runtimeState;
  if (currentRoomId === 'R02') {
    const game = useGameStore.getState();
    const [x, , z] = WALKIE_R02.position;
    if (!game.flags.r02WalkieTriggered && Math.hypot(x - playerPosition.x, z - playerPosition.z) <= 2.6) {
      game.markWalkieTriggered();
      audioManager.playWalkieStatic(WALKIE_R02.position);
      game.showToast('对讲机电流声：『……别去开电闸……』');
    }
  }
  audioManager.updateListener(playerPosition, yaw);
}

function updateImpact(marker: Mesh, cameraX: number, cameraY: number, cameraZ: number): void {
  const hit = runtimeState.lastHitMarker;
  const age = hit ? performance.now() - hit.atMs : Infinity;
  marker.visible = hit !== null && age < 210;
  if (!hit || !marker.visible) return;
  // Pull the visible flash just in front of the surface. The recorded hit stays on it.
  const dx = cameraX - hit.x;
  const dy = cameraY - hit.y;
  const dz = cameraZ - hit.z;
  const offset = 0.025 / (Math.hypot(dx, dy, dz) || 1);
  marker.position.set(hit.x + dx * offset, hit.y + dy * offset, hit.z + dz * offset);
  marker.scale.setScalar(1 - 0.7 * age / 210);
}

function PlayerSilhouette() {
  return (
    <>
      <mesh position={[0, 0.14, 0]} receiveShadow>
        <boxGeometry args={[0.48, 0.66, 0.34]} />
        <meshStandardMaterial color="#2a3d43" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.59, 0]} receiveShadow>
        <boxGeometry args={[0.29, 0.3, 0.3]} />
        <meshStandardMaterial color="#5e6b69" roughness={0.92} />
      </mesh>
      <mesh position={[0, 0.12, 0.207]} receiveShadow>
        <boxGeometry args={[0.38, 0.42, 0.16]} />
        <meshStandardMaterial color="#6a5944" roughness={0.94} />
      </mesh>
      {[-0.13, 0.13].map((x) => (
        <mesh key={x} position={[x, -0.49, 0]} receiveShadow>
          <boxGeometry args={[0.18, 0.72, 0.22]} />
          <meshStandardMaterial color="#283336" roughness={0.95} />
        </mesh>
      ))}
    </>
  );
}

function useCharacterMovement(
  player: RefObject<RapierRigidBody | null>, input: ReturnType<typeof usePlayerInput>,
): void {
  useBeforePhysicsStep(() => {
    const body = player.current;
    if (!body) return;
    const { mode, healthStatus } = useGameStore.getState();
    const controlsActive = mode === 'PLAYING' && runtimeState.isPointerLocked;
    const held = (code: string) => Number(controlsActive && input.keys.has(code));
    const movement = getMovement(
      held('KeyD') - held('KeyA'), held('KeyW') - held('KeyS'),
      Boolean(held('ShiftLeft') || held('ShiftRight')), input.aiming, healthStatus, runtimeState.yaw,
    );
    runtimeState.isSprinting = movement.sprinting;
    body.setLinvel({
      x: movement.x * devTuning.moveMultiplier, y: body.linvel().y, z: movement.z * devTuning.moveMultiplier,
    }, true);
  });
}

function resetPlayer(body: RapierRigidBody, rig: ReturnType<typeof createCameraRig>): void {
  const [x, y, z] = PLAYER_SPAWN.position;
  body.setTranslation({ x, y, z }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  rig.aimBlend = 0;
  rig.armLength = 0;
}

export function PlayerController() {
  const physics = useRapier();
  const player = useRef<RapierRigidBody>(null);
  const silhouette = useRef<Group>(null);
  const marker = useRef<Mesh>(null);
  const canvas = useThree(({ gl }) => gl.domElement);
  const getScene = useThree(({ get }) => get);
  const input = usePlayerInput(canvas);
  const [rig] = useState(createCameraRig);
  const [shotRay] = useState(createShotRay);
  const [spawn] = useState(() => ROOMS[useGameStore.getState().currentRoom].entry);
  const resetSeen = useRef(runtimeState.resetCount);
  const hasCameraPose = useRef(false);

  useCharacterMovement(player, input);
  useEffect(() => {
    const body = player.current;
    if (!import.meta.env.DEV || !body) return;
    return mountE2EBridge(body, (updateCamera = true) => {
      const state = getScene();
      if (updateCamera) updateShoulderCamera(rig, state.camera, body, physics, 0.1);
      return state;
    }, () => performEmergencyShove(physics));
  }, [getScene, physics, rig]);

  useFrame((state, delta) => {
    const body = player.current;
    if (!body) return;
    const { mode } = useGameStore.getState();
    const playing = mode === 'PLAYING';
    const active = playing && runtimeState.isPointerLocked;
    if (resetSeen.current !== runtimeState.resetCount) {
      resetSeen.current = runtimeState.resetCount;
      resetPlayer(body, rig);
      hasCameraPose.current = false;
    }

    if (playing || mode === 'TITLE' || !hasCameraPose.current) {
      const step = Math.min(delta, 0.1);
      updatePlayerPose(body, playing);
      if (playing) updateSpatialAudio();
      runtimeState.isAiming = active && input.aiming;
      if (active) updateFocus(step, input.lookTravel / Math.max(delta, 0.001));
      if (playing) updateCooldowns(step);
      const drift = mode === 'TITLE' ? Math.sin(state.clock.elapsedTime * 0.24) * 0.11 : 0;
      const cameraDistance = updateShoulderCamera(rig, state.camera, body, physics, step, drift);
      hasCameraPose.current = true;
      if (silhouette.current) {
        silhouette.current.visible = cameraDistance > 0.52;
        silhouette.current.rotation.y = runtimeState.yaw;
      }
      if (active && input.shoveQueued) performEmergencyShove(physics);
      if (active && input.shotQueued && (runtimeState.isAiming || ALLOW_HIP_FIRE)) fireWhiteboxShot(shotRay, state);
    }
    input.shotQueued = false;
    input.shoveQueued = false;
    input.lookTravel = 0;
    if (marker.current) updateImpact(marker.current, state.camera.position.x, state.camera.position.y, state.camera.position.z);
  });

  return (
    <>
      <RigidBody ref={player} name="陈屿" colliders={false} position={spawn} enabledRotations={[false, false, false]}
        friction={0} ccd>
        <CapsuleCollider args={[COLLISION.playerCapsuleHalfHeight, COLLISION.playerRadius]}
          friction={0} frictionCombineRule={physics.rapier.CoefficientCombineRule.Min} />
        <group ref={silhouette}><PlayerSilhouette /></group>
      </RigidBody>
      <mesh ref={marker} visible={false} renderOrder={2}>
        <sphereGeometry args={[0.068, 12, 8]} />
        <meshBasicMaterial color="#ffb65f" toneMapped={false} />
      </mesh>
    </>
  );
}
