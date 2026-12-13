import { Color, InstancedMesh, Mesh, PerspectiveCamera, Scene } from 'three';
import { afterEach, expect, it } from 'vitest';
import {
  spawnBulletDecal, spawnImpactBurst, spawnShellCasing, stepImpactParticles, stepShellCasings,
} from '../../engine/combatFxPool';
import { resetRuntimeState, runtimeState } from '../../engine/runtimeState';
import { makeEffects, updateEffects } from '../CombatEffects';

afterEach(resetRuntimeState);

it('batches all 16 arcs and eight mixed casings into two visible meshes, then hides both', () => {
  const effects = makeEffects();
  const camera = new PerspectiveCamera();
  const scene = new Scene();
  const { impactParticles, shellCasings } = runtimeState;
  const point = { x: -6.5, y: 2.75, z: -3.6 };
  const normal = { x: 0, y: -1, z: 0 };
  const visible = () => {
    updateEffects(effects, camera, scene, 100);
    const meshes: Mesh[] = [];
    effects.root.traverseVisible((object) => { if (object instanceof Mesh) meshes.push(object); });
    return meshes;
  };
  try {
    expect(visible()).toHaveLength(0);
    spawnImpactBurst(impactParticles, { point, normal, nowMs: 100, count: 16, kind: 'arc' });
    expect(visible()).toHaveLength(1);
    for (let i = 0; i < 8; i++) spawnShellCasing(shellCasings, point, 0, i % 2 ? 'wpn_shotgun' : 'wpn_pistol');
    const meshes = visible();
    expect(meshes).toHaveLength(2);
    expect(meshes.every((mesh) => !mesh.castShadow && !Array.isArray(mesh.material))).toBe(true);
    expect(effects.casings).toBeInstanceOf(InstancedMesh);
    const colors = new Set<number>();
    for (let i = 0; i < effects.casings.count; i++) {
      const color = new Color();
      effects.casings.getColorAt(i, color);
      colors.add(color.getHex());
    }
    expect(colors.size).toBeGreaterThanOrEqual(2);
    stepImpactParticles(impactParticles, 0.45);
    stepShellCasings(shellCasings, 0.7);
    expect(visible()).toHaveLength(0);
    for (let i = 0; i < 32; i++) spawnBulletDecal(runtimeState.bulletDecals, { point, normal, nowMs: i, weaponId: 'wpn_pistol' });
    expect(visible()).toHaveLength(1);
  } finally {
    effects.dispose();
  }
});
