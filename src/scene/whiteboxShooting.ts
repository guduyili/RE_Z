import type { RootState } from '@react-three/fiber';
import { Mesh, Raycaster, Vector2 } from 'three';
import type { Intersection, Object3D } from 'three';
import { audioManager } from '../audio/AudioManager';
import { KNEE_STAGGER, WEAPONS } from '../config/combat';
import type { HitZone, WeaponId } from '../config/combat';
import { SHOT_SURFACES_NAME } from '../config/level';
import { ZOMBIES, ZOMBIE_IDS } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { runtimeState } from '../engine/runtimeState';
import { applyZombieDamage, computeShotImpact } from '../engine/zombieCombat';
import type { ShotImpact } from '../engine/zombieCombat';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { evaluateCurrentDifficulty } from './whiteboxLoot';
import { publishZombieHit } from './zombieActions';
import { ZOMBIE_SHOT_SURFACES } from './zombieRig';

export type ShotScene = Pick<RootState, 'camera' | 'scene' | 'size'>;

export function createShotRay() {
  return { raycaster: new Raycaster(), ndc: new Vector2(), intersections: [] as Intersection[] };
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

function castPellets(
  { raycaster, ndc, intersections }: ReturnType<typeof createShotRay>,
  { camera, scene, size }: ShotScene,
  weapon: WeaponId,
  spread: number,
): Intersection[] {
  if (size.width <= 0 || size.height <= 0) return [];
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
    if (hit) hits.push(hit);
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

export function fireWhiteboxShot(
  ray: ReturnType<typeof createShotRay>, state: ShotScene,
  aim = { focused: runtimeState.isFocused, spread: runtimeState.crosshairRadiusPx },
): void {
  if (runtimeState.fireCooldownRemaining > 0 || runtimeState.reloadCooldownRemaining > 0) return;
  if (!useInventoryStore.getState().consumeShotFromEquipped()) {
    audioManager.playSfx('dryFire');
    return;
  }

  const { equippedWeapon, recordShot } = useGameStore.getState();
  runtimeState.fireCooldownRemaining = WEAPONS[equippedWeapon].fireIntervalSec;
  audioManager.playSfx(equippedWeapon === 'wpn_pistol' ? 'pistolShot' : 'shotgunBlast');
  const hits = castPellets(ray, state, equippedWeapon, aim.spread);
  const target = hits.find(({ object }) => shotHitZone(object));
  if (target) applyPelletHits(hits, equippedWeapon, aim.focused);
  const hit = target ?? hits[0];
  if (hit) {
    const { x, y, z } = hit.point;
    runtimeState.lastHitMarker = { x, y, z, atMs: performance.now(), hitZone: shotHitZone(hit.object) };
  } else {
    runtimeState.lastHitMarker = null;
  }
  recordShot(target !== undefined);
}
