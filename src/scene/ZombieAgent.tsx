import { useFrame } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, useBeforePhysicsStep } from '@react-three/rapier';
import type { RapierCollider, RapierRigidBody } from '@react-three/rapier';
import { useEffect, useRef, useState } from 'react';
import { MathUtils, Mesh, MeshStandardMaterial } from 'three';
import { COLLISION, KNEE_STAGGER } from '../config/combat';
import { ZOMBIES } from '../config/zombies';
import type { ZombieId } from '../config/zombies';
import { runtimeState } from '../engine/runtimeState';
import { ZOMBIE_TIMING } from '../engine/zombieCombat';
import type { ZombieRuntime } from '../engine/zombieCombat';
import { useGameStore } from '../store/useGameStore';
import { syncZombieCollider } from './zombieActions';
import { attachZombieHitZones, createWhiteboxZombieRig } from './zombieRig';

function createRig(id: ZombieId) {
  const root = createWhiteboxZombieRig(ZOMBIES[id].isSupervisor);
  root.name = id;
  attachZombieHitZones(root, id);
  const bone = (name: string) => root.getObjectByName(`mixamorig${name}`);
  const rig = {
    root, hips: bone('Hips'), spine: bone('Spine1'), head: bone('Head'),
    leftLeg: bone('LeftLeg'), rightLeg: bone('RightLeg'), leftShin: bone('LeftShin'), rightShin: bone('RightShin'),
    leftArm: bone('LeftArm'), rightArm: bone('RightArm'),
    hitMaterials: [] as MeshStandardMaterial[], damagePulse: 0, flashUntilMs: 0,
  };
  for (const mesh of [...(rig.spine?.children ?? []), ...(rig.head?.children ?? [])]) {
    if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) continue;
    mesh.material.emissive.set('#8b1b22');
    mesh.material.emissiveIntensity = 0;
    rig.hitMaterials.push(mesh.material);
  }
  root.position.set(...ZOMBIES[id].position);
  root.visible = runtimeState.zombies[id].spawned;
  return rig;
}

function updateDamageFlash(rig: ReturnType<typeof createRig>, zombie: ZombieRuntime, fresh: boolean): void {
  const hitFlashMs = 110;
  if (fresh) {
    rig.damagePulse = zombie.damagePulse;
    rig.flashUntilMs = 0;
    for (const material of rig.hitMaterials) material.emissiveIntensity = 0;
    return;
  }
  if (!rig.flashUntilMs && rig.damagePulse === zombie.damagePulse) return;
  const nowMs = performance.now();
  if (rig.damagePulse !== zombie.damagePulse) {
    rig.damagePulse = zombie.damagePulse;
    rig.flashUntilMs = nowMs + hitFlashMs;
  }
  const remaining = Math.max(0, (rig.flashUntilMs - nowMs) / hitFlashMs);
  if (remaining === 0) rig.flashUntilMs = 0;
  for (const material of rig.hitMaterials) material.emissiveIntensity = 1.8 * remaining;
}

function poseFor(zombie: ZombieRuntime) {
  const { state, stateRemaining, gaitPhase, needsRise } = zombie;
  if (needsRise && state === 'HIT_STAGGER') {
    return { height: 0.23, lean: 1.34, sway: 0.22, bow: 0.35, stride: 0.48, reach: -0.48 };
  }
  const step = Math.sin(gaitPhase);
  switch (state) {
    case 'PLAY_DEAD': return { height: 0.22, lean: 1.38, sway: -0.22, bow: 0.29, stride: 0.58, reach: -0.34 };
    case 'RISING': {
      const down = stateRemaining / ZOMBIE_TIMING.rise;
      return { height: 0.83 - 0.61 * down, lean: 1.38 * down, sway: -0.22 * down, bow: 0.29 * down, stride: 0.58 * down, reach: -0.58 };
    }
    case 'CHASE': return { height: 0.83 + 0.035 * Math.abs(step), lean: 0.12, sway: step * 0.15, bow: 0.07, stride: step * 0.43, reach: -1.21 };
    case 'KNEEL': {
      const drop = Math.min(1, (KNEE_STAGGER.durationSec - stateRemaining) / 0.2);
      return { height: 0.83 - 0.42 * drop, lean: 0.23 * drop, sway: 0.11 * drop, bow: 0.44 * drop, stride: 1.20 * drop, reach: -0.32 };
    }
    case 'HIT_STAGGER': return { height: 0.82, lean: -0.41 * Math.min(1, stateRemaining * 3), sway: 0.2, bow: -0.16, stride: -0.22, reach: -0.58 };
    case 'ATTACK': {
      const progress = 1 - stateRemaining / ZOMBIE_TIMING.windup;
      return { height: 0.83, lean: -0.2 + 0.75 * progress, sway: 0.07, bow: 0.1, stride: -0.25, reach: -1.25 - 0.64 * progress };
    }
    case 'DEAD': return { height: 0.19, lean: -Math.PI / 2, sway: 0, bow: 0.22, stride: 0.11, reach: -0.14 };
    default: return { height: 0.83, lean: 0.08, sway: 0, bow: 0.08, stride: 0, reach: -0.16 };
  }
}

function updateRig(rig: ReturnType<typeof createRig>, zombie: ZombieRuntime, blend: number): void {
  const { root, hips, spine, head, leftLeg, rightLeg, leftShin, rightShin, leftArm, rightArm } = rig;
  const { x, y, z } = zombie.position;
  root.visible = zombie.spawned;
  root.position.set(x, y, z);
  root.rotation.y = zombie.yaw;
  const { height, lean, sway, bow, stride, reach } = poseFor(zombie);
  if (hips) {
    hips.position.y = MathUtils.lerp(hips.position.y, height, blend);
    hips.rotation.x = MathUtils.lerp(hips.rotation.x, lean, blend);
  }
  if (spine) spine.rotation.z = MathUtils.lerp(spine.rotation.z, sway, blend);
  if (head) head.rotation.x = MathUtils.lerp(head.rotation.x, bow, blend);
  const kneel = zombie.state === 'KNEEL' ? stride / 1.2 : 0;
  if (leftLeg) leftLeg.rotation.x = MathUtils.lerp(leftLeg.rotation.x, stride - 2.6 * kneel, blend);
  if (rightLeg) rightLeg.rotation.x = MathUtils.lerp(rightLeg.rotation.x, -stride * 0.7 + 1.1 * kneel, blend);
  if (leftShin) leftShin.rotation.x = MathUtils.lerp(leftShin.rotation.x, 1.46 * kneel, blend);
  if (rightShin) rightShin.rotation.x = MathUtils.lerp(rightShin.rotation.x, 1.25 * kneel, blend);
  if (leftArm) leftArm.rotation.x = MathUtils.lerp(leftArm.rotation.x, reach, blend);
  if (rightArm) rightArm.rotation.x = MathUtils.lerp(rightArm.rotation.x, reach + sway, blend);
}

export function ZombieAgent({ id }: { id: ZombieId }) {
  const [rig] = useState(() => createRig(id));
  const previous = useRef<ZombieRuntime>(null);
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const lastColliderZombie = useRef<ZombieRuntime>(null);
  const [x, , z] = ZOMBIES[id].position;

  useEffect(() => () => rig.root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    if (!Array.isArray(object.material)) object.material.dispose();
  }), [rig]);

  useBeforePhysicsStep(() => {
    const zombie = runtimeState.zombies[id];
    const rigidBody = body.current;
    const shape = collider.current;
    if (!rigidBody || !shape) return;
    syncZombieCollider(shape, zombie);
    const position = { x: zombie.position.x, y: zombie.position.y + 0.82, z: zombie.position.z };
    if (lastColliderZombie.current !== zombie) rigidBody.setTranslation(position, true);
    lastColliderZombie.current = zombie;
    rigidBody.setNextKinematicTranslation(position);
  });

  useFrame((_, delta) => {
    const zombie = runtimeState.zombies[id];
    const fresh = previous.current !== zombie;
    updateDamageFlash(rig, zombie, fresh);
    if (!fresh && useGameStore.getState().mode !== 'PLAYING') return;
    previous.current = zombie;
    updateRig(rig, zombie, fresh ? 1 : 1 - Math.exp(-20 * delta));
  }, -1);

  return (
    <>
      <primitive object={rig.root} />
      <RigidBody type="kinematicPosition" position={[x, 0.82, z]} colliders={false}>
        <CapsuleCollider ref={collider} args={[0.4, COLLISION.zombieRadius]} friction={0} />
      </RigidBody>
    </>
  );
}
