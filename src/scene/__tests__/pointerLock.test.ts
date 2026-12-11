import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runtimeState } from '../../engine/runtimeState';
import { useGameStore } from '../../store/useGameStore';
import { requestGamePointerLock } from '../pointerLock';

beforeEach(() => useGameStore.getState().resetGame());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('waits for the 1.3s cooldown before asking the canvas to lock', async () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(2_299);
  const requestPointerLock = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('document', { querySelector: () => ({ requestPointerLock }), pointerLockElement: null });
  useGameStore.getState().startGame();
  runtimeState.lastPointerUnlockTime = 1_000;

  await requestGamePointerLock();
  expect(requestPointerLock).not.toHaveBeenCalled();
  expect(runtimeState.pointerLockNeedsClick).toBe(true);
  now.mockReturnValue(2_300);
  await requestGamePointerLock();
  expect(requestPointerLock).toHaveBeenCalledTimes(1);
});

it.each(['throw', 'reject'] as const)('offers a retry after requestPointerLock can %s', async (failure) => {
  const requestPointerLock = vi.fn(() => {
    const error = new DOMException('Browser declined pointer capture', 'NotAllowedError');
    if (failure === 'throw') throw error;
    return Promise.reject(error);
  });
  vi.stubGlobal('document', { querySelector: () => ({ requestPointerLock }), pointerLockElement: null });
  useGameStore.getState().startGame();

  await expect(requestGamePointerLock()).resolves.toBeUndefined();
  expect(requestPointerLock).toHaveBeenCalledTimes(1);
  expect(runtimeState.pointerLockNeedsClick).toBe(true);
  expect(useGameStore.getState().mode).toBe('PLAYING');
});

it('exits a game canvas lock without a prompt when switching to trackpad control', async () => {
  const { useControlStore } = await import('../../store/useControlStore');
  const requestPointerLock = vi.fn().mockResolvedValue(undefined);
  const canvas = { requestPointerLock };
  const exitPointerLock = vi.fn();
  vi.stubGlobal('document', { querySelector: () => canvas, pointerLockElement: canvas, exitPointerLock });
  useGameStore.getState().startGame();
  runtimeState.pointerLockNeedsClick = true;
  useControlStore.setState({ controlScheme: 'trackpad' });
  try {
    await requestGamePointerLock();
    expect(exitPointerLock).toHaveBeenCalledTimes(1);
    expect(requestPointerLock).not.toHaveBeenCalled();
    expect(runtimeState.pointerLockNeedsClick).toBe(false);
    expect(useGameStore.getState().mode).toBe('PLAYING');
  } finally {
    useControlStore.setState({ controlScheme: 'auto' });
  }
});
