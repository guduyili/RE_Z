import { BoxGeometry, Group, Mesh } from 'three';
import { expect, it } from 'vitest';
import { parseBlenderLevel } from '../levelParser';
import { resolveAssets } from '../../config/assetUrls';
import { visibleLevelProps } from '../whiteboxLoot';

it('隐藏导航网格并禁用射线，同时保留安全屋以外的寻路面', () => {
  const root = new Group();
  const nav = new Mesh(new BoxGeometry(25, 0.1, 18));
  nav.name = 'NAV_WALKABLE';
  nav.position.set(-0.5, 0, -5);
  root.add(nav);
  expect(parseBlenderLevel(root).walkableMeshes).toEqual([nav]);
  expect(nav.visible).toBe(false);
  expect(nav.raycast).not.toBe(Mesh.prototype.raycast);
});

it('显式环境路径优先，空白值使用生成路径，缺省不发请求', () => {
  const generated = { level: '/assets/b2.glb', props: '/assets/props.glb' };
  expect(resolveAssets({}, {})).toEqual({ level: undefined, props: undefined, pistol: undefined,
    shotgun: undefined, ktx2: undefined, lightMap: undefined });
  expect(resolveAssets({ VITE_LEVEL_GLB_URL: ' custom.glb ', VITE_PROPS_GLB_URL: ' ',
    VITE_PISTOL_GLB_URL: 'custom-p.glb' }, generated)).toMatchObject({
    level: 'custom.glb', props: '/assets/props.glb', pistol: 'custom-p.glb',
  });
});

it('共享交互层按拾取来源、开箱和剩余物资显隐，不重复挂载固体或对讲机', () => {
  const ids = (opened: boolean, collected: string[]) =>
    visibleLevelProps(opened, collected, {}).map(prop => prop.id);
  expect(ids(false, [])).not.toContain('LOOT_SAFE_R03');
  expect(ids(true, ['LOOT_SAFE_R03:key_fuse'])).toContain('LOOT_SAFE_R03');
  const remaining = ids(true, ['LOOT_SAFE_R03:key_fuse', 'LOOT_SAFE_R03:ammo_9mm', 'PROP_RECEPTION_R01:ammo_9mm']);
  for (const id of ['LOOT_SAFE_R03', 'LOOT_RECEPTION_R01', 'PROP_SAFE_R03', 'PROP_WALKIE_R02']) {
    expect(remaining).not.toContain(id);
  }
  expect(remaining).toContain('DOC_R04');
});
