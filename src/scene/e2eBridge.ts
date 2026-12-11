import type { RapierRigidBody } from '@react-three/rapier';
import { Mesh, Vector3 } from 'three';
import type { HitZone } from '../config/combat';
import { findRoomAt, PLAYER_SPAWN } from '../config/level';
import { mapZombies } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { getWhiteboxInteraction } from './whiteboxInteractions';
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
    runtime: { playerPosition: runtimeState.playerPosition, currentRoom: runtimeState.currentRoomId },
  });
}

function getZombies() {
  return mapZombies((id) => {
    const { hp, spawned, awake, position, state, blockingRadius } = runtimeState.zombies[id];
    return { hp, spawned, awake, position: { ...position }, state, blockingRadius, room: findRoomAt(position.x, position.z) };
  });
}

interface E2EBridge {
  teleport(x: number, z: number, yaw?: number): void;
  interact(): void;
  getSnapshot: typeof getSnapshot;
  getZombies: typeof getZombies;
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
  getShotScene: () => ShotScene,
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
