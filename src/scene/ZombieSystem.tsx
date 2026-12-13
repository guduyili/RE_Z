import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { useEffect, useRef } from 'react';
import { audioManager } from '../audio/AudioManager';
import { mapZombies, ZOMBIE_IDS } from '../config/zombies';
import { escapeGrapple, stepGrapple, triggerGrapple } from '../engine/immersion';
import { runtimeState } from '../engine/runtimeState';
import type { Position } from '../engine/runtimeState';
import { isPositionInSafeRoom, stepZombieAI } from '../engine/zombieAI';
import type { ZombieRuntime } from '../engine/zombieCombat';
import { useGameStore } from '../store/useGameStore';
import { importedNavigation, type ParsedBlenderLevel } from './levelParser';
import { ZombieAgent } from './ZombieAgent';
import { hasZombieLineOfSight } from './zombieActions';
import { ZOMBIE_SHOT_SURFACES } from './zombieRig';

type NavigationFactory = typeof import('../engine/navmesh').createZombieNavMesh;
type Navigation = Awaited<ReturnType<NavigationFactory>>;

interface CachedPath {
  points: Position[];
  remaining: number;
  damagePulse: number;
}

function updatePath(
  cache: CachedPath, navigation: Navigation | null, zombie: ZombieRuntime, player: Position, delta: number,
): Position[] {
  cache.remaining -= delta;
  if (cache.remaining > 0 && cache.damagePulse === zombie.damagePulse) return cache.points;
  cache.damagePulse = zombie.damagePulse;
  cache.remaining = 0.25;
  cache.points = navigation?.computePath(zombie.position, player) ?? [];
  const first = cache.points[0];
  if (first && Math.hypot(first.x - zombie.position.x, first.z - zombie.position.z) < 0.08) cache.points.shift();
  return cache.points;
}

function useNavigation(level?: ParsedBlenderLevel, enabled = true) {
  const navigation = useRef<Navigation>(null);
  useEffect(() => {
    if (!enabled) return;
    if (level && level.walkableMeshes.length === 0) return;
    let active = true;
    let allocated: Navigation | undefined;
    void import('../engine/navmesh').then(({ createZombieNavMesh }) =>
      active ? createZombieNavMesh(level && importedNavigation(level)) : undefined,
    )
      .then((result) => {
        if (!result) return;
        if (!active) result.dispose();
        else {
          allocated = result;
          navigation.current = result;
        }
      }).catch((error: unknown) => { if (active) console.error('丧尸寻路初始化失败', error); });
    return () => {
      active = false;
      navigation.current = null;
      allocated?.dispose();
    };
  }, [level, enabled]);
  return navigation;
}

function hurtPlayer(damage: number): boolean {
  useGameStore.getState().applyDamage(damage);
  audioManager.playSfx('playerHurt');
  const alive = useGameStore.getState().hp > 0;
  if (!alive) escapeGrapple(runtimeState.grapple);
  return alive;
}

function advanceGrapple(delta: number): boolean {
  const { grapple, zombies } = runtimeState;
  if (!grapple.active) return true;
  if (grapple.zombieId && zombies[grapple.zombieId].hp <= 0) {
    escapeGrapple(grapple);
    return true;
  }
  const { finished, biteDamage } = stepGrapple(grapple, delta);
  return !finished || hurtPlayer(biteDamage);
}

function syncWake(zombie: ZombieRuntime, previous: ZombieRuntime['state']): void {
  const game = useGameStore.getState();
  if (!game.zombies[zombie.id].awake && zombie.awake) game.syncZombieSnapshot(zombie.id, { awake: true });
  if (zombie.state === 'CHASE' && (previous === 'IDLE' || previous === 'RISING')) {
    audioManager.playZombieGroan(zombie.position);
  }
}

function stepAgent(
  zombie: ZombieRuntime, cache: CachedPath, delta: number, navigation: Navigation | null,
  physics: ReturnType<typeof useRapier>, inSafeRoom: boolean,
): number {
  const game = useGameStore.getState();
  const { playerPosition } = runtimeState;
  if (!zombie.spawned || zombie.hp <= 0) return 0;
  const { state: previous, position } = zombie;
  const distance = Math.hypot(position.x - playerPosition.x, position.z - playerPosition.z);
  const hasLineOfSight = !inSafeRoom && distance <= 1.15 && hasZombieLineOfSight(physics, position, playerPosition);
  const chasing = previous === 'CHASE' && !inSafeRoom;
  if (!chasing) cache.remaining = 0;
  const path = chasing ? updatePath(cache, navigation, zombie, playerPosition, delta) : [];
  const damage = stepZombieAI(zombie, { delta, playerPosition, flags: game.flags, path, hasLineOfSight });
  syncWake(zombie, previous);
  return damage;
}

export function ZombieSystem({ level, navReady = true }: { level?: ParsedBlenderLevel; navReady?: boolean }) {
  const navigation = useNavigation(level, navReady);
  const physics = useRapier();
  const caches = useRef(mapZombies<CachedPath>(() => ({ points: [], remaining: 0, damagePulse: -1 })));
  const reset = useRef(-1);
  const previousNavigation = useRef<Navigation>(null);

  useFrame((_, frameDelta) => {
    const game = useGameStore.getState();
    const doorsChanged = navigation.current?.syncDoors(game.flags);
    if (doorsChanged || previousNavigation.current !== navigation.current || reset.current !== runtimeState.resetCount) {
      previousNavigation.current = navigation.current;
      reset.current = runtimeState.resetCount;
      for (const cache of Object.values(caches.current)) cache.remaining = 0;
    }
    if (game.mode !== 'PLAYING') return;
    const delta = Math.min(frameDelta, 0.1);
    if (!advanceGrapple(delta)) return;
    const { playerPosition, zombies } = runtimeState;
    const inSafeRoom = isPositionInSafeRoom(playerPosition.x, playerPosition.z);
    for (const id of ZOMBIE_IDS) {
      const zombie = zombies[id];
      const damage = stepAgent(zombie, caches.current[id], delta, navigation.current, physics, inSafeRoom);
      if (damage <= 0) continue;
      if (!hurtPlayer(damage)) break;
      triggerGrapple(runtimeState.grapple, zombie.id);
    }
  }, -2);

  return <group name={ZOMBIE_SHOT_SURFACES}>{ZOMBIE_IDS.map((id) => <ZombieAgent key={id} id={id} />)}</group>;
}
