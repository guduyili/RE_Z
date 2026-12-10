import type { RootState } from '@react-three/fiber';
import { Raycaster, Vector2 } from 'three';
import type { Intersection } from 'three';
import { audioManager } from '../audio/AudioManager';
import { WEAPONS } from '../config/combat';
import type { HitZone, WeaponId } from '../config/combat';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { SHOT_SURFACES_NAME } from '../config/level';

export function createShotRay() {
  return { raycaster: new Raycaster(), ndc: new Vector2(), intersections: [] as Intersection[] };
}

function hitZoneOf(hit: Intersection): HitZone | null {
  const { isShootableTarget, hitZone } = hit.object.userData;
  if (isShootableTarget !== true) return null;
  if (hitZone === 'head' || hitZone === 'torso' || hitZone === 'legs') return hitZone;
  return null;
}

function castPellets(
  { raycaster, ndc, intersections }: ReturnType<typeof createShotRay>,
  { camera, scene, size }: Pick<RootState, 'camera' | 'scene' | 'size'>,
  weapon: WeaponId,
): { surface: Intersection | null; target: Intersection | null } {
  const surfaces = scene.getObjectByName(SHOT_SURFACES_NAME);
  let surface: Intersection | null = null;
  let target: Intersection | null = null;
  if (!surfaces || size.width <= 0 || size.height <= 0) return { surface, target };
  surfaces.updateWorldMatrix(true, true);
  for (let pellet = 0; pellet < WEAPONS[weapon].pellets; pellet++) {
    const radius = runtimeState.crosshairRadiusPx * Math.sqrt(Math.random());
    const angle = Math.random() * Math.PI * 2;
    ndc.set(Math.cos(angle) * radius * 2 / size.width, Math.sin(angle) * radius * 2 / size.height);
    raycaster.setFromCamera(ndc, camera);
    intersections.length = 0;
    raycaster.intersectObject(surfaces, true, intersections);
    const hit = intersections[0];
    if (!hit) continue;
    surface ??= hit;
    if (hitZoneOf(hit)) target ??= hit;
  }
  return { surface, target };
}

export function fireWhiteboxShot(
  ray: ReturnType<typeof createShotRay>, state: Pick<RootState, 'camera' | 'scene' | 'size'>,
): void {
  if (runtimeState.fireCooldownRemaining > 0 || runtimeState.reloadCooldownRemaining > 0) return;
  if (!useInventoryStore.getState().consumeShotFromEquipped()) {
    audioManager.playSfx('dryFire');
    return;
  }

  const { equippedWeapon, recordShot } = useGameStore.getState();
  runtimeState.fireCooldownRemaining = WEAPONS[equippedWeapon].fireIntervalSec;
  audioManager.playSfx(equippedWeapon === 'wpn_pistol' ? 'pistolShot' : 'shotgunBlast');
  const { surface, target } = castPellets(ray, state, equippedWeapon);
  const hit = target ?? surface;
  if (hit) {
    const { x, y, z } = hit.point;
    runtimeState.lastHitMarker = { x, y, z, atMs: performance.now(), hitZone: hitZoneOf(hit) };
  } else {
    runtimeState.lastHitMarker = null;
  }
  recordShot(target !== null);
}
