import { afterEach, expect, it, vi } from 'vitest';
import { getMovement } from '../../engine/playerMotion';
import { detectCoarseTouchDevice, requiresPointerLock, resolveControlScheme, useControlStore } from '../useControlStore';

afterEach(() => {
  useControlStore.setState({ controlScheme: 'auto', aimMode: 'hold' });
  vi.unstubAllGlobals();
});

it('resolves auto by pointer capabilities and only locks the mouse scheme', () => {
  expect(resolveControlScheme('auto', false)).toBe('mouse');
  expect(resolveControlScheme('auto', true)).toBe('touch');
  expect(resolveControlScheme('trackpad', true)).toBe('trackpad');
  expect(resolveControlScheme('mouse', true)).toBe('mouse');
  expect(requiresPointerLock('mouse')).toBe(true);
  expect(requiresPointerLock('trackpad')).toBe(false);
  expect(requiresPointerLock('touch')).toBe(false);
});

it('handles missing matchMedia and prefers a fine pointer on hybrid devices', () => {
  expect(detectCoarseTouchDevice()).toBe(false);
  vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' }) });
  expect(detectCoarseTouchDevice()).toBe(true);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  expect(detectCoarseTouchDevice()).toBe(false);
});

it('cycles the saved scheme and toggles the desktop aim preference', () => {
  for (const controlScheme of ['mouse', 'trackpad', 'touch', 'auto']) {
    useControlStore.getState().cycleControlScheme();
    expect(useControlStore.getState().controlScheme).toBe(controlScheme);
  }
  useControlStore.getState().toggleAimMode();
  expect(useControlStore.getState().aimMode).toBe('toggle');
});

it('walks at half speed with a half deflection and sprints through a small lateral bias', () => {
  expect(getMovement(0, 0.5, false, false, 'FINE', 0).z).toBeCloseTo(-1.1);
  expect(getMovement(0.25, 1, true, false, 'FINE', 0).sprinting).toBe(true);
  expect(getMovement(0.36, 1, true, false, 'FINE', 0).sprinting).toBe(false);
});

it('hydrates valid preferences and prevents stored data from replacing actions', async () => {
  const key = 're-z-controls';
  const storage = new Map([[key, JSON.stringify({ state: {
    controlScheme: 'trackpad', aimMode: 'toggle', cycleControlScheme: 'invalid',
  }, version: 0 })]]);
  vi.stubGlobal('window', { localStorage: {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
  } });
  await useControlStore.persist.rehydrate();
  expect(useControlStore.getState()).toMatchObject({ controlScheme: 'trackpad', aimMode: 'toggle' });
  useControlStore.getState().cycleControlScheme();
  expect(storage.get(key)).toBe('{"state":{"controlScheme":"touch","aimMode":"toggle"},"version":0}');
  storage.set(key, JSON.stringify({ state: { controlScheme: 'invalid', aimMode: 'hold' }, version: 0 }));
  await useControlStore.persist.rehydrate();
  expect(useControlStore.getState()).toMatchObject({ controlScheme: 'touch', aimMode: 'toggle' });
});
