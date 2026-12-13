import type { RootState } from '@react-three/fiber';
import type { RapierRigidBody } from '@react-three/rapier';
import { ACESFilmicToneMapping, Light, Mesh, NoToneMapping, PointLight, SkinnedMesh, SpotLight, Vector3 } from 'three';
import type { HitZone } from '../config/combat';
import type { DoorId } from '../config/level';
import { findRoomAt, PLAYER_SPAWN } from '../config/level';
import { mapZombies } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { triggerGrapple } from '../engine/immersion';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { getWhiteboxInteraction, isDoorOpen } from './whiteboxInteractions';
import { getRemainingThreat } from './whiteboxLoot';
import { createShotRay, fireWhiteboxShot, shotHitZone } from './whiteboxShooting';
import type { ShotScene } from './whiteboxShooting';
import { ZOMBIE_SHOT_SURFACES } from './zombieRig';

function getSnapshot() {
  const { mode, flags, stats, currentRoom, hp, activeDocumentId, toastMessage } = useGameStore.getState();
  const { items, storageItems, pendingPickup } = useInventoryStore.getState();
  return structuredClone({
    game: { mode, flags, stats, currentRoom, hp, activeDocumentId, toastMessage, remainingThreat: getRemainingThreat() },
    inventory: { items, storageItems, pendingPickup },
    runtime: {
      playerPosition: runtimeState.playerPosition, currentRoom: runtimeState.currentRoomId, yaw: runtimeState.yaw,
    },
  });
}

function getDoors() {
  const { mode, flags } = useGameStore.getState();
  const door = (id: DoorId) => ({
    isOpen: isDoorOpen(id, flags, mode === 'CLEAR'), progress: runtimeState.doorProgress[id],
  });
  return {
    DOOR_EXIT_R01: door('DOOR_EXIT_R01'), DOOR_LATCH_R02: door('DOOR_LATCH_R02'),
    DOOR_POWER_R06: door('DOOR_POWER_R06'), DOOR_SHORTCUT_R06: door('DOOR_SHORTCUT_R06'),
  } satisfies Record<DoorId, ReturnType<typeof door>>;
}

function getCombatFx() {
  const { bulletDecals, impactParticles, playerHurtFlash, recoilPitch, muzzlePosition } = runtimeState;
  const particles = impactParticles.entries.filter(({ active }) => active);
  return {
    activeDecals: bulletDecals.entries.filter(({ active }) => active).length,
    activeParticles: particles.length,
    activeBloodParticles: particles.filter(({ kind }) => kind === 'blood').length,
    playerHurtFlash, recoilPitch, muzzlePosition: { ...muzzlePosition },
    equippedWeapon: useGameStore.getState().equippedWeapon,
  };
}

function getImmersionState() {
  const { grapple, headBob, shellCasings } = runtimeState;
  const pulse = document.querySelector<HTMLElement>('[data-testid="hud-danger-pulse"]');
  return {
    grappleActive: grapple.active, headBobPhase: headBob.phase,
    activeShellCasings: shellCasings.entries.filter(({ active }) => active).length,
    dangerPulseVisible: !!pulse && !pulse.hidden && Number(pulse.style.opacity) > 0,
  };
}

function getZombies() {
  return mapZombies((id) => {
    const { hp, spawned, awake, position, state, blockingRadius } = runtimeState.zombies[id];
    return { hp, spawned, awake, position: { ...position }, state, blockingRadius, room: findRoomAt(position.x, position.z) };
  });
}

type RenderScene = ShotScene & Pick<RootState, 'gl'>;

function inspectLighting({ scene, gl }: RenderScene) {
  let pointLights = 0;
  let shadowLights = 0;
  let flashlightCookie = false;
  let r05: PointLight | undefined;
  let r02: PointLight | undefined;
  scene.traverse((object) => {
    if (object instanceof PointLight && object.visible) {
      pointLights++;
      if (object.parent?.name === 'LIGHT_R05') r05 = object;
      if (object.parent?.name === 'LIGHT_R02') r02 = object;
    }
    if (object instanceof Light && object.castShadow) shadowLights++;
    if (object instanceof SpotLight && object.castShadow) flashlightCookie = object.map !== null && object.map !== undefined;
  });
  return {
    nativeToneMapping: gl.toneMapping === NoToneMapping ? 'disabled' : gl.toneMapping === ACESFilmicToneMapping ? 'aces' : 'other',
    pointLights, shadowLights, flashlightCookie, hasEnvironment: scene.environment !== null,
    hasBlenderLevel: !!scene.getObjectByName('NAV_WALKABLE'),
    r05Intensity: r05?.intensity, r02Intensity: r02?.intensity,
  };
}

function inspectCharacters({ scene }: RenderScene) {
  let skinnedMeshes = 0;
  let frustumCulledCount = 0;
  scene.traverse((object) => {
    if (object instanceof SkinnedMesh) {
      skinnedMeshes++;
      if (object.frustumCulled) frustumCulledCount++;
    }
  });
  return { skinnedMeshes, frustumCulledCount };
}

interface E2EBridge {
  teleport(x: number, z: number, yaw?: number): void;
  interact(): void;
  getSnapshot: typeof getSnapshot;
  getZombies: typeof getZombies;
  getCombatFx: typeof getCombatFx;
  getImmersionState: typeof getImmersionState;
  triggerTestGrapple(id: ZombieId): void;
  getDoors: typeof getDoors;
  getPerfStats(): typeof runtimeState.perfStats;
  triggerTestDamage(amount: number): void;
  getLighting(): ReturnType<typeof inspectLighting>;
  getCharacterStats(): ReturnType<typeof inspectCharacters>;
  aimAndShootZombie(id: ZombieId, hitZone: HitZone, focused?: boolean): void;
  shove(): ZombieId[];
}

declare global {
  interface Window {
    __RE_Z_E2E__?: E2EBridge;
  }
}

function centerOnHitZone({ scene, camera }: ShotScene, id: ZombieId, hitZone: HitZone): boolean {
  const root = scene.getObjectByName(ZOMBIE_SHOT_SURFACES)?.getObjectByName(id);
  if (!root) return false;
  root.updateMatrixWorld(true);
  const centers: Vector3[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh && shotHitZone(object) === hitZone) centers.push(object.getWorldPosition(new Vector3()));
  });
  const center = centers[0];
  if (!center) return false;
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  return true;
}

export function mountE2EBridge(
  body: RapierRigidBody,
  getShotScene: (updateCamera?: boolean) => RenderScene,
  shove: E2EBridge['shove'],
): (() => void) | undefined {
  if (!import.meta.env.DEV) return;
  const shotRay = createShotRay();
  const bridge: E2EBridge = {
    teleport(x, z, yaw) {
      const room = findRoomAt(x, z);
      if (!room) throw new RangeError(`Rule[TELEPORT_ROOM] 实际坐标 (${x}, ${z})，请选择 R01–R06 内的坐标`);
      const position = { x, y: PLAYER_SPAWN.position[1], z };
      body.setTranslation(position, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      Object.assign(runtimeState.playerPosition, position);
      if (yaw !== undefined) runtimeState.yaw = yaw;
      runtimeState.horizontalSpeed = 0;
      runtimeState.currentRoomId = room;
      useGameStore.getState().setCurrentRoom(room);
    },
    interact() { getWhiteboxInteraction()?.perform?.(); },
    getSnapshot,
    getZombies,
    getCombatFx,
    getImmersionState,
    triggerTestGrapple(id) {
      if (useGameStore.getState().mode === 'PLAYING') triggerGrapple(runtimeState.grapple, id);
    },
    getDoors,
    getPerfStats: () => ({ ...runtimeState.perfStats }),
    triggerTestDamage: (amount) => useGameStore.getState().applyDamage(amount),
    getLighting: () => inspectLighting(getShotScene(false)),
    getCharacterStats: () => inspectCharacters(getShotScene(false)),
    aimAndShootZombie(id, hitZone, focused = false) {
      const { spawned, hp } = runtimeState.zombies[id];
      if (!spawned || hp <= 0 || useGameStore.getState().mode !== 'PLAYING') return;
      if (runtimeState.fireCooldownRemaining > 0 || runtimeState.reloadCooldownRemaining > 0) return;
      const state = getShotScene();
      if (centerOnHitZone(state, id, hitZone)) fireWhiteboxShot(shotRay, state, { focused, spread: 0 });
    },
    shove,
  };
  window.__RE_Z_E2E__ = bridge;
  return () => {
    if (window.__RE_Z_E2E__ === bridge) delete window.__RE_Z_E2E__;
  };
}
