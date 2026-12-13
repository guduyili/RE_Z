import { audioManager } from '../audio/AudioManager';
import { DOCUMENTS } from '../config/documents';
import { DOORS, PROPS, SAFE_CONTENTS_R03 } from '../config/level';
import type { DoorId, Prop, RoomId, Vec3 } from '../config/level';
import { spawnImpactBurst } from '../engine/combatFxPool';
import { runtimeState } from '../engine/runtimeState';
import type { GameFlags } from '../schemas/game';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { openDrawer, propHasLoot, returnedDrawerLoot, takePropLoot } from './whiteboxLoot';

export function isDoorOpen(id: DoorId, flags: GameFlags, cleared = false): boolean {
  switch (id) {
    case 'DOOR_EXIT_R01': return cleared;
    case 'DOOR_LATCH_R02': return flags.r02LatchUnlocked;
    case 'DOOR_POWER_R06': return flags.powerRestored;
    case 'DOOR_SHORTCUT_R06': return flags.r06ShortcutUnlocked;
  }
}

interface Interaction {
  label: string;
  perform?: () => void;
}

const specialProps = new Set(['PROP_FUSEBOX_R05', 'PROP_SAFE_R03', 'PROP_STORAGE_R04', 'PROP_SAVEBOOK_R04']);
const interactionProps = PROPS.filter(({ id, documentId, loot, adaptive }) => specialProps.has(id) || documentId || loot || adaptive);
const activeDoors = DOORS.filter(({ id }) => id !== 'DOOR_POWER_R06');

function distanceTo([x, , z]: Vec3): number {
  const position = runtimeState.playerPosition;
  return Math.hypot(x - position.x, z - position.z);
}

function installFuse(): void {
  const game = useGameStore.getState();
  if (game.flags.powerRestored) return;
  if (!useInventoryStore.getState().consumeFuse()) {
    game.showToast('配电箱缺少备用主保险丝（查看 R03 密码箱）');
    return;
  }
  game.restorePower();
  spawnImpactBurst(runtimeState.impactParticles, {
    point: { x: -6.5, y: 2.75, z: -3.6 }, normal: { x: 0, y: -1, z: 0 },
    nowMs: performance.now(), kind: 'arc', count: 16,
  });
  audioManager.playSfx('powerRestoreShatter');
  game.showToast('电力已恢复，R02 走廊传来灯管炸裂声！');
}

function saveInspection(): void {
  if (useGameStore.getState().manualSave()) audioManager.playSfx('saveChime');
}

function propInteraction(prop: Prop): Interaction | null {
  const game = useGameStore.getState();
  const { documentId, id } = prop;
  if (documentId) return { label: `阅读《${DOCUMENTS[documentId].title}》`, perform: () => game.openDocument(documentId) };
  switch (id) {
    case 'PROP_SAFE_R03': return game.flags.r03SafeOpened ? null : { label: '检查密码箱', perform: game.openKeypad };
    case 'PROP_STORAGE_R04': return { label: '打开储物铁箱', perform: game.openStorage };
    case 'PROP_SAVEBOOK_R04': return { label: '在检疫记录本存档', perform: saveInspection };
    case 'PROP_FUSEBOX_R05': return game.flags.powerRestored ? null : { label: '安装保险丝并恢复供电', perform: installFuse };
    case SAFE_CONTENTS_R03.id: if (!game.flags.r03SafeOpened) return null;
  }
  if (prop.requiresPower && !game.flags.powerRestored) return { label: '应急枪柜需要供电' };
  if (prop.adaptive) {
    if (game.flags.openedDrawers.includes(id) && !returnedDrawerLoot(id)) return null;
    return { label: '打开补给抽屉', perform: () => openDrawer(id) };
  }
  const { returnedLoot } = useInventoryStore.getState();
  if (!prop.lootLabel || !propHasLoot(prop, game.flags.collectedLootIds, returnedLoot)) return null;
  return { label: prop.lootLabel, perform: () => takePropLoot(prop) };
}

function doorInteraction(id: DoorId, label: string, oneWayFrom: RoomId | undefined): Interaction {
  const game = useGameStore.getState();
  if (id === 'DOOR_EXIT_R01') {
    return { label: `开启${label}`, perform: () => {
      const hasRedCard = useInventoryStore.getState().items.some(({ itemId }) => itemId === 'key_card_red');
      if (game.attemptExit(hasRedCard)) audioManager.playSfx('doorUnlock');
    } };
  }
  if (runtimeState.currentRoomId !== oneWayFrom) return { label: '此门从另一侧开启' };
  return { label: `打开${label}`, perform: () => {
    if (id !== 'DOOR_LATCH_R02' && id !== 'DOOR_SHORTCUT_R06') return;
    game.unlockDoor(id);
    audioManager.playSfx('doorUnlock');
  } };
}

export function getWhiteboxInteraction(): Interaction | null {
  const { flags, mode } = useGameStore.getState();
  if (mode !== 'PLAYING') return null;
  const room = runtimeState.currentRoomId;
  let closest: Interaction | null = null;
  let bestDistance = Infinity;
  for (const door of activeDoors) {
    if (!door.rooms.includes(room) || isDoorOpen(door.id, flags)) continue;
    const distance = distanceTo(door.position);
    if (distance > 1.4 || distance >= bestDistance) continue;
    bestDistance = distance;
    closest = doorInteraction(door.id, door.label, door.oneWayFrom);
  }
  for (const prop of interactionProps) {
    if (prop.room !== room) continue;
    const distance = distanceTo(prop.position);
    if (distance > 1.65 || distance >= bestDistance) continue;
    const candidate = propInteraction(prop);
    if (!candidate) continue;
    bestDistance = distance;
    closest = candidate;
  }
  return closest;
}
