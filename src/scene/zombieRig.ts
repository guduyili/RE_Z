import { Bone, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three';
import type { Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HitZone } from '../config/combat';
import type { Vec3 } from '../config/level';
import type { ZombieId } from '../config/zombies';

export const ZOMBIE_SHOT_SURFACES = 'zombie-shot-surfaces';

const hitZones = [
  { bone: 'mixamorigHead', hitZone: 'head', size: [0.28, 0.31, 0.28], offset: [0, 0.065, 0] },
  { bone: 'mixamorigSpine1', hitZone: 'torso', size: [0.48, 0.55, 0.30], offset: [0, 0.09, 0] },
  { bone: 'mixamorigLeftLeg', hitZone: 'legs', size: [0.20, 0.56, 0.23], offset: [0, -0.27, 0] },
  { bone: 'mixamorigRightLeg', hitZone: 'legs', size: [0.20, 0.56, 0.23], offset: [0, -0.27, 0] },
] satisfies { bone: string; hitZone: HitZone; size: Vec3; offset: Vec3 }[];

export function cloneSkinnedZombie(source: Object3D): Object3D {
  const root = clone(source);
  root.traverse((object) => {
    if (object instanceof SkinnedMesh) object.frustumCulled = false;
  });
  return root;
}

function normalizeBoneName(name: string): string {
  return name.toLowerCase().replace(/[.\s:_-]/g, '').replace(/^mixamorig\d+/, 'mixamorig');
}

export function attachZombieHitZones(root: Object3D, zombieId: ZombieId): Mesh<BoxGeometry, MeshBasicMaterial>[] {
  root.updateMatrixWorld(true);
  const bones = new Map<string, Bone>();
  root.traverse((object) => {
    if (object instanceof Bone) bones.set(normalizeBoneName(object.name), object);
  });
  const scale = new Vector3();
  const meshes: Mesh<BoxGeometry, MeshBasicMaterial>[] = [];
  for (const { bone: name, hitZone, size, offset } of hitZones) {
    const bone = root.getObjectByName(name) ?? bones.get(normalizeBoneName(name));
    if (!bone) continue;
    bone.getWorldScale(scale);
    const x = 1 / Math.abs(scale.x);
    const y = 1 / Math.abs(scale.y);
    const z = 1 / Math.abs(scale.z);
    if (!Number.isFinite(x * y * z)) continue;
    const geometry = new BoxGeometry(...size);
    geometry.scale(x, y, z);
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ visible: false }));
    mesh.position.set(offset[0] * x, offset[1] * y, offset[2] * z);
    mesh.userData = { isShootableTarget: true, zombieId, hitZone };
    bone.add(mesh);
    meshes.push(mesh);
  }
  root.updateMatrixWorld(true);
  return meshes;
}

function joint(parent: Object3D, name: string, position: Vec3): Bone {
  const bone = new Bone();
  bone.name = `mixamorig${name}`;
  bone.position.set(...position);
  parent.add(bone);
  return bone;
}

function costume(parent: Object3D, size: Vec3, position: Vec3, color: string): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, roughness: 0.88 }));
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function dressLegs(hips: Bone, supervisor: boolean): void {
  for (const [side, x] of [['Left', 0.13], ['Right', -0.13]] as const) {
    const leg = joint(hips, `${side}Leg`, [x, -0.03, 0]);
    const pants = supervisor ? '#24282d' : '#384447';
    costume(leg, [0.17, 0.36, 0.19], [0, -0.17, 0], pants);
    const shin = joint(leg, `${side}Shin`, [0, -0.34, 0]);
    costume(shin, [0.15, 0.32, 0.18], [0, -0.15, 0], pants);
    costume(shin, [0.18, 0.13, 0.29], [0, -0.34, 0.044], '#242725');
  }
}

function dressTorso(spine: Bone, supervisor: boolean): void {
  const jacket = supervisor ? '#272b31' : '#587481';
  costume(spine, [0.45, 0.52, 0.28], [0, 0.07, 0], jacket);
  const head = joint(spine, 'Head', [0, 0.49, 0]);
  costume(head, [0.25, 0.29, 0.25], [0, 0.065, 0], '#89917c');
  costume(head, [0.25, 0.065, 0.25], [0, 0.21, -0.012], '#454341');
  for (const [side, x] of [['Left', 0.30], ['Right', -0.30]] as const) {
    const arm = joint(spine, `${side}Arm`, [x, 0.25, 0]);
    costume(arm, [0.15, 0.48, 0.17], [0, -0.24, 0], jacket);
    costume(arm, [0.13, 0.18, 0.15], [0, -0.53, 0], '#89917c');
  }
  if (!supervisor) return;
  costume(spine, [0.17, 0.39, 0.025], [0, 0.14, 0.143], '#b8bdba');
  costume(spine, [0.046, 0.33, 0.03], [0, 0.11, 0.163], '#42343a');
  costume(spine, [0.108, 0.072, 0.027], [0.144, 0.2, 0.15], '#eb484b');
}

export function createWhiteboxZombieRig(isSupervisor: boolean): Group {
  const root = new Group();
  const hips = joint(root, 'Hips', [0, 0.83, 0]);
  costume(hips, [0.40, 0.24, 0.25], [0, 0.05, 0], isSupervisor ? '#272b31' : '#587481');
  dressLegs(hips, isSupervisor);
  dressTorso(joint(hips, 'Spine1', [0, 0.25, 0]), isSupervisor);
  return root;
}

type CostumePart = Mesh<BoxGeometry, MeshStandardMaterial>;

function instanceParts(root: Group, parts: CostumePart[]) {
  const batch = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ roughness: 0.88 }), parts.length);
  batch.castShadow = batch.receiveShadow = true;
  root.add(batch);
  const placements = parts.map((part, index) => {
    part.visible = false;
    batch.setColorAt(index, part.material.color);
    const { width, height, depth } = part.geometry.parameters;
    return { part, size: new Vector3(width, height, depth) };
  });
  const local = new Matrix4();
  return {
    batch,
    update(inverse: Matrix4) {
      placements.forEach(({ part, size }, index) => {
        local.multiplyMatrices(inverse, part.matrixWorld);
        batch.setMatrixAt(index, local.scale(size));
      });
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
    },
  };
}

export function batchZombieCostume(root: Group) {
  const flashing: CostumePart[] = [];
  const regular: CostumePart[] = [];
  root.traverse((part) => {
    if (!(part instanceof Mesh && part.geometry instanceof BoxGeometry && part.material instanceof MeshStandardMaterial)) return;
    const parent = part.parent?.name;
    const list = parent === 'mixamorigSpine1' || parent === 'mixamorigHead' ? flashing : regular;
    list.push(part);
  });
  const body = instanceParts(root, regular);
  const torso = instanceParts(root, flashing);
  const inverse = new Matrix4();
  return {
    hitMaterial: torso.batch.material,
    update() {
      root.updateMatrixWorld(true);
      inverse.copy(root.matrixWorld).invert();
      body.update(inverse);
      torso.update(inverse);
    },
    dispose() {
      body.batch.dispose();
      torso.batch.dispose();
    },
  };
}
