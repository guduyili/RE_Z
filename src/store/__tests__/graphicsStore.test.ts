import { afterEach, expect, it, vi } from 'vitest';
import { getQualitySettings, useGraphicsStore } from '../useGraphicsStore';
import { getLoadingProgress, useLoadingStore } from '../useLoadingStore';

afterEach(() => {
  vi.unstubAllGlobals();
  useGraphicsStore.setState(useGraphicsStore.getInitialState());
  useLoadingStore.getState().resetLoading();
});

it('每次换档恢复该档后处理默认值，之后可单独开关', () => {
  const { cycleQualityPreset, togglePostFx } = useGraphicsStore.getState();
  expect(useGraphicsStore.getState().qualityPreset).toBe('high');
  for (const [qualityPreset, label, dpr, shadowMapSize, environmentIntensity, defaultPostFx] of [
    ['medium', '中', [1, 1.25], 1024, 0.14, true],
    ['low', '低', [1, 1], 512, 0.1, false],
    ['high', '高', [1, 1.5], 1024, 0.14, true],
  ] as const) {
    cycleQualityPreset();
    expect(useGraphicsStore.getState()).toMatchObject({ qualityPreset, postFxEnabled: defaultPostFx });
    expect(getQualitySettings(qualityPreset)).toEqual({ label, dpr, shadowMapSize, environmentIntensity, defaultPostFx });
    togglePostFx();
    expect(useGraphicsStore.getState().postFxEnabled).toBe(!defaultPostFx);
  }
});

it('只恢复合法偏好，拒绝损坏数据和 action 注入', async () => {
  const key = 're-z-graphics';
  const storage = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
  } });
  storage.set(key, JSON.stringify({ state: { qualityPreset: 'low', postFxEnabled: true,
    cycleQualityPreset: null, togglePostFx: 5, perfOverlayEnabled: true }, version: 0 }));
  await useGraphicsStore.persist.rehydrate();
  expect(useGraphicsStore.getState()).toMatchObject({ qualityPreset: 'low', postFxEnabled: true, perfOverlayEnabled: false });
  useGraphicsStore.getState().togglePostFx();
  expect(storage.get(key)).toBe('{"state":{"qualityPreset":"low","postFxEnabled":false},"version":0}');
  for (const raw of ['{', '{"state":{"qualityPreset":"ultra","postFxEnabled":true}}',
    '{"state":{"qualityPreset":"high","postFxEnabled":1}}', '{"state":null}']) {
    storage.set(key, raw);
    await useGraphicsStore.persist.rehydrate();
    expect(useGraphicsStore.getState()).toMatchObject({ qualityPreset: 'low', postFxEnabled: false });
  }
  useGraphicsStore.getState().cycleQualityPreset();
  expect(useGraphicsStore.getState().qualityPreset).toBe('high');
});

it('预热阶段可乱序、重复到达，全部完成才显示 100%', () => {
  const progress = () => getLoadingProgress(useLoadingStore.getState());
  const { markPropsReady, markLevelReady, markShadersCompiled, resetLoading } = useLoadingStore.getState();
  expect(progress()).toMatchObject({ percent: 0, ready: false });
  markPropsReady();
  const first = progress();
  expect(first.percent).toBeGreaterThan(0);
  expect(first.label).toContain('冷库');
  markPropsReady();
  expect(progress()).toEqual(first);
  markLevelReady();
  expect(progress().percent).toBeGreaterThan(first.percent);
  expect(progress().ready).toBe(false);
  expect(progress().label).toContain('着色器');
  markShadersCompiled();
  expect(progress()).toMatchObject({ percent: 100, ready: true });
  resetLoading();
  expect(progress()).toMatchObject({ percent: 0, ready: false });
});
