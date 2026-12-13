import { expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GENERATED_ASSETS } from '../../config/generatedAssets';
import { createZombieNavMesh } from '../../engine/navmesh';
import { importedNavigation, parseBlenderLevel } from '../levelParser';
import { extractPropTemplates } from '../characterAssetLoader';
import { PROPS } from '../../config/level';
import { disposeGlbResources } from '../glbResources';

const files = import.meta.glob<string>('../../../public/assets/*.glb', { query: '?url&inline', import: 'default' });

async function decode(path: string) {
  const load = files['../../../public' + path];
  if (!load) throw new Error(`Rule[ASSET] 缺少 ${path}，请重新生成资产`);
  const binary = await (await fetch(await load())).arrayBuffer();
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(binary, '');
}

it.runIf(GENERATED_ASSETS.level)('实际压缩资产只挂载一套碰撞，R04 禁入，电控门控制通行', async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
  const level = await decode('/assets/cold-storage-b2.glb');
  const props = await decode('/assets/props-pack.glb');
  try {
    const parsed = parseBlenderLevel(level.scene);
    expect(parsed.colliders).toHaveLength(100);
    expect(parsed.walkableMeshes).toHaveLength(1);
    expect(parsed.doors.DOOR_LATCH_R02?.yaw).toBeCloseTo(Math.PI / 2);
    expect([...extractPropTemplates(props.scene).keys()].sort()).toEqual(PROPS.map(p => p.id).sort());
    expect(Object.keys(parsed.zombieSpawns)).toHaveLength(5);
    expect(Object.keys(parsed.lights)).toHaveLength(6);
    expect(Object.keys(parsed.doors)).toHaveLength(4);
    expect(level.scene.userData.lightMap).toEqual({ url: 'cold-storage-b2-lightmap.png', intensity: 0.72 });
    const nav = await createZombieNavMesh(importedNavigation(parsed));
    try {
      const r05 = { x: 8.5, y: 0, z: -2.5 };
      const r06 = { x: 8.5, y: 0, z: -5.5 };
      const flags = { powerRestored: false, r02LatchUnlocked: false, r06ShortcutUnlocked: false };
      nav.syncDoors(flags);
      expect(nav.computePath(r05, r06)).toEqual([]);
      const hub = { x: 2, y: 0, z: -2 };
      expect(nav.computePath(hub, r06)).toEqual([]);
      nav.syncDoors({ ...flags, r06ShortcutUnlocked: true });
      expect(nav.computePath(hub, r06).length).toBeGreaterThan(1);
      const west = { x: -6.5, y: 0, z: -2.5 };
      const reception = { x: -4.3, y: 0, z: -2.5 };
      expect(nav.computePath(west, reception).some(p => p.z > 1)).toBe(true);
      nav.syncDoors({ ...flags, r02LatchUnlocked: true });
      const direct = nav.computePath(west, reception);
      expect(direct.length).toBeGreaterThan(1);
      expect(direct.every(p => Math.abs(p.z + 2.5) < 0.2)).toBe(true);
      nav.syncDoors({ ...flags, powerRestored: true });
      expect(nav.computePath(r05, r06).length).toBeGreaterThan(1);
      const corridor = { x: -11, y: 0, z: -5.7 };
      expect(nav.computePath(corridor, { x: -14, y: 0, z: -5.7 })).toEqual([]);
      expect(nav.computePath(corridor, { x: -6.5, y: 0, z: -5.7 }).length).toBeGreaterThan(1);
    } finally {
      nav.dispose();
    }
  } finally {
    disposeGlbResources([...level.scenes, ...props.scenes]);
    vi.unstubAllGlobals();
  }
});
