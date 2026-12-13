import type { RootState } from '@react-three/fiber';
import { Matrix3, Mesh, Raycaster, Vector2, Vector3 } from 'three';
import type { Intersection, Object3D } from 'three';
import { audioManager } from '../audio/AudioManager';
import { KNEE_STAGGER, WEAPONS } from '../config/combat';
import type { HitZone, WeaponId } from '../config/combat';
import { SHOT_SURFACES_NAME } from '../config/level';
import { ZOMBIES, ZOMBIE_IDS } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { applyShotRecoil, spawnBulletDecal, spawnImpactBurst, spawnShellCasing } from '../engine/combatFxPool';
import type { BulletDecal } from '../engine/combatFxPool';
import { runtimeState } from '../engine/runtimeState';
import { applyZombieDamage, computeShotImpact } from '../engine/zombieCombat';
import type { ShotImpact } from '../engine/zombieCombat';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { evaluateCurrentDifficulty } from './whiteboxLoot';
import { publishZombieHit } from './zombieActions';
import { ZOMBIE_SHOT_SURFACES } from './zombieRig';

export type ShotScene = Pick<RootState, 'camera' | 'scene' | 'size'>;

const decalSurfaces = new WeakMap<BulletDecal, Object3D>();

export function createShotRay() {
  return {
    raycaster: new Raycaster(), ndc: new Vector2(), intersections: [] as Intersection[],
    normal: new Vector3(), normalMatrix: new Matrix3(), tracerEnd: new Vector3(),
  };
}

export function isDecalSurfaceAttached(decal: BulletDecal, scene: ShotScene['scene']): boolean {
  const owner = decalSurfaces.get(decal);
  if (!owner) return true;
  let surface: Object3D | null = owner;
  while (surface) {
    if (surface.userData.doorMoved === true) return false;
    if (surface === scene) return true;
    surface = surface.parent;
  }
  return false;
}

export function shotHitZone(object: Object3D): HitZone | null {
  const { isShootableTarget, hitZone } = object.userData;
  if (isShootableTarget !== true) return null;
  return hitZone === 'head' || hitZone === 'torso' || hitZone === 'legs' ? hitZone : null;
}

function collectShotMeshes(scene: ShotScene['scene']): Mesh[] {
  const group = scene.getObjectByName(ZOMBIE_SHOT_SURFACES);
  if (!group) return [];
  const hitMeshes: Mesh[] = [];
  for (const id of ZOMBIE_IDS) {
    const { spawned, hp } = runtimeState.zombies[id];
    if (!spawned || hp <= 0) continue;
    const zombieRoot = group.getObjectByName(id);
    if (!zombieRoot) continue;
    zombieRoot.updateMatrixWorld(true);
    zombieRoot.traverse((object) => {
      if (object instanceof Mesh && shotHitZone(object)) hitMeshes.push(object);
    });
  }
  return hitMeshes;
}

function recordTracer(ray: ReturnType<typeof createShotRay>, pellet: number, hit: Intersection | undefined, nowMs: number): void {
  const tracer = runtimeState.tracers[pellet];
  if (!tracer) return;
  const endpoint = hit?.point ?? ray.raycaster.ray.at(22, ray.tracerEnd);
  Object.assign(tracer.start, runtimeState.muzzlePosition);
  Object.assign(tracer.end, endpoint);
  tracer.atMs = nowMs;
  tracer.durationMs = 55;
}

function recordImpact(ray: ReturnType<typeof createShotRay>, hit: Intersection, weaponId: WeaponId, nowMs: number): void {
  const { face, point, object } = hit;
  const { normal, normalMatrix, raycaster } = ray;
  if (face) normal.copy(face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(object.matrixWorld));
  if (!face || normal.lengthSq() === 0) normal.copy(raycaster.ray.direction).negate();
  const blood = shotHitZone(object) !== null;
  if (!blood) {
    const decal = spawnBulletDecal(runtimeState.bulletDecals, { point, normal, weaponId, nowMs });
    if (decal) decalSurfaces.set(decal, object);
  }
  spawnImpactBurst(runtimeState.impactParticles, {
    point, normal, nowMs, kind: blood ? 'blood' : 'spark', count: blood ? 8 : 5,
  });
}

function castPellets(
  ray: ReturnType<typeof createShotRay>,
  { camera, scene, size }: ShotScene,
  weapon: WeaponId,
  spread: number,
  nowMs: number,
): Intersection[] {
  if (size.width <= 0 || size.height <= 0) return [];
  const { raycaster, ndc, intersections } = ray;
  const surfaces = scene.getObjectByName(SHOT_SURFACES_NAME);
  const hitMeshes = collectShotMeshes(scene);
  surfaces?.updateWorldMatrix(true, true);
  camera.updateMatrixWorld(true);
  const hits: Intersection[] = [];
  for (let pellet = 0; pellet < WEAPONS[weapon].pellets; pellet++) {
    const radius = spread * Math.sqrt(Math.random());
    const angle = Math.random() * Math.PI * 2;
    ndc.set(Math.cos(angle) * radius * 2 / size.width, Math.sin(angle) * radius * 2 / size.height);
    raycaster.setFromCamera(ndc, camera);
    intersections.length = 0;
    raycaster.intersectObjects(hitMeshes, false, intersections);
    if (surfaces) raycaster.intersectObject(surfaces, true, intersections);
    const hit = intersections[0];
    recordTracer(ray, pellet, hit, nowMs);
    if (hit) {
      recordImpact(ray, hit, weapon, nowMs);
      hits.push(hit);
    }
  }
  return hits;
}

function applyPelletHits(hits: readonly Intersection[], weaponId: WeaponId, isFocused: boolean): void {
  const daAssisted = evaluateCurrentDifficulty().kneeStaggerThreshold < KNEE_STAGGER.threshold;
  const { zombies, playerPosition } = runtimeState;
  const impacts = new Map<ZombieId, ShotImpact[]>();
  for (const { object } of hits) {
    const hitZone = shotHitZone(object);
    const id = ZOMBIE_IDS.find((key) => key === object.userData.zombieId);
    if (!hitZone || !id) continue;
    const { position } = zombies[id];
    const distanceMeters = Math.hypot(position.x - playerPosition.x, position.z - playerPosition.z);
    const hit = computeShotImpact({
      weaponId, hitZone, isFocused, distanceMeters, daAssisted, isSupervisor: ZOMBIES[id].isSupervisor, pelletsHit: 1,
    });
    const group = impacts.get(id);
    if (group) group.push(hit);
    else impacts.set(id, [hit]);
  }
  for (const [id, zombieImpacts] of impacts) {
    const zombie = zombies[id];
    applyZombieDamage(zombie, zombieImpacts);
    publishZombieHit(zombie);
  }
}

function playEmptyMagazine(nowMs: number): void {
  audioManager.playSfx('dryFire');
  if (nowMs - runtimeState.lastEmptyToastMs < 2500) return;
  runtimeState.lastEmptyToastMs = nowMs;
  useGameStore.getState().showToast('弹匣已空，按 R 装填');
}

function recordHitMarker(hit: Intersection | undefined, nowMs: number): void {
  if (!hit) {
    runtimeState.lastHitMarker = null;
    return;
  }
  const { x, y, z } = hit.point;
  runtimeState.lastHitMarker = { x, y, z, atMs: nowMs, hitZone: shotHitZone(hit.object) };
}

export function fireWhiteboxShot(
  ray: ReturnType<typeof createShotRay>, state: ShotScene,
  aim = { focused: runtimeState.isFocused, spread: runtimeState.crosshairRadiusPx },
): void {
  if (runtimeState.fireCooldownRemaining > 0 || runtimeState.reloadCooldownRemaining > 0) return;
  const nowMs = performance.now();
  if (!useInventoryStore.getState().consumeShotFromEquipped()) return playEmptyMagazine(nowMs);

  const { equippedWeapon, recordShot } = useGameStore.getState();
  const pistol = equippedWeapon === 'wpn_pistol';
  spawnShellCasing(runtimeState.shellCasings, runtimeState.muzzlePosition, runtimeState.yaw, equippedWeapon);
  runtimeState.fireCooldownRemaining = WEAPONS[equippedWeapon].fireIntervalSec;
  audioManager.playSfx(pistol ? 'pistolShot' : 'shotgunBlast');
  Object.assign(runtimeState.muzzleFlash, {
    active: true, atMs: nowMs, durationMs: pistol ? 65 : 90, scale: pistol ? 0.28 : 0.47, roll: Math.random() * Math.PI,
  });
  for (const tracer of runtimeState.tracers) tracer.durationMs = 0;
  applyShotRecoil(runtimeState, equippedWeapon);
  const hits = castPellets(ray, state, equippedWeapon, aim.spread, nowMs);
  const target = hits.find(({ object }) => shotHitZone(object));
  if (target) applyPelletHits(hits, equippedWeapon, aim.focused);
  recordHitMarker(target ?? hits[0], nowMs);
  recordShot(target !== undefined);
}
