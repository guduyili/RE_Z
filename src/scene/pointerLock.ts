import { useEffect } from 'react';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';

const UNLOCK_COOLDOWN_MS = 1_300;
let requestPending = false;

function gameCanvas(): HTMLCanvasElement | null {
  return document.querySelector<HTMLCanvasElement>('#game-viewport canvas');
}

export async function requestGamePointerLock(): Promise<void> {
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
    runtimeState.pointerLockNeedsClick = useGameStore.getState().mode === 'PLAYING';
  } finally {
    requestPending = false;
  }
}

export function usePointerLockLifecycle(): void {
  useEffect(() => {
    let intentionalUnlock = false;
    const onChange = () => {
      const canvas = gameCanvas();
      const wasLocked = runtimeState.isPointerLocked;
      const isLocked = canvas !== null && document.pointerLockElement === canvas;
      runtimeState.isPointerLocked = isLocked;
      const game = useGameStore.getState();

      if (isLocked) {
        runtimeState.pointerLockNeedsClick = false;
        if (game.mode !== 'PLAYING') {
          intentionalUnlock = true;
          document.exitPointerLock();
        }
      } else if (wasLocked) {
        runtimeState.lastPointerUnlockTime = performance.now();
        if (game.mode === 'PLAYING') {
          runtimeState.pointerLockNeedsClick = true;
          if (!intentionalUnlock) game.pauseFromPointerUnlock();
        }
        intentionalUnlock = false;
      }
    };

    const onError = () => {
      requestPending = false;
      runtimeState.pointerLockNeedsClick = useGameStore.getState().mode === 'PLAYING';
    };

    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', onError);
    const unsubscribe = useGameStore.subscribe(({ mode }, previous) => {
      if (mode === previous.mode) return;
      const canvas = gameCanvas();
      if (mode === 'PLAYING') {
        runtimeState.pointerLockNeedsClick = !canvas || document.pointerLockElement !== canvas;
      } else if (canvas && document.pointerLockElement === canvas) {
        intentionalUnlock = true;
        document.exitPointerLock();
      }
    });

    return () => {
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', onError);
      unsubscribe();
      const canvas = gameCanvas();
      if (canvas && document.pointerLockElement === canvas) document.exitPointerLock();
    };
  }, []);
}
