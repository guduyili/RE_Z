import { BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute } from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { findRoomAt, LEVEL_BOXES, ROOMS, ROOM_HEIGHT, WALL_THICKNESS } from '../config/level';
import type { LevelBox, RoomId, Vec3 } from '../config/level';

export type IndustrialFinish = 'tile' | 'wetConcrete' | 'dryConcrete' | 'steel' | 'frost';
type SurfaceBatch = { finish: IndustrialFinish; geometry: BufferGeometry; castShadow: boolean };

function tintGeometry(geometry: BufferGeometry, tint: Color): void {
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
}

export function industrialBoxGeometry(size: Vec3, position: Vec3, finish: IndustrialFinish, tint = '#ffffff') {
  const geometry = new BoxGeometry(...size);
  const uv = geometry.getAttribute('uv');
  const normal = geometry.getAttribute('normal');
  const vertex = geometry.getAttribute('position');
  for (let i = 0; i < uv.count; i++) {
    const faceX = Math.abs(normal.getX(i)) > 0.5;
    const horizontal = Math.abs(normal.getY(i)) > 0.5;
    const x = vertex.getX(i) + position[0];
    const y = vertex.getY(i) + position[1];
    const z = vertex.getZ(i) + position[2];
    const repeatMeters = horizontal ? 2.4 : finish === 'tile' ? 0.9 : 1.2;
    uv.setXY(i, (faceX ? z : x) / repeatMeters, (horizontal ? z : y) / repeatMeters);
  }
  tintGeometry(geometry, new Color(tint).lerp(new Color('#ffffff'), 0.38));
  return geometry;
}

function surfacePart({ size, position, color }: LevelBox, finish: IndustrialFinish): BufferGeometry {
  return industrialBoxGeometry(size, position, finish, color).translate(...position);
}

function addWall(box: LevelBox, batches: Record<IndustrialFinish, BufferGeometry[]>): void {
  if (box.position[1] - box.size[1] / 2 > 0.01) {
    batches.steel.push(surfacePart(box, 'steel'));
    return;
  }
  const [x, y, z] = box.position;
  const [width, height, depth] = box.size;
  const base = 0.15;
  batches.tile.push(surfacePart({ ...box, position: [x, y + base / 2, z], size: [width, height - base, depth] }, 'tile'));
  batches.steel.push(surfacePart({ ...box, color: '#303c40', position: [x, base / 2, z], size: [width, base, depth] }, 'steel'));
}

function mergeSurfaces(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('冷库模块的几何属性需要一致');
  return merged;
}

export function createArchitectureBatches(): SurfaceBatch[] {
  const batches: Record<IndustrialFinish, BufferGeometry[]> = {
    tile: [], wetConcrete: [], dryConcrete: [], steel: [], frost: [],
  };
  for (const box of LEVEL_BOXES) {
    if (box.kind === 'wall') {
      addWall(box, batches);
      continue;
    }
    const [x, , z] = box.position;
    const finish = box.kind === 'floor' ? (findRoomAt(x, z) === 'R04' ? 'dryConcrete' : 'wetConcrete') : 'steel';
    batches[finish].push(surfacePart(box, finish));
  }
  const structureFinishes = ['tile', 'wetConcrete', 'dryConcrete', 'steel'] as const;
  return structureFinishes.map((finish) => ({
    finish, geometry: mergeSurfaces(batches[finish]), castShadow: finish === 'tile' || finish === 'steel',
  }));
}

function pipeGeometry(length: number, radius: number, axis: 'x' | 'z', center: Vec3, color: string): BufferGeometry {
  const geometry = new CylinderGeometry(radius, radius, length, 8);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * length / 1.2);
  if (axis === 'x') geometry.rotateZ(Math.PI / 2);
  else geometry.rotateX(Math.PI / 2);
  tintGeometry(geometry, new Color(color));
  return geometry.translate(...center);
}

function roomPipes(room: RoomId): BufferGeometry[] {
  return ROOMS[room].areas.flatMap(({ minX, maxX, minZ, maxZ }) => {
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const alongX = width > depth;
    const axis = alongX ? 'x' : 'z';
    const length = (alongX ? width : depth) - 0.42;
    const parts: BufferGeometry[] = [];
    for (const [offset, radius, y] of [[0.37, 0.105, 2.96], [0.74, 0.073, 3.02]] as const) {
      const x = alongX ? (minX + maxX) / 2 : minX + offset;
      const z = alongX ? minZ + offset : (minZ + maxZ) / 2;
      parts.push(pipeGeometry(length, radius, axis, [x, y, z], '#a5adb1'));
      for (const offsetAlong of [-0.31, 0.31]) {
        const along = length * offsetAlong;
        const center: Vec3 = alongX ? [x + along, y, z] : [x, y, z + along];
        parts.push(pipeGeometry(0.12, radius + 0.026, axis, center, '#59646a'));
      }
    }
    return parts;
  });
}

const cornerRooms = ['R01', 'R03', 'R04', 'R05', 'R06'] as const;

function cornerPosts(room: RoomId): BufferGeometry[] {
  return ROOMS[room].areas.flatMap(({ minX, maxX, minZ, maxZ }) =>
    [minX, maxX].flatMap((x) => [minZ, maxZ].map((z) => {
      // The outer corner posts sit within the wall thickness, clear of passages.
      const position: Vec3 = [x, ROOM_HEIGHT / 2, z];
      return industrialBoxGeometry([WALL_THICKNESS + 0.006, ROOM_HEIGHT, WALL_THICKNESS + 0.006], position, 'steel', '#607079')
        .translate(...position);
    })),
  );
}

export function createIndustrialDetailBatches(): SurfaceBatch[] {
  return [
    {
      finish: 'steel', castShadow: false,
      geometry: mergeSurfaces(cornerRooms.flatMap(cornerPosts).concat(
        (['R01', 'R02', 'R03', 'R04', 'R06'] as const).flatMap(roomPipes),
      )),
    },
    { finish: 'frost', castShadow: false, geometry: mergeSurfaces(roomPipes('R05')) },
  ];
}
