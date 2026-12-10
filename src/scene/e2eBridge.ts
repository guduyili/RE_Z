import type { RapierRigidBody } from '@react-three/rapier';
import { findRoomAt, PLAYER_SPAWN } from '../config/level';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { getWhiteboxInteraction } from './whiteboxInteractions';

function getSnapshot() {
  const { mode, flags, stats, currentRoom, hp, activeDocumentId, toastMessage } = useGameStore.getState();
  const { items, storageItems, pendingPickup } = useInventoryStore.getState();
  return structuredClone({
    game: { mode, flags, stats, currentRoom, hp, activeDocumentId, toastMessage },
    inventory: { items, storageItems, pendingPickup },
    runtime: { playerPosition: runtimeState.playerPosition, currentRoom: runtimeState.currentRoomId },
  });
}

interface E2EBridge {
  teleport(x: number, z: number): void;
  interact(): void;
  getSnapshot: typeof getSnapshot;
}

declare global {
  interface Window {
    __RE_Z_E2E__?: E2EBridge;
  }
}

export function mountE2EBridge(body: RapierRigidBody): (() => void) | undefined {
  if (!import.meta.env.DEV) return;
  const bridge: E2EBridge = {
    teleport(x, z) {
      const room = findRoomAt(x, z);
      if (!room) throw new RangeError(`Rule[TELEPORT_ROOM] 实际坐标 (${x}, ${z})，请选择 R01–R06 内的坐标`);
      const position = { x, y: PLAYER_SPAWN.position[1], z };
      body.setTranslation(position, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      Object.assign(runtimeState.playerPosition, position);
      runtimeState.horizontalSpeed = 0;
      runtimeState.currentRoomId = room;
      useGameStore.getState().setCurrentRoom(room);
    },
    interact() { getWhiteboxInteraction()?.perform?.(); },
    getSnapshot,
  };
  window.__RE_Z_E2E__ = bridge;
  return () => {
    if (window.__RE_Z_E2E__ === bridge) delete window.__RE_Z_E2E__;
  };
}
