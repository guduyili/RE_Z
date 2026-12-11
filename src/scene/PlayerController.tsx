import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { MathUtils } from 'three';
import type { Group } from 'three';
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
import { beginReload } from './playerActions';
import { applyFrameLook, canControl, isAimActive, isSprintHeld, usePlayerInput } from './usePlayerInput';
import { WeaponRig } from './WeaponRig';
import type { WeaponRigHandle } from './WeaponRig';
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

function PlayerSilhouette({ weapon }: { weapon: RefObject<WeaponRigHandle | null> }) {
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
      <WeaponRig ref={weapon} />
    </>
  );
}

function useCharacterMovement(
  player: RefObject<RapierRigidBody | null>, input: ReturnType<typeof usePlayerInput>,
): void {
  useBeforePhysicsStep(() => {
    const body = player.current;
    if (!body) return;
    const { healthStatus } = useGameStore.getState();
    const virtual = runtimeState.virtualInput;
    const active = canControl();
    const held = (code: string) => Number(input.keys.has(code));
    const right = active ? MathUtils.clamp(held('KeyD') - held('KeyA') + virtual.moveX, -1, 1) : 0;
    const forward = active ? MathUtils.clamp(held('KeyW') - held('KeyS') + virtual.moveY, -1, 1) : 0;
    const movement = getMovement(right, forward, active && (isSprintHeld(input) || virtual.sprint),
      active && isAimActive(input), healthStatus, runtimeState.yaw);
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

function useDevCombatBridge(
  player: RefObject<RapierRigidBody | null>, silhouette: RefObject<Group | null>,
  weapon: RefObject<WeaponRigHandle | null>, rig: ReturnType<typeof createCameraRig>, physics: ReturnType<typeof useRapier>,
): void {
  const getScene = useThree(({ get }) => get);
  useEffect(() => {
    const body = player.current;
    if (!import.meta.env.DEV || !body) return;
    return mountE2EBridge(body, (updateCamera = true) => {
      const state = getScene();
      if (updateCamera) {
        updateShoulderCamera(rig, state.camera, body, physics, 0.1);
        if (silhouette.current) silhouette.current.rotation.y = runtimeState.yaw;
        weapon.current?.update(0);
      }
      return state;
    }, () => performEmergencyShove(physics));
  }, [getScene, physics, player, rig, silhouette, weapon]);
}

type PlayerInput = ReturnType<typeof usePlayerInput>;

function updateCombatInput(input: PlayerInput, active: boolean, playing: boolean, step: number, delta: number): void {
  runtimeState.isAiming = active && isAimActive(input);
  if (active) {
    applyFrameLook(input, step);
    updateFocus(step, input.lookTravel / Math.max(delta, 0.001));
  }
  if (playing) updateCooldowns(step);
  if (active && runtimeState.virtualInput.reloadQueued) beginReload();
}

function shouldFireShot(input: PlayerInput): boolean {
  return (input.shotQueued || runtimeState.virtualInput.shotQueued) && (runtimeState.isAiming || ALLOW_HIP_FIRE);
}

function clearFrameInput(input: PlayerInput): void {
  input.shotQueued = false;
  input.shoveQueued = false;
  input.lookTravel = 0;
  const virtual = runtimeState.virtualInput;
  virtual.lookYawDelta = 0;
  virtual.lookPitchDelta = 0;
  virtual.shotQueued = false;
  virtual.shoveQueued = false;
  virtual.reloadQueued = false;
}

function usePlayerFrame(
  player: RefObject<RapierRigidBody | null>, silhouette: RefObject<Group | null>,
  weapon: RefObject<WeaponRigHandle | null>, rig: ReturnType<typeof createCameraRig>,
  physics: ReturnType<typeof useRapier>, input: PlayerInput,
): void {
  const [shotRay] = useState(createShotRay);
  const resetSeen = useRef(runtimeState.resetCount);
  const hasCameraPose = useRef(false);

  useFrame((state, delta) => {
    const body = player.current;
    if (!body) return;
    const { mode } = useGameStore.getState();
    const playing = mode === 'PLAYING';
    const active = canControl();
    if (resetSeen.current !== runtimeState.resetCount) {
      resetSeen.current = runtimeState.resetCount;
      resetPlayer(body, rig);
      hasCameraPose.current = false;
    }

    if (playing || mode === 'TITLE' || !hasCameraPose.current) {
      const step = Math.min(delta, 0.1);
      updatePlayerPose(body, playing);
      if (playing) updateSpatialAudio();
      updateCombatInput(input, active, playing, step, delta);
      const drift = mode === 'TITLE' ? Math.sin(state.clock.elapsedTime * 0.24) * 0.11 : 0;
      const cameraDistance = updateShoulderCamera(rig, state.camera, body, physics, step, drift);
      hasCameraPose.current = true;
      if (silhouette.current) {
        silhouette.current.visible = cameraDistance > 0.52;
        silhouette.current.rotation.y = runtimeState.yaw;
      }
      if (active && (input.shoveQueued || runtimeState.virtualInput.shoveQueued)) performEmergencyShove(physics);
      // Sample the muzzle after the body pose, before the shot takes its visual start point.
      weapon.current?.update(step);
      if (active && shouldFireShot(input)) fireWhiteboxShot(shotRay, state);
    }
    clearFrameInput(input);
  });
}

export function PlayerController() {
  const physics = useRapier();
  const player = useRef<RapierRigidBody>(null);
  const silhouette = useRef<Group>(null);
  const weapon = useRef<WeaponRigHandle>(null);
  const canvas = useThree(({ gl }) => gl.domElement);
  const input = usePlayerInput(canvas);
  const [rig] = useState(createCameraRig);
  const [spawn] = useState(() => ROOMS[useGameStore.getState().currentRoom].entry);

  useCharacterMovement(player, input);
  useDevCombatBridge(player, silhouette, weapon, rig, physics);

  usePlayerFrame(player, silhouette, weapon, rig, physics, input);

  return (
    <RigidBody ref={player} name="陈屿" colliders={false} position={spawn} enabledRotations={[false, false, false]}
      friction={0} ccd>
      <CapsuleCollider args={[COLLISION.playerCapsuleHalfHeight, COLLISION.playerRadius]}
        friction={0} frictionCombineRule={physics.rapier.CoefficientCombineRule.Min} />
      <group ref={silhouette}><PlayerSilhouette weapon={weapon} /></group>
    </RigidBody>
  );
}
