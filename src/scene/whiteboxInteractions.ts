import { DOORS, PROPS } from '../config/level';
import type { DoorId, RoomId, Vec3 } from '../config/level';
import { runtimeState } from '../engine/runtimeState';
import type { GameFlags } from '../schemas/game';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';

export function isDoorOpen(id: DoorId, flags: GameFlags): boolean {
  switch (id) {
    case 'DOOR_EXIT_R01': return false;
    case 'DOOR_LATCH_R02': return flags.r02LatchUnlocked;
    case 'DOOR_POWER_R06': return flags.powerRestored;
    case 'DOOR_SHORTCUT_R06': return flags.r06ShortcutUnlocked;
  }
}

const [receptionId, cabinetId, fuseboxId] = ['PROP_RECEPTION_R01', 'PROP_GUN_CABINET_R01', 'PROP_FUSEBOX_R05'] as const;
const interactableProps = PROPS.filter(({ id }) => id === receptionId || id === cabinetId || id === fuseboxId);
const shortcutDoors = DOORS.filter((door) => door.id === 'DOOR_LATCH_R02' || door.id === 'DOOR_SHORTCUT_R06');

interface Interaction {
  label: string;
  perform?: () => void;
}

function distanceTo(position: Vec3, room: RoomId): number {
  if (room !== runtimeState.currentRoomId) return Infinity;
  const { x, z } = runtimeState.playerPosition;
  return Math.hypot(position[0] - x, position[2] - z);
}

function takePropLoot(prop: (typeof PROPS)[number]): void {
  const game = useGameStore.getState();
  if (prop.requiresPower && !game.openGunCabinet()) return;
  for (const { itemId, quantity } of prop.loot ?? []) {
    const sourceId = `${prop.id}:${itemId}`;
    if (useGameStore.getState().flags.collectedLootIds.includes(sourceId)) continue;
    if (!useInventoryStore.getState().pickupItem(itemId, quantity, sourceId)) break;
  }
}

function propInteraction(prop: (typeof PROPS)[number], flags: GameFlags): Interaction | null {
  if (prop.id === fuseboxId) {
    return flags.powerRestored ? null : { label: '恢复供电', perform: useGameStore.getState().restorePower };
  }
  if (prop.requiresPower && !flags.powerRestored) return { label: '应急枪柜需要供电' };
  if (prop.loot?.every(({ itemId }) => flags.collectedLootIds.includes(`${prop.id}:${itemId}`))) return null;
  return {
    label: prop.requiresPower ? '取用应急枪柜' : '拾取接待台弹药',
    perform: () => takePropLoot(prop),
  };
}

export function getWhiteboxInteraction(): Interaction | null {
  const { flags, unlockDoor } = useGameStore.getState();
  for (const door of shortcutDoors) {
    const { id, oneWayFrom, position, label, rooms } = door;
    if (isDoorOpen(id, flags) || distanceTo(position, runtimeState.currentRoomId) > 1.4) continue;
    if (!rooms.includes(runtimeState.currentRoomId)) continue;
    if (runtimeState.currentRoomId !== oneWayFrom) return { label: '此门从另一侧开启' };
    if (id === 'DOOR_LATCH_R02' || id === 'DOOR_SHORTCUT_R06') return { label: `打开${label}`, perform: () => unlockDoor(id) };
  }
  for (const prop of interactableProps) {
    if (distanceTo(prop.position, prop.room) > 1.65) continue;
    const interaction = propInteraction(prop, flags);
    if (interaction) return interaction;
  }
  return null;
}
