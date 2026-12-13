import { ASSET_URLS } from '../config/assetUrls';
import { useEffect, useImperativeHandle, useLayoutEffect, useState } from 'react';
import type { Ref } from 'react';
import { BoxGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { BufferGeometry, MeshStandardMaterialParameters, Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createWeaponInstance } from './characterAssetLoader';
import { useOptionalGlb } from './useOptionalGlb';
import type { WeaponId } from '../config/combat';
import type { Vec3 } from '../config/level';
import { shoveAnimationProgress } from '../engine/combatFxPool';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';

const steel = { color: '#424c50', metalness: 0.62, roughness: 0.37 };
const charcoal = { color: '#292e32', metalness: 0.58, roughness: 0.46 };
const walnut = { color: '#78502f', roughness: 0.77 };
const rubber = { color: '#202429', roughness: 0.86 };

function block(size: Vec3, position: Vec3, pitch = 0): BoxGeometry {
  return new BoxGeometry(...size).rotateX(pitch).translate(...position);
}

function tube(radius: number, length: number, position: Vec3, openEnded = false): CylinderGeometry {
  return new CylinderGeometry(radius, radius, length, 12, 1, openEnded).rotateX(Math.PI / 2).translate(...position);
}

function addParts(parent: Group, finish: MeshStandardMaterialParameters, parts: BufferGeometry[]): void {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error('武器几何的顶点属性必须一致，检查套筒、枪管与握把组件');
  const mesh = new Mesh(geometry, new MeshStandardMaterial(finish));
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function attachMuzzle(group: Group, position: Vec3) {
  const muzzle = new Group();
  muzzle.name = 'muzzle';
  muzzle.position.set(...position);
  group.add(muzzle);
  return { group, muzzle };
}

function createPistol() {
  const group = new Group();
  group.name = 'wpn_pistol';
  addParts(group, charcoal, [
    block([0.056, 0.048, 0.235], [0, 0.085, -0.09]),
    block([0.049, 0.026, 0.194], [0, 0.05, -0.071]),
    block([0.038, 0.018, 0.068], [0, -0.020, -0.059]),
    block([0.038, 0.054, 0.014], [0, 0.006, -0.089], 0.23),
  ]);
  addParts(group, steel, [
    tube(0.015, 0.035, [0, 0.087, -0.201], true),
    block([0.030, 0.008, 0.052], [0, 0.111, -0.069]),
    block([0.053, 0.012, 0.020], [0, 0.111, 0.007]),
    ...[-0.030, -0.043, -0.056].map((z) => block([0.057, 0.026, 0.005], [0, 0.08, z], -0.22)),
  ]);
  addParts(group, rubber, [block([0.049, 0.111, 0.061], [0, -0.008, 0.003], -0.24)]);
  addParts(group, { color: '#a5e4b4', emissive: '#6dd992', emissiveIntensity: 1.2 }, [
    block([0.009, 0.009, 0.005], [-0.017, 0.118, 0.018]),
    block([0.009, 0.009, 0.005], [0.017, 0.118, 0.018]),
    block([0.008, 0.012, 0.010], [0, 0.114, -0.185]),
  ]);
  return attachMuzzle(group, [0, 0.087, -0.226]);
}

function createShotgun() {
  const group = new Group();
  group.name = 'wpn_shotgun';
  addParts(group, steel, [
    block([0.078, 0.073, 0.177], [0, 0.064, -0.069]),
    tube(0.023, 0.40, [0, 0.092, -0.345], true),
    tube(0.019, 0.32, [0, 0.050, -0.301]),
    block([0.024, 0.032, 0.021], [0.046, 0.073, -0.045]),
  ]);
  addParts(group, walnut, [
    block([0.068, 0.055, 0.169], [0, 0.044, -0.28]),
    block([0.052, 0.121, 0.068], [0, -0.013, 0.014], -0.44),
  ]);
  addParts(group, { color: '#4d3424', roughness: 0.81 }, [-0.343, -0.318, -0.293, -0.268, -0.243]
    .map((z) => block([0.069, 0.040, 0.007], [0, 0.042, z])));
  addParts(group, charcoal, [
    block([0.038, 0.017, 0.071], [0, -0.027, -0.067]),
    block([0.038, 0.058, 0.016], [0, 0, -0.100], 0.26),
    block([0.012, 0.015, 0.037], [0, 0.119, -0.514]),
    tube(0.026, 0.018, [0, 0.092, -0.536], true),
  ]);
  return attachMuzzle(group, [0, 0.092, -0.554]);
}

function createRig() {
  const shoulder = new Group();
  shoulder.name = 'right-shoulder';
  const arm = new Group();
  const hand = new Group();
  arm.rotation.x = -0.56;
  hand.position.set(0.023, -0.067, -0.446);
  shoulder.position.set(0.279, 0.375, 0.027);
  shoulder.add(arm);
  arm.add(hand);
  addParts(arm, { color: '#324950', roughness: 0.88 }, [
    block([0.168, 0.155, 0.243], [0.013, -0.075, -0.094], -0.61),
    block([0.137, 0.114, 0.238], [0.022, -0.106, -0.295], 0.29),
  ]);
  addParts(arm, { color: '#252f32', roughness: 0.93 }, [
    block([0.144, 0.122, 0.086], [0.018, -0.132, -0.186]),
    block([0.117, 0.109, 0.09], [0.023, -0.067, -0.421], 0.21),
  ]);
  const weapons: Record<WeaponId, { group: Object3D; muzzle: Object3D }> = {
    wpn_pistol: createPistol(), wpn_shotgun: createShotgun(),
  };
  weapons.wpn_shotgun.group.visible = false;
  hand.add(weapons.wpn_pistol.group, weapons.wpn_shotgun.group);
  return { shoulder, arm, hand, weapons, aim: 0, worldMuzzle: new Vector3() };
}

function updateRig(rig: ReturnType<typeof createRig>, delta: number): void {
  const { isAiming, pitch, weaponKick, shoveAnimRemaining, muzzlePosition } = runtimeState;
  const { equippedWeapon } = useGameStore.getState();
  const { arm, hand, weapons, worldMuzzle } = rig;
  rig.aim = MathUtils.damp(rig.aim, Number(isAiming), 16, delta);
  const progress = shoveAnimationProgress(shoveAnimRemaining);
  const shove = progress < 1 ? Math.sin(Math.PI * progress) : 0;
  arm.rotation.x = MathUtils.lerp(-0.56, pitch + 0.04, rig.aim) + 0.19 * weaponKick + 0.16 * shove;
  arm.rotation.y = -0.04 * rig.aim + shove * (0.80 - 1.6 * progress);
  arm.rotation.z = -0.08 * (1 - rig.aim) - 0.29 * shove;
  arm.position.z = 0.09 * weaponKick - 0.22 * shove;
  hand.rotation.x = (hand.parent === arm ? 0.21 * (1 - rig.aim) : 0) + 0.14 * weaponKick;
  weapons.wpn_pistol.group.visible = equippedWeapon === 'wpn_pistol';
  weapons.wpn_shotgun.group.visible = equippedWeapon === 'wpn_shotgun';
  weapons[equippedWeapon].muzzle.getWorldPosition(worldMuzzle);
  Object.assign(muzzlePosition, worldMuzzle);
}

export interface WeaponRigHandle {
  update(delta: number): void;
}

type Rig = ReturnType<typeof createRig>;

function useWeaponModel(rig: Rig, id: WeaponId, url: unknown): void {
  const model = useOptionalGlb(url, createWeaponInstance);
  useLayoutEffect(() => {
    if (!model) return;
    const fallback = rig.weapons[id];
    fallback.group.removeFromParent();
    model.group.visible = fallback.group.visible;
    rig.hand.add(model.group);
    rig.weapons[id] = model;
    return () => {
      model.group.removeFromParent();
      fallback.group.visible = model.group.visible;
      rig.hand.add(fallback.group);
      rig.weapons[id] = fallback;
    };
  }, [rig, id, model]);
}

function bindHand({ arm, hand }: Rig, anchor: Object3D): () => void {
  const position = hand.position.clone();
  const scale = anchor.getWorldScale(new Vector3());
  if (scale.x && scale.y && scale.z) hand.scale.set(1, 1, 1).divide(scale);
  hand.position.set(0, 0, 0);
  anchor.add(hand);
  return () => {
    arm.add(hand);
    hand.position.copy(position);
    hand.scale.setScalar(1);
  };
}

export function WeaponRig({ ref, handAnchor, externalPlayer }: {
  ref: Ref<WeaponRigHandle>; handAnchor?: Object3D; externalPlayer: boolean;
}) {
  const [rig] = useState(createRig);
  useWeaponModel(rig, 'wpn_pistol', ASSET_URLS.pistol);
  useWeaponModel(rig, 'wpn_shotgun', ASSET_URLS.shotgun);
  useLayoutEffect(() => {
    for (const child of rig.arm.children) {
      if (child instanceof Mesh) child.visible = !externalPlayer;
    }
    if (handAnchor) return bindHand(rig, handAnchor);
  }, [rig, handAnchor, externalPlayer]);
  useImperativeHandle(ref, () => ({ update: (delta) => updateRig(rig, delta) }), [rig]);
  useEffect(() => () => rig.shoulder.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    if (!Array.isArray(object.material)) object.material.dispose();
  }), [rig]);
  return <primitive object={rig.shoulder} />;
}
