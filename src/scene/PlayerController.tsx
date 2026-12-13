import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import { useEffect, useRef, useState } from 'react';
import type { RootState } from '@react-three/fiber';
import type { RefObject } from 'react';
import { MathUtils } from 'three';
import type { Group } from 'three';
import { audioManager } from '../audio/AudioManager';
import { ASSET_URLS } from '../config/assetUrls';
import { ALLOW_HIP_FIRE, COLLISION } from '../config/combat';
import { findRoomAt, PLAYER_SPAWN, ROOMS, WALKIE_R02 } from '../config/level';
import { stepHeadBob } from '../engine/immersion';
import { getMovement, updateFocus } from '../engine/playerMotion';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { createPlayerModelInstance } from './characterAssetLoader';
import type { PlayerState } from './characterAssetLoader';
import { createPlayerWorkwear } from './playerWorkwear';
import { useOptionalGlb } from './useOptionalGlb';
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

function updateStride(delta: number): void {
  const { horizontalSpeed, isSprinting, isAiming, currentRoomId, headBob } = runtimeState;
  const { healthStatus } = useGameStore.getState();
  stepHeadBob(headBob, { horizontalSpeed, isSprinting, isAiming, healthStatus, delta });
  runtimeState.breathPhase = (runtimeState.breathPhase + delta * 1.55) % (Math.PI * 2);
  if (headBob.stepTriggered) audioManager.playSfx(currentRoomId === 'R04' ? 'footstepWood' : 'footstepConcrete');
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

type PlayerModel = ReturnType<typeof createPlayerModelInstance>;

function currentPlayerState(): PlayerState {
  const { playerHurtFlash, shoveAnimRemaining, isAiming, horizontalSpeed, isSprinting } = runtimeState;
  if (shoveAnimRemaining > 0) return 'SHOVE';
  if (playerHurtFlash > 0.06) return 'HURT';
  const moving = horizontalSpeed > 0.15;
  if (isAiming) return moving ? 'AIM_WALK' : 'AIM_IDLE';
  if (isSprinting) return 'SPRINT';
  return moving ? 'WALK' : 'IDLE';
}

function Workwear() {
  const [geometry] = useState(createPlayerWorkwear);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.87} />
    </mesh>
  );
}

function PlayerSilhouette({ model, weapon }: { model?: PlayerModel; weapon: RefObject<WeaponRigHandle | null> }) {
  const feet = -COLLISION.playerCapsuleHalfHeight - COLLISION.playerRadius;
  return (
    <>
      {model ? <group position={[0, feet, 0]}><primitive object={model.root} /></group> : <Workwear />}
      <WeaponRig ref={weapon} handAnchor={model?.handAnchor} externalPlayer={Boolean(model)} />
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
    const speed = devTuning.moveMultiplier * (runtimeState.grapple.active ? 0.35 : 1);
    body.setLinvel({
      x: movement.x * speed, y: body.linvel().y, z: movement.z * speed,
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
  if (playing) {
    updateCooldowns(step);
    updateStride(step);
  }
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
  physics: ReturnType<typeof useRapier>, input: PlayerInput, model?: PlayerModel,
): void {
  const [shotRay] = useState(createShotRay);
  const resetSeen = useRef(runtimeState.resetCount);
  const hasCameraPose = useRef(false);

  // Resolve input received inside the window before the AI ticks down its last frame.
  useFrame(() => {
    if (!runtimeState.grapple.active || !canControl()) return;
    if (!input.shoveQueued && !runtimeState.virtualInput.shoveQueued) return;
    performEmergencyShove(physics);
    input.shoveQueued = runtimeState.virtualInput.shoveQueued = false;
  }, -3);

  function syncVisualsAndFire(state: RootState, cameraDistance: number, active: boolean, step: number): void {
    if (silhouette.current) {
      silhouette.current.visible = cameraDistance > 0.52;
      silhouette.current.rotation.y = runtimeState.yaw;
    }
    if (active && (input.shoveQueued || runtimeState.virtualInput.shoveQueued)) performEmergencyShove(physics);
    model?.syncState(currentPlayerState(), step);
    // Sample the muzzle after the body pose, before the shot takes its visual start point.
    weapon.current?.update(step);
    if (active && shouldFireShot(input)) fireWhiteboxShot(shotRay, state);
  }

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
      syncVisualsAndFire(state, cameraDistance, active, step);
    }
    clearFrameInput(input);
  });
}

export function PlayerController() {
  const physics = useRapier();
  const model = useOptionalGlb(ASSET_URLS.player, createPlayerModelInstance);
  const player = useRef<RapierRigidBody>(null);
  const silhouette = useRef<Group>(null);
  const weapon = useRef<WeaponRigHandle>(null);
  const canvas = useThree(({ gl }) => gl.domElement);
  const input = usePlayerInput(canvas);
  const [rig] = useState(createCameraRig);
  const [spawn] = useState(() => ROOMS[useGameStore.getState().currentRoom].entry);

  useCharacterMovement(player, input);
  useDevCombatBridge(player, silhouette, weapon, rig, physics);

  usePlayerFrame(player, silhouette, weapon, rig, physics, input, model);

  return (
    <RigidBody ref={player} name="陈屿" colliders={false} position={spawn} enabledRotations={[false, false, false]}
      friction={0} ccd>
      <CapsuleCollider args={[COLLISION.playerCapsuleHalfHeight, COLLISION.playerRadius]}
        friction={0} frictionCombineRule={physics.rapier.CoefficientCombineRule.Min} />
      <group ref={silhouette}><PlayerSilhouette model={model} weapon={weapon} /></group>
    </RigidBody>
  );
}
