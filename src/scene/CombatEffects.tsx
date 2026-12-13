import { useFrame } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import {
  AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry,
  Float32BufferAttribute, InstancedMesh, Object3D, SRGBColorSpace, Vector3,
} from 'three';
import type { Camera, Scene, Texture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  decayCombatFeedback, IMPACT_LIFETIME_SEC, MAX_BULLET_DECALS, MAX_IMPACT_PARTICLES, MAX_SHELL_CASINGS,
  stepImpactParticles, stepShellCasings,
} from '../engine/combatFxPool';
import type { ImpactKind } from '../engine/combatFxPool';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { textureFromPixels } from './proceduralMaterials';
import { isDecalSurfaceAttached } from './whiteboxShooting';

const forward = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);
const blood = new Color('#7a1316');
const spark = new Color('#ffd383').multiplyScalar(1.7);
const chip = new Color('#8b7461');
const arc = new Color('#c9ecff').multiplyScalar(5);
const brass = new Color('#e7b360');
const red = new Color('#bd2620');
const TEXTURE_SIZE = 64;

type TexturePixel = (x: number, y: number, index: number) => [gray: number, alpha: number];

function combatTexture(pixel: TexturePixel) {
  const pixels = new Uint8ClampedArray(TEXTURE_SIZE * TEXTURE_SIZE * 4);
  for (let i = 0; i < TEXTURE_SIZE * TEXTURE_SIZE; i++) {
    const x = 2 * ((i % TEXTURE_SIZE + 0.5) / TEXTURE_SIZE) - 1;
    const y = 2 * ((Math.floor(i / TEXTURE_SIZE) + 0.5) / TEXTURE_SIZE) - 1;
    const [gray, alpha] = pixel(x, y, i);
    const offset = i * 4;
    pixels[offset] = gray;
    pixels[offset + 1] = gray;
    pixels[offset + 2] = gray;
    pixels[offset + 3] = alpha;
  }
  const texture = textureFromPixels(pixels, TEXTURE_SIZE);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}

function bulletPixel(x: number, y: number, index: number): [number, number] {
  const grain = ((Math.imul(index + 17, 0x45d9f3b) >>> 16) & 255) / 255;
  const edge = 1 + 0.11 * Math.sin(7 * Math.atan2(y, x)) + 0.11 * grain;
  const radius = Math.hypot(x, y) * edge;
  const rim = Math.exp(-((radius - 0.51) ** 2) / 0.015);
  const alpha = Math.max(0, 1 - radius) * 255;
  return [8 + 92 * rim + grain * 15, radius < 0.43 ? 252 : alpha];
}

function flashPixel(x: number, y: number): [number, number] {
  const core = Math.max(0, 1 - Math.hypot(x, y) * 2.3);
  const ray = Math.max(0, 1 - Math.abs(y)) ** 1.3 * Math.max(0, 1 - Math.abs(x) * 5) ** 2;
  return [255, Math.min(1, core + ray * 0.80) * 255];
}

function makeParticles(plane: PlaneGeometry, map: Texture) {
  // Four RGBA vertices per billboard preserve independent opacity in one draw.
  const geometry = mergeGeometries(Array.from({ length: MAX_IMPACT_PARTICLES }, () => plane));
  const colors = new Float32BufferAttribute(new Float32Array(MAX_IMPACT_PARTICLES * 16), 4);
  geometry.setAttribute('color', colors);
  const material = new MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false });
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, colors, positions: geometry.getAttribute('position'), tint: new Color(), vertex: new Vector3() };
}

export function makeEffects() {
  const root = new Group();
  root.name = 'combat-effects';
  const plane = new PlaneGeometry(2, 2);
  const streak = new CylinderGeometry(1, 1, 1, 5);
  const decalMap = combatTexture(bulletPixel);
  decalMap.colorSpace = SRGBColorSpace;
  const flashMap = combatTexture(flashPixel);
  const softMap = combatTexture((x, y) => [255, 255 * Math.max(0, 1 - Math.hypot(x, y)) ** 2]);
  const transparent = { transparent: true, depthWrite: false };
  const additive = { ...transparent, blending: AdditiveBlending, toneMapped: false };
  const decalMaterial = new MeshBasicMaterial({
    ...transparent, map: decalMap, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const flashMaterial = new MeshBasicMaterial({
    ...additive, side: DoubleSide, map: flashMap, color: '#ffd88a', fog: false,
  });
  flashMaterial.color.multiplyScalar(7);
  const flash = new Group();
  flash.visible = false;
  for (const angle of [-Math.PI / 4, Math.PI / 4]) {
    const mesh = new Mesh(plane, flashMaterial);
    mesh.rotation.y = angle;
    mesh.renderOrder = 4;
    flash.add(mesh);
  }
  root.add(flash);

  const decals = new InstancedMesh(plane, decalMaterial, MAX_BULLET_DECALS);
  const tracers = new InstancedMesh(streak, new MeshBasicMaterial({ ...additive, color: '#ffdc9b' }), runtimeState.tracers.length);
  const particles = makeParticles(plane, softMap);
  const casings = new InstancedMesh(new CylinderGeometry(1, 1, 1, 8), new MeshBasicMaterial(), MAX_SHELL_CASINGS * 2);
  decals.renderOrder = 2;
  tracers.renderOrder = 3;
  root.add(particles.mesh);
  const batches = [decals, tracers, casings];
  for (const batch of batches) {
    batch.visible = false;
    batch.frustumCulled = false;
    root.add(batch);
  }
  const dispose = () => {
    for (const batch of batches) {
      batch.dispose();
      batch.geometry.dispose();
      batch.material.dispose();
    }
    particles.mesh.geometry.dispose();
    particles.mesh.material.dispose();
    decalMap.dispose();
    flashMap.dispose();
    softMap.dispose();
    flashMaterial.dispose();
  };
  return { root, flash, flashMaterial, tracers, decals, particles, casings, pose: new Object3D(), direction: new Vector3(), dispose };
}

type Effects = ReturnType<typeof makeEffects>;

function updateFlash({ flash, flashMaterial }: Effects, camera: Camera, nowMs: number): void {
  const pulse = runtimeState.muzzleFlash;
  const remaining = pulse.active ? Math.max(0, 1 - (nowMs - pulse.atMs) / pulse.durationMs) : 0;
  pulse.active = remaining > 0;
  flash.visible = pulse.active;
  if (!flash.visible) return;
  flash.position.copy(runtimeState.muzzlePosition);
  flash.quaternion.copy(camera.quaternion);
  flash.rotateZ(pulse.roll);
  flash.scale.setScalar(pulse.scale * (0.55 + 0.45 * remaining));
  flashMaterial.opacity = remaining ** 1.4;
}

function finishBatch(mesh: InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  if (!mesh.visible) return;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function updateTracers({ tracers, direction, pose }: Effects, nowMs: number): void {
  let count = 0;
  for (const trace of runtimeState.tracers) {
    const age = nowMs - trace.atMs;
    if (age >= trace.durationMs) continue;
    direction.subVectors(trace.end, trace.start);
    const length = direction.length();
    if (length <= 0.001) continue;
    pose.position.copy(trace.start).addScaledVector(direction, 0.5);
    pose.quaternion.setFromUnitVectors(up, direction.divideScalar(length));
    pose.scale.set(0.004, length, 0.004);
    pose.updateMatrix();
    tracers.setMatrixAt(count++, pose.matrix);
    // All pellets belong to the same shot.
    tracers.material.opacity = 0.5 * (1 - age / trace.durationMs);
  }
  finishBatch(tracers, count);
}

function updateDecals({ decals, pose }: Effects, scene: Scene): void {
  let count = 0;
  for (const decal of runtimeState.bulletDecals.entries) {
    if (!decal.active) continue;
    if (!isDecalSurfaceAttached(decal, scene)) {
      decal.active = false;
      continue;
    }
    pose.position.copy(decal.position);
    pose.quaternion.setFromUnitVectors(forward, decal.normal);
    pose.rotateZ(decal.rotation);
    pose.scale.setScalar(decal.radius);
    pose.updateMatrix();
    decals.setMatrixAt(count++, pose.matrix);
  }
  finishBatch(decals, count);
}

function updateCasings({ casings, pose }: Effects): void {
  let count = 0;
  for (const casing of runtimeState.shellCasings.entries) {
    if (!casing.active) continue;
    const shotgun = casing.weaponId === 'wpn_shotgun';
    const radius = shotgun ? 0.012 : 0.007;
    const length = shotgun ? 0.065 : 0.026;
    pose.position.copy(casing.position);
    pose.rotation.set(casing.rotation, casing.rotation * 0.47, 0.9);
    pose.scale.set(radius, length, radius);
    pose.updateMatrix();
    casings.setMatrixAt(count, pose.matrix);
    casings.setColorAt(count++, shotgun ? red : brass);
    // The brass base shares the body's transform and material.
    pose.translateY(-length * 0.44);
    pose.scale.set(radius * 1.08, length * 0.22, radius * 1.08);
    pose.updateMatrix();
    casings.setMatrixAt(count, pose.matrix);
    casings.setColorAt(count++, brass);
  }
  finishBatch(casings, count);
}

function setImpactColor(tint: Color, kind: ImpactKind, shade: number): void {
  if (kind === 'blood') tint.copy(blood).multiplyScalar(0.8 + 0.35 * shade);
  else if (kind === 'arc') tint.copy(arc);
  else tint.copy(spark).lerp(chip, shade);
}

function updateParticles({ particles }: Effects, camera: Camera): void {
  const { mesh, colors, positions, tint, vertex } = particles;
  let count = 0;
  for (const particle of runtimeState.impactParticles.entries) {
    if (!particle.active) continue;
    const { position, age, kind, shade, size } = particle;
    const progress = age / IMPACT_LIFETIME_SEC;
    const isBlood = kind === 'blood';
    const scale = size * (isBlood ? 1 + 1.1 * progress : 1 - 0.58 * progress);
    setImpactColor(tint, kind, shade);
    const opacity = (isBlood ? 0.85 : 1) * (1 - progress) ** 1.3;
    for (let corner = 0; corner < 4; corner++) {
      const index = count * 4 + corner;
      vertex.set(corner % 2 ? scale : -scale, corner < 2 ? scale : -scale, 0);
      vertex.applyQuaternion(camera.quaternion).add(position);
      positions.setXYZ(index, vertex.x, vertex.y, vertex.z);
      colors.setXYZW(index, tint.r, tint.g, tint.b, opacity);
    }
    count++;
  }
  mesh.visible = count > 0;
  if (!mesh.visible) return;
  mesh.geometry.setDrawRange(0, count * 6);
  positions.needsUpdate = colors.needsUpdate = true;
}

export function updateEffects(effects: Effects, camera: Camera, scene: Scene, nowMs: number): void {
  updateFlash(effects, camera, nowMs);
  updateTracers(effects, nowMs);
  updateDecals(effects, scene);
  updateParticles(effects, camera);
  updateCasings(effects);
}

export function CombatEffects() {
  const [effects] = useState(makeEffects);
  useEffect(() => effects.dispose, [effects]);

  // Decay old effects before input can add new impulses during the same frame.
  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    if (useGameStore.getState().mode === 'PLAYING') {
      stepImpactParticles(runtimeState.impactParticles, step);
      stepShellCasings(runtimeState.shellCasings, step);
    }
    decayCombatFeedback(runtimeState, step);
  }, -0.5);

  useFrame(({ camera, scene }) => {
    updateEffects(effects, camera, scene, performance.now());
  });

  return <primitive object={effects.root} />;
}
