import type { DocumentId } from './documents';
import type { ItemId } from './items';

export type RoomId = 'R01' | 'R02' | 'R03' | 'R04' | 'R05' | 'R06';
export type Vec3 = [number, number, number];

export const SHOT_SURFACES_NAME = 'whitebox-shot-surfaces';

export const ROOM_HEIGHT = 3.2;
export const WALL_THICKNESS = 0.16;
export const MIN_PASSAGE_WIDTH = 2.2;
export const OPEN_PASSAGE_WIDTH = 2.6;
export const DOOR_WIDTH = MIN_PASSAGE_WIDTH;
export const DOOR_HEIGHT = 2.2;

interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface RoomDefinition {
  name: string;
  areas: readonly Area[];
  entry: Vec3;
  floor: string;
  wall: string;
}

export const ROOMS: Record<RoomId, RoomDefinition> = {
  R01: {
    name: '检疫接待厅', areas: [{ minX: -5, maxX: 5, minZ: -4, maxZ: 4 }],
    entry: [0, 0.94, 1.3], floor: '#344249', wall: '#566870',
  },
  R02: {
    name: '样本处理回廊', areas: [
      { minX: -8, maxX: -5, minZ: -7, maxZ: 4 },
      { minX: -13, maxX: -8, minZ: -7, maxZ: -4.4 },
    ],
    entry: [-6.5, 0.94, 2.4], floor: '#343f3c', wall: '#5c6961',
  },
  R03: {
    name: '档案与值班室', areas: [{ minX: -11, maxX: -3, minZ: -14, maxZ: -7 }],
    entry: [-6.5, 0.94, -8.4], floor: '#44403a', wall: '#6b6254',
  },
  R04: {
    name: '胶片暗房', areas: [{ minX: -20, maxX: -13, minZ: -10, maxZ: -2 }],
    entry: [-14.5, 0.94, -5.7], floor: '#4a342e', wall: '#674640',
  },
  R05: {
    name: '备用冷机配电室', areas: [{ minX: 5, maxX: 12, minZ: -4, maxZ: 4 }],
    entry: [6.5, 0.94, 1.5], floor: '#39494e', wall: '#53717b',
  },
  R06: {
    name: '主任办公室与冷库前厅', areas: [{ minX: 0, maxX: 12, minZ: -11, maxZ: -4 }],
    entry: [8.5, 0.94, -5.5], floor: '#46464a', wall: '#686370',
  },
};

const roomIds: RoomId[] = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06'];

export const PLAYER_SPAWN = { position: ROOMS.R01.entry, yaw: 0, pitch: -0.06 };
export const SAMPLE_CLUES = {
  receptionBoard: { room: 'R01', position: [-1.8, 1.8, -3.86], text: 'A 区 04' },
  archiveFreezer: { room: 'R03', position: [-8.8, 1.45, -13.6], text: 'B 柜 19' },
} satisfies Record<string, { room: RoomId; position: Vec3; text: string }>;

interface Passage {
  id: string;
  rooms: readonly [RoomId, RoomId | 'EXIT'];
  axis: 'x' | 'z';
  position: Vec3;
  width: number;
  height: number;
}

export type DoorId = 'DOOR_EXIT_R01' | 'DOOR_LATCH_R02' | 'DOOR_POWER_R06' | 'DOOR_SHORTCUT_R06';
interface Door extends Passage {
  id: DoorId;
  oneWayFrom?: RoomId;
  label: string;
}

export const DOORS: readonly [Door, Door, Door, Door] = [
  { id: 'DOOR_EXIT_R01', rooms: ['R01', 'EXIT'], axis: 'x', position: [2.7, 0, 4],
    width: DOOR_WIDTH, height: DOOR_HEIGHT, label: '撤离卷帘门' },
  { id: 'DOOR_LATCH_R02', rooms: ['R02', 'R01'], oneWayFrom: 'R02', axis: 'z', position: [-5, 0, -2.5],
    width: DOOR_WIDTH, height: DOOR_HEIGHT, label: '内侧插销门' },
  { id: 'DOOR_POWER_R06', rooms: ['R05', 'R06'], axis: 'x', position: [8.5, 0, -4],
    width: DOOR_WIDTH, height: DOOR_HEIGHT, label: '配电联锁门' },
  { id: 'DOOR_SHORTCUT_R06', rooms: ['R06', 'R01'], oneWayFrom: 'R06', axis: 'x', position: [2.2, 0, -4],
    width: DOOR_WIDTH, height: DOOR_HEIGHT, label: '侧翼暗门' },
];

export const CONNECTIONS: readonly Passage[] = [
  { id: 'PASSAGE_R01_R02', rooms: ['R01', 'R02'], axis: 'z', position: [-5, 0, 2.4],
    width: OPEN_PASSAGE_WIDTH, height: ROOM_HEIGHT },
  { id: 'PASSAGE_R02_R03', rooms: ['R02', 'R03'], axis: 'x', position: [-6.5, 0, -7],
    width: OPEN_PASSAGE_WIDTH, height: ROOM_HEIGHT },
  { id: 'PASSAGE_R02_R04', rooms: ['R02', 'R04'], axis: 'z', position: [-13, 0, -5.7],
    width: DOOR_WIDTH, height: DOOR_HEIGHT },
  { id: 'PASSAGE_R01_R05', rooms: ['R01', 'R05'], axis: 'z', position: [5, 0, 1.5],
    width: OPEN_PASSAGE_WIDTH, height: ROOM_HEIGHT },
  DOORS[1], DOORS[2], DOORS[3],
];

export const PASSAGES = [...CONNECTIONS, DOORS[0]];

export interface LevelBox {
  id: string;
  position: Vec3;
  size: Vec3;
  color: string;
  kind: 'floor' | 'ceiling' | 'wall' | 'frame';
}

export function getDoorPanel(door: Door): Pick<LevelBox, 'position' | 'size' | 'color'> {
  const [x, , z] = door.position;
  return {
    position: [x, door.height / 2, z],
    size: door.axis === 'x'
      ? [door.width, door.height, WALL_THICKNESS]
      : [WALL_THICKNESS, door.height, door.width],
    color: door.id === 'DOOR_EXIT_R01' ? '#79554d' : '#544f49',
  };
}

export interface LootDrop {
  itemId: ItemId;
  quantity: number;
}

export interface Prop {
  id: string;
  room: RoomId;
  position: Vec3;
  size: Vec3;
  color: string;
  solid?: boolean;
  loot?: readonly LootDrop[];
  lootLabel?: string;
  lootSource?: string;
  requiresPower?: boolean;
  documentId?: DocumentId;
  adaptive?: boolean;
}

export const WALKIE_R02 = {
  id: 'PROP_WALKIE_R02', room: 'R02', position: [-11.65, 0.12, -5.0], size: [0.26, 0.18, 0.36], color: '#63756b',
} satisfies Prop;

export const SAFE_CONTENTS_R03 = {
  id: 'LOOT_SAFE_R03', room: 'R03', position: [-9.45, 0.76, -12.17], size: [0.35, 0.15, 0.18],
  color: '#bd9a5f', loot: [{ itemId: 'key_fuse', quantity: 1 }, { itemId: 'ammo_9mm', quantity: 6 }],
  lootLabel: '取出箱内剩余物资',
} satisfies Prop;

export const PROPS: readonly Prop[] = [
  { id: 'PROP_RECEPTION_R01', room: 'R01', position: [-3.4, 0.5, -2.5], size: [2, 1, 0.7],
    color: '#526d7d', solid: true },
  { id: 'LOOT_RECEPTION_R01', room: 'R01', position: [-2.64, 1.06, -2.35], size: [0.26, 0.12, 0.22],
    color: '#bda66e', lootSource: 'PROP_RECEPTION_R01', lootLabel: '拾取接待台弹药', loot: [{ itemId: 'ammo_9mm', quantity: 4 }] },
  { id: 'DOC_R01', room: 'R01', position: [-3.75, 1.02, -2.4], size: [0.37, 0.035, 0.27],
    color: '#d9c49b', documentId: 'doc_01_handover' },
  { id: 'PROP_GUN_CABINET_R01', room: 'R01', position: [4.63, 1, -2.45], size: [0.55, 2, 1.05],
    color: '#456b65', solid: true, requiresPower: true, lootLabel: '取用应急枪柜',
    loot: [{ itemId: 'wpn_shotgun', quantity: 1 }, { itemId: 'ammo_shell', quantity: 3 }] },
  { id: 'LOOT_HERB_R02', room: 'R02', position: [-12.33, 0.16, -5.72], size: [0.32, 0.22, 0.26],
    color: '#6e9e67', lootLabel: '拾取绿草药', loot: [{ itemId: 'herb_green', quantity: 1 }] },
  { id: 'DRAWER_DA_R02', room: 'R02', position: [-10.6, 0.93, -6.82], size: [0.8, 0.38, 0.18],
    color: '#98996a', adaptive: true },
  WALKIE_R02,
  { id: 'PROP_SAFE_R03', room: 'R03', position: [-9.65, 0.46, -12.65], size: [1, 0.92, 0.75],
    color: '#807253', solid: true },
  SAFE_CONTENTS_R03,
  { id: 'DOC_R03', room: 'R03', position: [-8.65, 0.85, -12.85], size: [0.37, 0.035, 0.27],
    color: '#d9c49b', documentId: 'doc_02_memo' },
  { id: 'PROP_ARCHIVE_DESK_R03', room: 'R03', position: [-8.64, 0.41, -12.91], size: [0.9, 0.82, 0.76],
    color: '#65594e', solid: true },
  { id: 'PROP_TABLE_R04', room: 'R04', position: [-17.9, 0.45, -8.3], size: [2.2, 0.9, 0.85],
    color: '#824a41', solid: true },
  { id: 'LOOT_HERB_R04', room: 'R04', position: [-17.05, 0.99, -8.02], size: [0.26, 0.18, 0.25],
    color: '#6e9e67', lootLabel: '拾取绿草药', loot: [{ itemId: 'herb_green', quantity: 1 }] },
  { id: 'DOC_R04', room: 'R04', position: [-18.75, 0.92, -8.07], size: [0.37, 0.035, 0.27],
    color: '#d9c49b', documentId: 'doc_03_firstaid' },
  { id: 'PROP_STORAGE_R04', room: 'R04', position: [-17.8, 0.36, -3.1], size: [1.5, 0.72, 0.7],
    color: '#6b615b', solid: true },
  { id: 'PROP_SAVEBOOK_R04', room: 'R04', position: [-17.9, 0.93, -8.15], size: [0.34, 0.06, 0.44],
    color: '#d29877' },
  { id: 'PROP_FUSEBOX_R05', room: 'R05', position: [11.75, 1.42, -1.6], size: [0.34, 1.05, 1.2],
    color: '#527d87' },
  { id: 'PROP_POWER_TABLE_R05', room: 'R05', position: [11.46, 0.45, 2.1], size: [0.85, 0.9, 1.6],
    color: '#4b5d61', solid: true },
  { id: 'LOOT_POWER_TABLE_R05', room: 'R05', position: [11.15, 1.0, 2.1], size: [0.24, 0.19, 0.44],
    color: '#bb785a', lootLabel: '拾取配电台物资', loot: [{ itemId: 'ammo_9mm', quantity: 4 }, { itemId: 'herb_red', quantity: 1 }] },
  { id: 'DRAWER_DA_R05', room: 'R05', position: [11.73, 0.72, 0.05], size: [0.38, 0.4, 0.8],
    color: '#899769', adaptive: true },
  { id: 'PROP_DESK_R06', room: 'R06', position: [5.7, 0.49, -8.85], size: [2.6, 0.98, 1.05],
    color: '#796873', solid: true },
  { id: 'LOOT_RED_CARD_R06', room: 'R06', position: [4.68, 1.0, -8.51], size: [0.18, 0.04, 0.31],
    color: '#c7494c', lootLabel: '拾取主管红色离场卡', loot: [{ itemId: 'key_card_red', quantity: 1 }] },
  { id: 'DOC_R06', room: 'R06', position: [5.62, 1.02, -8.52], size: [0.37, 0.035, 0.27],
    color: '#d9c49b', documentId: 'doc_04_lockdown' },
  { id: 'DRAWER_DA_R06', room: 'R06', position: [6.55, 0.7, -8.305], size: [0.52, 0.24, 0.045],
    color: '#899769', adaptive: true },
];

interface EmergencyLight {
  room: RoomId;
  position: Vec3;
  color: string;
  before: number;
  after: number;
  emissiveBefore: number;
  emissiveAfter: number;
  explodesOnRestore?: boolean;
}

export const EMERGENCY_LIGHTS: readonly EmergencyLight[] = [
  { room: 'R01', position: [0, 2.8, 0], color: '#c6dcf2', before: 7, after: 44, emissiveBefore: 0.3, emissiveAfter: 2 },
  { room: 'R02', position: [-6.5, 2.8, -3.6], color: '#c5d6cc', before: 8, after: 0, emissiveBefore: 0.55, emissiveAfter: 0,
    explodesOnRestore: true },
  { room: 'R03', position: [-6.9, 2.8, -10.8], color: '#dbe6f3', before: 5, after: 29, emissiveBefore: 0.22, emissiveAfter: 1.6 },
  { room: 'R04', position: [-16.4, 2.8, -6], color: '#ff725a', before: 28, after: 28, emissiveBefore: 1.3, emissiveAfter: 1.3 },
  { room: 'R05', position: [8.6, 2.8, 0], color: '#adddf2', before: 5, after: 35, emissiveBefore: 0.26, emissiveAfter: 1.8 },
  { room: 'R06', position: [6, 2.8, -7.5], color: '#cbdff0', before: 4, after: 38, emissiveBefore: 0.22, emissiveAfter: 1.65 },
];

export const TARGETS: readonly { room: RoomId; position: Vec3 }[] = [
  { room: 'R01', position: [0.46, 0, -1.9] },
  { room: 'R02', position: [-6.5, 0, -5.8] },
];

export function findRoomAt(x: number, z: number): RoomId | null {
  return roomIds.find((roomId) => ROOMS[roomId].areas.some(({ minX, maxX, minZ, maxZ }) =>
    x >= minX && x < maxX && z >= minZ && z < maxZ,
  )) ?? null;
}

const areas = roomIds.flatMap((room) => ROOMS[room].areas.map((area) => ({ room, ...area })));

function horizontalSurfaces(): LevelBox[] {
  return areas.flatMap(({ room, minX, maxX, minZ, maxZ }, index) => {
    const x = (minX + maxX) / 2;
    const z = (minZ + maxZ) / 2;
    const size: Vec3 = [maxX - minX, WALL_THICKNESS, maxZ - minZ];
    const half = WALL_THICKNESS / 2;
    return [
      { id: `floor-${index}`, position: [x, -half, z], size, kind: 'floor', color: ROOMS[room].floor },
      { id: `ceiling-${index}`, position: [x, ROOM_HEIGHT + half, z], size, kind: 'ceiling', color: '#384347' },
    ];
  });
}

function wallSegment(axis: Passage['axis'], plane: number, start: number, end: number): LevelBox | null {
  const mid = (start + end) / 2;
  const sides = [-0.01, 0.01].map((offset) =>
    axis === 'x' ? findRoomAt(mid, plane + offset) : findRoomAt(plane + offset, mid),
  );
  const room = sides[0] ?? sides[1];
  if (!room || sides[0] === sides[1]) return null;
  const passage = PASSAGES.find(({ axis: direction, position: [x, , z], width }) =>
    direction === axis && plane === (axis === 'x' ? z : x) && Math.abs(mid - (axis === 'x' ? x : z)) < width / 2,
  );
  const bottom = passage?.height ?? 0;
  if (bottom === ROOM_HEIGHT) return null;
  const height = ROOM_HEIGHT - bottom;
  const y = bottom + height / 2;
  const length = end - start;

  return {
    id: `wall-${axis}-${plane}-${start}`,
    position: axis === 'x' ? [mid, y, plane] : [plane, y, mid],
    size: axis === 'x' ? [length, height, WALL_THICKNESS] : [WALL_THICKNESS, height, length],
    kind: 'wall', color: ROOMS[room].wall,
  };
}

function wallSegments(axis: Passage['axis']): LevelBox[] {
  const planes = new Set(areas.flatMap((area) => axis === 'x' ? [area.minZ, area.maxZ] : [area.minX, area.maxX]));
  const areaCuts = areas.flatMap((area) => axis === 'x' ? [area.minX, area.maxX] : [area.minZ, area.maxZ]);
  const boxes: LevelBox[] = [];
  for (const plane of planes) {
    const doorCuts = PASSAGES.flatMap(({ axis: direction, position: [x, , z], width }) => {
      if (direction !== axis || plane !== (axis === 'x' ? z : x)) return [];
      const center = axis === 'x' ? x : z;
      return [center - width / 2, center + width / 2];
    });
    const cuts = [...new Set([...areaCuts, ...doorCuts])].sort((a, b) => a - b);
    for (let index = 1; index < cuts.length; index++) {
      const start = cuts[index - 1];
      const end = cuts[index];
      if (start === undefined || end === undefined) continue;
      const box = wallSegment(axis, plane, start, end);
      if (box) boxes.push(box);
    }
  }
  return boxes;
}

function doorFrames(): LevelBox[] {
  return PASSAGES.filter(({ height }) => height === DOOR_HEIGHT).flatMap((passage) => {
    const { id, axis, position: [x, , z], height, width } = passage;
    const horizontal = axis === 'x';
    return [-1, 1].map((side) => {
      const offset = side * (width / 2 + 0.045);
      const position: Vec3 = horizontal ? [x + offset, height / 2, z] : [x, height / 2, z + offset];
      const size: Vec3 = horizontal ? [0.09, height, 0.22] : [0.22, height, 0.09];
      return { id: `frame-${id}-${side}`, kind: 'frame', position, size, color: '#869182' };
    });
  });
}

export const LEVEL_BOXES = [...horizontalSurfaces(), ...wallSegments('x'), ...wallSegments('z'), ...doorFrames()];
