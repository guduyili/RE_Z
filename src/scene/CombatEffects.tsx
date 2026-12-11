import { useFrame } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import {
  AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry,
  SRGBColorSpace, Vector3,
} from 'three';
import type { Camera, MeshBasicMaterialParameters, Scene } from 'three';
import {
  decayCombatFeedback, IMPACT_LIFETIME_SEC, MAX_BULLET_DECALS, MAX_IMPACT_PARTICLES, stepImpactParticles,
} from '../engine/combatFxPool';
import { runtimeState } from '../engine/runtimeState';
import { textureFromPixels } from './proceduralMaterials';
import { isDecalSurfaceAttached } from './whiteboxShooting';

const forward = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);
const blood = new Color('#7a1316');
const spark = new Color('#ffd383').multiplyScalar(1.7);
const chip = new Color('#8b7461');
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

function makeEffects() {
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

  const decals = Array.from({ length: MAX_BULLET_DECALS }, () => {
    const mesh = new Mesh(plane, decalMaterial);
    mesh.visible = false;
    mesh.renderOrder = 2;
    root.add(mesh);
    return mesh;
  });
  const makeMesh = (geometry: PlaneGeometry | CylinderGeometry, material: MeshBasicMaterialParameters) => {
    const mesh = new Mesh(geometry, new MeshBasicMaterial(material));
    mesh.visible = false;
    mesh.renderOrder = 3;
    root.add(mesh);
    return mesh;
  };
  const tracers = runtimeState.tracers.map(() => makeMesh(streak, { ...additive, color: '#ffdc9b' }));
  const particles = Array.from({ length: MAX_IMPACT_PARTICLES }, () => makeMesh(plane, { ...transparent, map: softMap }));
  const dispose = () => {
    plane.dispose();
    streak.dispose();
    decalMap.dispose();
    flashMap.dispose();
    softMap.dispose();
    decalMaterial.dispose();
    flashMaterial.dispose();
    for (const mesh of tracers) mesh.material.dispose();
    for (const mesh of particles) mesh.material.dispose();
  };
  return { root, flash, flashMaterial, tracers, decals, particles, direction: new Vector3(), dispose };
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

function updateTracers({ tracers, direction }: Effects, nowMs: number): void {
  tracers.forEach((mesh, index) => {
    const trace = runtimeState.tracers[index];
    const age = trace ? nowMs - trace.atMs : Infinity;
    mesh.visible = trace !== undefined && age < trace.durationMs;
    if (!trace || !mesh.visible) return;
    const { start, end } = trace;
    direction.subVectors(end, start);
    const length = direction.length();
    if (length <= 0.001) {
      mesh.visible = false;
      return;
    }
    mesh.position.copy(start).addScaledVector(direction, 0.5);
    mesh.quaternion.setFromUnitVectors(up, direction.divideScalar(length));
    mesh.scale.set(0.004, length, 0.004);
    mesh.material.opacity = 0.5 * (1 - age / trace.durationMs);
  });
}

function updateDecals({ decals }: Effects, scene: Scene): void {
  decals.forEach((mesh, index) => {
    const decal = runtimeState.bulletDecals.entries[index];
    if (decal?.active && !isDecalSurfaceAttached(decal, scene)) decal.active = false;
    mesh.visible = decal?.active === true;
    if (!decal || !decal.active) return;
    mesh.position.copy(decal.position);
    mesh.quaternion.setFromUnitVectors(forward, decal.normal);
    mesh.rotateZ(decal.rotation);
    mesh.scale.setScalar(decal.radius);
  });
}

function updateParticles({ particles }: Effects, camera: Camera): void {
  particles.forEach((mesh, index) => {
    const particle = runtimeState.impactParticles.entries[index];
    mesh.visible = particle?.active === true;
    if (!particle || !particle.active) return;
    const { position, age, kind, shade, size } = particle;
    const progress = age / IMPACT_LIFETIME_SEC;
    const isBlood = kind === 'blood';
    mesh.position.copy(position);
    mesh.quaternion.copy(camera.quaternion);
    mesh.scale.setScalar(size * (isBlood ? 1 + 1.1 * progress : 1 - 0.58 * progress));
    if (isBlood) {
      mesh.material.color.copy(blood).multiplyScalar(0.8 + 0.35 * shade);
    } else {
      mesh.material.color.copy(spark).lerp(chip, shade);
    }
    mesh.material.opacity = (isBlood ? 0.85 : 1) * (1 - progress) ** 1.3;
  });
}

export function CombatEffects() {
  const [effects] = useState(makeEffects);
  useEffect(() => effects.dispose, [effects]);

  // Decay old effects before input can add new impulses during the same frame.
  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    stepImpactParticles(runtimeState.impactParticles, step);
    decayCombatFeedback(runtimeState, step);
  }, -0.5);

  useFrame(({ camera, scene }) => {
    const nowMs = performance.now();
    updateFlash(effects, camera, nowMs);
    updateTracers(effects, nowMs);
    updateDecals(effects, scene);
    updateParticles(effects, camera);
  });

  return <primitive object={effects.root} />;
}
