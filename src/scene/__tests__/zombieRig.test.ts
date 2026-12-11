import { Box3, Bone, BoxGeometry, Group, MeshBasicMaterial, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { attachZombieHitZones, cloneSkinnedZombie, createWhiteboxZombieRig } from '../zombieRig';

describe('丧尸骨骼与受击盒', () => {
  it('各实例蒙皮骨骼独立并关闭视锥剔除', () => {
    const source = new SkinnedMesh(new BoxGeometry(), new MeshBasicMaterial());
    const bone = new Bone();
    source.add(bone);
    source.bind(new Skeleton([bone]));
    const clone = cloneSkinnedZombie(source);
    expect(clone).toBeInstanceOf(SkinnedMesh);
    if (!(clone instanceof SkinnedMesh)) throw new Error('克隆缺少蒙皮网格');
    expect(clone.skeleton.bones[0]).not.toBe(bone);
    expect(clone.skeleton.bones[0]).toBe(clone.children[0]);
    expect(clone.frustumCulled).toBe(false);
  });

  it('补偿各骨骼累计 0.01 或非均匀世界缩放', () => {
    const parent = new Group();
    parent.scale.set(0.01, 0.02, 0.01);
    const rig = createWhiteboxZombieRig(true);
    parent.add(rig);
    const hitboxes = attachZombieHitZones(rig, 'zombie_e');
    expect(hitboxes.map((box) => box.userData.hitZone)).toEqual(['head', 'torso', 'legs', 'legs']);
    const dimensions = [[0.28, 0.31, 0.28], [0.48, 0.55, 0.30], [0.20, 0.56, 0.23], [0.20, 0.56, 0.23]];
    hitboxes.forEach((box, index) => {
      const size = new Box3().setFromObject(box).getSize(new Vector3());
      dimensions[index]?.forEach((meters, axis) => expect(size.getComponent(axis)).toBeCloseTo(meters, 6));
      expect(box.material.visible).toBe(false);
      expect(box.userData).toMatchObject({ isShootableTarget: true, zombieId: 'zombie_e' });
    });
  });
});
