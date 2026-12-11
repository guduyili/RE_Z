import { useEffect } from 'react';
import { runtimeState } from '../engine/runtimeState';
import { getEffectiveControlScheme, requiresPointerLock, useControlStore } from '../store/useControlStore';
import { useGameStore } from '../store/useGameStore';

const UNLOCK_COOLDOWN_MS = 1_300;
let requestPending = false;
let intentionalUnlock = false;

function gameCanvas(): HTMLCanvasElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLCanvasElement>('#game-viewport canvas');
}

export function usesGamePointerLock(): boolean {
  return requiresPointerLock(getEffectiveControlScheme());
}

function releaseGamePointerLock(canvas = gameCanvas()): void {
  if (!canvas || document.pointerLockElement !== canvas || intentionalUnlock) return;
  intentionalUnlock = true;
  document.exitPointerLock();
}

export async function requestGamePointerLock(): Promise<void> {
  if (!usesGamePointerLock()) {
    runtimeState.pointerLockNeedsClick = false;
    releaseGamePointerLock();
    return;
  }
  if (useGameStore.getState().mode !== 'PLAYING' || requestPending) return;
  const canvas = gameCanvas();
  if (!canvas || performance.now() - runtimeState.lastPointerUnlockTime < UNLOCK_COOLDOWN_MS) {
    runtimeState.pointerLockNeedsClick = true;
    return;
  }
  if (document.pointerLockElement === canvas) {
    runtimeState.isPointerLocked = true;
    runtimeState.pointerLockNeedsClick = false;
    return;
  }

  requestPending = true;
  try {
    await canvas.requestPointerLock();
  } catch {
    runtimeState.pointerLockNeedsClick = usesGamePointerLock() && useGameStore.getState().mode === 'PLAYING';
  } finally {
    requestPending = false;
  }
}

function syncPointerLockPolicy(): void {
  const canvas = gameCanvas();
  const needsLock = usesGamePointerLock() && useGameStore.getState().mode === 'PLAYING';
  runtimeState.pointerLockNeedsClick = needsLock && (!canvas || document.pointerLockElement !== canvas);
  if (!needsLock) releaseGamePointerLock(canvas);
}

function onPointerLockChange(): void {
  const canvas = gameCanvas();
  const wasLocked = runtimeState.isPointerLocked;
  const isLocked = canvas !== null && document.pointerLockElement === canvas;
  runtimeState.isPointerLocked = isLocked;
  if (isLocked) {
    syncPointerLockPolicy();
    return;
  }
  const expected = intentionalUnlock;
  intentionalUnlock = false;
  if (wasLocked) runtimeState.lastPointerUnlockTime = performance.now();
  syncPointerLockPolicy();
  if (wasLocked && !expected && usesGamePointerLock()) useGameStore.getState().pauseFromPointerUnlock();
}

export function usePointerLockLifecycle(): void {
  useEffect(() => {
    const onError = () => {
      requestPending = false;
      runtimeState.pointerLockNeedsClick = usesGamePointerLock() && useGameStore.getState().mode === 'PLAYING';
    };
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onError);
    const unsubscribe = useGameStore.subscribe(({ mode }, previous) => {
      if (mode !== previous.mode) syncPointerLockPolicy();
    });
    const unsubscribeControls = useControlStore.subscribe(({ controlScheme }, previous) => {
      if (controlScheme !== previous.controlScheme) syncPointerLockPolicy();
    });
    syncPointerLockPolicy();
    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('pointerlockerror', onError);
      unsubscribe();
      unsubscribeControls();
      releaseGamePointerLock();
      intentionalUnlock = false;
    };
  }, []);
}
