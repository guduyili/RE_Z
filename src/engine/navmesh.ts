import { threeToTileCache } from '@recast-navigation/three';
// Share the same WASM singleton as threeToTileCache, including in Vite's dev prebundle.
import { init, NavMeshQuery } from '@recast-navigation/core';
import type { BoxObstacle, NavMesh, TileCache } from 'recast-navigation';
import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three';
import { DOORS, findRoomAt, getDoorPanel, LEVEL_BOXES, PROPS } from '../config/level';
import type { Vec3 } from '../config/level';
import type { Position } from './runtimeState';
import { isPositionInSafeRoom, ZOMBIE_DOORS } from './zombieAI';
import type { DoorFlags } from './zombieAI';

const DOOR_PANELS = DOORS.slice(1).map((door) => ({ id: door.id, ...getDoorPanel(door) }));
let recastReady: Promise<void> | undefined;
const POINT_SEARCH = { halfExtents: { x: 1.1, y: 0.3, z: 1.1 } };

function asPosition([x, y, z]: Vec3): Position {
  return { x, y, z };
}

function navigationBox(position: Vec3, size: Vec3, floor: boolean, material: MeshBasicMaterial): Mesh {
  const geometry = new BoxGeometry(...size);
  const top = geometry.groups.find(({ materialIndex }) => materialIndex === 2);
  if (!floor && geometry.index && top) {
    // Rasterize obstacles as solid spans without making their tops walkable.
    const index = geometry.index;
    for (let vertex = top.start; vertex < top.start + top.count; vertex += 3) {
      const a = index.getX(vertex);
      index.setX(vertex, index.getX(vertex + 1));
      index.setX(vertex + 1, a);
    }
  }
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.updateMatrixWorld(true);
  return mesh;
}

function buildTileCache() {
  const material = new MeshBasicMaterial();
  const meshes: Mesh[] = [];
  try {
    for (const { kind, position, size } of LEVEL_BOXES) {
      const [x, , z] = position;
      if (kind === 'ceiling' || (kind === 'floor' && isPositionInSafeRoom(x, z))) continue;
      meshes.push(navigationBox(position, size, kind === 'floor', material));
    }
    for (const { solid, room, position, size } of PROPS) {
      if (solid && room !== 'R04') meshes.push(navigationBox(position, size, false, material));
    }
    return threeToTileCache(meshes, {
      cs: 0.15, ch: 0.1, walkableHeight: 18, walkableRadius: 3, walkableClimb: 1,
      tileSize: 48, expectedLayersPerTile: 1, maxObstacles: 8,
    });
  } finally {
    for (const mesh of meshes) mesh.geometry.dispose();
    material.dispose();
  }
}

function drainTileUpdates(tileCache: TileCache, navMesh: NavMesh): void {
  for (let attempt = 0; attempt < 64; attempt++) {
    const { success, upToDate, status } = tileCache.update(navMesh);
    if (!success) throw new Error(`Recast 门障碍更新失败，状态码 ${status}`);
    if (upToDate) return;
  }
  throw new Error('Recast 门障碍未在 64 次更新内生效');
}

function doorFlag(id: typeof DOOR_PANELS[number]['id']): keyof DoorFlags {
  if (id === 'DOOR_EXIT_R01') throw new Error('撤离门不属于丧尸寻路图');
  return ZOMBIE_DOORS[id];
}

function doorSynchronizer(tileCache: TileCache, navMesh: NavMesh) {
  const handles = new Map<string, BoxObstacle>();
  return (flags: DoorFlags): boolean => {
    let changed = false;
    for (const { id, position, size } of DOOR_PANELS) {
      const handle = handles.get(id);
      if (flags[doorFlag(id)]) {
        if (handle === undefined) continue;
        const result = tileCache.removeObstacle(handle);
        if (!result.success) throw new Error(`Recast 移除 ${id} 障碍失败，状态码 ${result.status}`);
        handles.delete(id);
      } else {
        if (handle !== undefined) continue;
        const [x, y, z] = size;
        const result = tileCache.addBoxObstacle(asPosition(position), { x: x / 2 + 0.15, y: y / 2, z: z / 2 + 0.15 }, 0);
        if (!result.success) throw new Error(`Recast 添加 ${id} 障碍失败，状态码 ${result.status}`);
        handles.set(id, result.obstacle);
      }
      changed = true;
    }
    if (changed) drainTileUpdates(tileCache, navMesh);
    return changed;
  };
}

function queryPath(query: NavMeshQuery, from: Position, to: Position): Position[] {
  const fromRoom = findRoomAt(from.x, from.z);
  const toRoom = findRoomAt(to.x, to.z);
  if (!fromRoom || !toRoom || fromRoom === 'R04' || toRoom === 'R04') return [];
  const start = { ...from, y: 0 };
  const end = { ...to, y: 0 };
  const nearest = query.findClosestPoint(end, POINT_SEARCH);
  if (!nearest.success || !nearest.polyRef || findRoomAt(nearest.point.x, nearest.point.z) !== toRoom) return [];
  const origin = query.findClosestPoint(start, POINT_SEARCH);
  if (!origin.success || !origin.polyRef || findRoomAt(origin.point.x, origin.point.z) !== fromRoom) return [];
  const result = query.computePath(origin.point, nearest.point, POINT_SEARCH);
  const last = result.path.at(-1);
  // Detour can report success for a partial path ending at the last reachable polygon.
  if (!result.success || !last || Math.hypot(last.x - nearest.point.x, last.z - nearest.point.z) > 0.02) return [];
  return result.path.every(({ x, z }) => !isPositionInSafeRoom(x, z)) ? result.path : [];
}

export async function createZombieNavMesh() {
  await (recastReady ??= init());
  const result = buildTileCache();
  if (!result.success) throw new Error(`Recast 寻路网格构建失败：${result.error}`);
  const { navMesh, tileCache } = result;
  const query = new NavMeshQuery(navMesh);
  const syncDoors = doorSynchronizer(tileCache, navMesh);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    query.destroy();
    tileCache.destroy();
    navMesh.destroy();
  };
  try {
    syncDoors({ powerRestored: false, r02LatchUnlocked: false, r06ShortcutUnlocked: false });
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    syncDoors: (flags: DoorFlags) => !disposed && syncDoors(flags),
    computePath: (from: Position, to: Position) => disposed ? [] : queryPath(query, from, to),
    dispose,
  };
}
