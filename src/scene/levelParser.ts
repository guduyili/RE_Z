import { Box3, Euler, InstancedMesh, Mesh, Quaternion, SRGBColorSpace, Vector3 } from 'three';
import type { Material, Object3D, Texture } from 'three';
import { DOORS, ROOMS, WALL_THICKNESS } from '../config/level';
import type { Vec3 } from '../config/level';
import { ZOMBIE_IDS } from '../config/zombies';

interface ColliderBounds {
  name: string;
  center: Vec3;
  size: Vec3;
}

interface DoorAnchor {
  position: Vec3;
  yaw: number;
}

export interface ParsedBlenderLevel {
  colliders: ColliderBounds[];
  walkableMeshes: Mesh[];
  doors: Partial<Record<string, DoorAnchor>>;
  zombieSpawns: Partial<Record<string, Vec3>>;
  loot: Partial<Record<string, Vec3>>;
  drawers: Partial<Record<string, Vec3>>;
  props: Partial<Record<string, Vec3>>;
  lights: Partial<Record<string, Vec3>>;
}

const doorNames = new Set<string>(DOORS.map(({ id }) => id));
const spawnNames = new Set<string>(ZOMBIE_IDS.map((id) => `SPAWN_${id.toUpperCase()}`));
const anchorPrefixes = { loot: 'LOOT_', drawers: 'DRAWER_DA_', props: 'PROP_', lights: 'LIGHT_' } as const;

function blenderName(node: Object3D): string {
  const original: unknown = node.userData.name;
  return typeof original === 'string' ? original : node.name;
}

function branchMarker(node: Object3D, root: Object3D, matches: (name: string) => boolean): string | undefined {
  for (let current: Object3D | null = node; current; current = current.parent) {
    const name = blenderName(current);
    if (matches(name)) return name;
    if (current === root) break;
  }
  return undefined;
}

function worldBounds(mesh: Mesh): Box3 {
  if (mesh instanceof InstancedMesh) {
    mesh.computeBoundingBox();
    if (mesh.boundingBox) return mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  }
  const bounds = new Box3();
  const vertex = new Vector3();
  const positions = mesh.geometry.getAttribute('position');
  for (let i = 0; i < (positions?.count ?? 0); i++) {
    mesh.getVertexPosition(i, vertex);
    bounds.expandByPoint(vertex.applyMatrix4(mesh.matrixWorld));
  }
  if (bounds.isEmpty() || ![...bounds.min, ...bounds.max].every(Number.isFinite)) {
    throw new RangeError(`Rule[GLB_MESH_BOUNDS] ${mesh.name} 的包围盒为 ${[...bounds.min, ...bounds.max]}，需要有限的顶点坐标`);
  }
  return bounds;
}

function isOutsideSafeRoom(bounds: Box3): boolean {
  const { min, max } = bounds;
  const { x, z } = bounds.getCenter(new Vector3());
  return ROOMS.R04.areas.every(({ minX, maxX, minZ, maxZ }) => {
    const centerInside = x >= minX && x < maxX && z >= minZ && z < maxZ;
    const overlaps = min.x < maxX && max.x > minX && min.z < maxZ && max.z > minZ;
    return !centerInside && !overlaps;
  });
}

function isSmallDecoration(mesh: Mesh, root: Object3D): boolean {
  if (branchMarker(mesh, root, (name) => /^(LOOT_|DOC_|DRAWER_DA_)/.test(name))) return true;
  if (!branchMarker(mesh, root, (name) => name.startsWith('PROP_'))) return false;
  const { x, y, z } = worldBounds(mesh).getSize(new Vector3());
  return Math.max(x, y, z) < 1.5;
}

function classifyMesh(mesh: Mesh, root: Object3D, level: ParsedBlenderLevel): void {
  const collider = branchMarker(mesh, root, (name) => name.startsWith('COL_'));
  if (collider) {
    const bounds = worldBounds(mesh);
    const size = bounds.getSize(new Vector3()).toArray();
    if (size.some((axis) => axis <= 0)) {
      throw new RangeError(`Rule[GLB_COLLIDER_SIZE] ${collider} 尺寸为 ${size}，三个轴都需要大于零`);
    }
    level.colliders.push({ name: collider, center: bounds.getCenter(new Vector3()).toArray(), size });
    mesh.visible = false;
    // Raycaster also visits hidden meshes.
    mesh.raycast = () => {};
    return;
  }
  if (branchMarker(mesh, root, (name) => name === 'NAV_WALKABLE')) {
    mesh.visible = false;
    mesh.raycast = () => {};
    if (isOutsideSafeRoom(worldBounds(mesh))) level.walkableMeshes.push(mesh);
    return;
  }
  if (mesh.visible) {
    mesh.castShadow = !isSmallDecoration(mesh, root);
    mesh.receiveShadow = true;
  }
}

function worldPosition(node: Object3D): Vec3 {
  const position = node.getWorldPosition(new Vector3()).toArray();
  if (!position.every(Number.isFinite)) {
    throw new RangeError(`Rule[GLB_ANCHOR_POSITION] ${node.name} 坐标为 ${position}，需要有限的世界坐标`);
  }
  return position;
}

function classifyAnchor(node: Object3D, level: ParsedBlenderLevel): void {
  const name = blenderName(node);
  if (doorNames.has(name)) {
    const rotation = node.getWorldQuaternion(new Quaternion());
    const yaw = new Euler().setFromQuaternion(rotation, 'YXZ').y;
    if (!Number.isFinite(yaw)) throw new RangeError(`Rule[GLB_DOOR_YAW] ${name} 朝向为 ${yaw}，需要有限的 Y 轴旋转`);
    level.doors[name] = { position: worldPosition(node), yaw };
    return;
  }
  if (spawnNames.has(name)) {
    level.zombieSpawns[name] = worldPosition(node);
    return;
  }
  for (const key of ['loot', 'drawers', 'props', 'lights'] as const) {
    const prefix = anchorPrefixes[key];
    if (name.startsWith(prefix) && name.length > prefix.length) level[key][name] = worldPosition(node);
  }
}

export function parseBlenderLevel(root: Object3D): ParsedBlenderLevel {
  const parsed: ParsedBlenderLevel = {
    colliders: [], walkableMeshes: [], doors: {}, zombieSpawns: {}, loot: {}, drawers: {}, props: {}, lights: {},
  };
  root.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (node instanceof Mesh) classifyMesh(node, root, parsed);
    classifyAnchor(node, parsed);
  });
  return parsed;
}

type NavigationSource = NonNullable<Parameters<typeof import('../engine/navmesh').createZombieNavMesh>[0]>;

export function importedNavigation(level: ParsedBlenderLevel): NavigationSource {
  const doors = DOORS.flatMap((door): NavigationSource['doors'][number][] => {
    const anchor = level.doors[door.id];
    if (!anchor || door.id === 'DOOR_EXIT_R01') return [];
    const [x, y, z] = anchor.position;
    return [{
      id: door.id, position: [x, y + door.height / 2, z], yaw: anchor.yaw,
      size: [door.width, door.height, WALL_THICKNESS],
    }];
  });
  return { walkableMeshes: level.walkableMeshes, doors };
}

function hasLightmap(material: Material): material is Material & { lightMap: Texture | null; lightMapIntensity: number } {
  return 'lightMap' in material && 'lightMapIntensity' in material;
}

export function applyLightmapUv1(root: Object3D, lightMap: Texture, intensity = 1): number {
  if (!Number.isFinite(intensity) || intensity < 0) {
    throw new RangeError(`Rule[LIGHTMAP_INTENSITY] 光照图强度为 ${intensity}，需要非负有限数值`);
  }
  if (lightMap.colorSpace !== SRGBColorSpace || lightMap.channel !== 1) {
    lightMap.colorSpace = SRGBColorSpace;
    lightMap.channel = 1;
    lightMap.needsUpdate = true;
  }
  const untouched = new Set<Material>();
  const litMeshes: Mesh[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    if (node.geometry.attributes.uv1) litMeshes.push(node);
    else for (const material of Array.isArray(node.material) ? node.material : [node.material]) untouched.add(material);
  });

  const applied = new Map<Material, Material>();
  const bind = (material: Material): Material => {
    const previous = applied.get(material);
    if (previous) return previous;
    if (!hasLightmap(material)) return material;
    const surface = untouched.has(material) ? material.clone() : material;
    surface.lightMap = lightMap;
    surface.lightMapIntensity = intensity;
    surface.needsUpdate = true;
    applied.set(material, surface);
    return surface;
  };
  let count = 0;
  for (const mesh of litMeshes) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const bound = materials.map(bind);
    if (materials.some((material) => applied.has(material))) count++;
    mesh.material = Array.isArray(mesh.material) ? bound : bound[0] ?? mesh.material;
  }
  return count;
}
