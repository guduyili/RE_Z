import { ITEMS } from '../config/items';
import { DOORS, PROPS, ROOMS, SAFE_CONTENTS_R03 } from '../config/level';
import type { DoorId, Prop, RoomId } from '../config/level';
import type { GameFlags } from '../schemas/game';
import type { PendingPickup } from '../schemas/inventory';
import { isLootRemaining, lootSourceId } from './lootSources';

type ReturnedLoot = Readonly<Record<string, PendingPickup>>;

export interface RoomMapStatus {
  roomId: RoomId;
  name: string;
  isCurrent: boolean;
  isSafeRoom: boolean;
  status: 'incomplete' | 'cleared';
  remainingCount: number;
  remainingHints: string[];
}

function fixedLootHints(prop: Prop, flags: GameFlags, returnedLoot: ReturnedLoot): string[] {
  const hints: string[] = [];
  for (const drop of prop.loot ?? []) {
    const source = lootSourceId(prop.lootSource ?? prop.id, drop);
    if (!isLootRemaining(source, flags.collectedLootIds, returnedLoot)) continue;
    const name = ITEMS[drop.itemId].name;
    if (prop.id === SAFE_CONTENTS_R03.id) hints.push(`箱内 ${name}`);
    else if (prop.id === 'LOOT_RECEPTION_R01') hints.push('接待台弹药');
    else hints.push(name);
  }
  return hints;
}

function remainingForProp(prop: Prop, flags: GameFlags, returnedLoot: ReturnedLoot): string[] {
  const { id } = prop;
  if (id === 'PROP_SAFE_R03') return flags.r03SafeOpened ? [] : ['四位密码箱'];
  if (id === SAFE_CONTENTS_R03.id && !flags.r03SafeOpened) return [];
  if (id === 'PROP_FUSEBOX_R05') return flags.powerRestored ? [] : ['主配电箱'];
  if (prop.requiresPower && !flags.r01GunCabinetOpened) {
    return [flags.powerRestored ? '应急枪柜' : '应急枪柜（需供电）'];
  }
  if (prop.adaptive) {
    const hasReturnedLoot = Object.keys(returnedLoot).some((source) => source.startsWith(`${id}:`));
    return !flags.openedDrawers.includes(id) || hasReturnedLoot ? ['补给抽屉'] : [];
  }
  return fixedLootHints(prop, flags, returnedLoot);
}

const roomIds = Object.keys(ROOMS) as RoomId[];

export function getRoomMapStatuses(flags: GameFlags, returnedLoot: ReturnedLoot, currentRoom: RoomId): RoomMapStatus[] {
  return roomIds.map((roomId) => {
    const remainingHints = PROPS.filter(({ room }) => room === roomId)
      .flatMap((prop) => remainingForProp(prop, flags, returnedLoot));
    return {
      roomId, name: ROOMS[roomId].name, isCurrent: currentRoom === roomId, isSafeRoom: roomId === 'R04',
      status: remainingHints.length > 0 ? 'incomplete' : 'cleared',
      remainingCount: remainingHints.length, remainingHints,
    };
  });
}

type DoorRequirement = '需从另一侧开启' | '需恢复供电' | '需供电与红卡';

export function getDoorMapStatuses(flags: GameFlags, hasRedCard = flags.collectedLootIds.includes('LOOT_RED_CARD_R06:key_card_red')) {
  const states: Record<DoorId, [boolean, DoorRequirement]> = {
    DOOR_EXIT_R01: [flags.powerRestored && hasRedCard, '需供电与红卡'],
    DOOR_LATCH_R02: [flags.r02LatchUnlocked, '需从另一侧开启'],
    DOOR_POWER_R06: [flags.powerRestored, '需恢复供电'],
    DOOR_SHORTCUT_R06: [flags.r06ShortcutUnlocked, '需从另一侧开启'],
  };
  return DOORS.map(({ id, label: name, position, axis }) => {
    const [isOpen, requirement] = states[id];
    return { doorId: id, name, position, axis, isOpen, label: isOpen ? '已开启' as const : requirement };
  });
}
