import { useEffect, useState } from 'react';
import type { RootState } from '@react-three/fiber';
import { ALLOW_HIP_FIRE } from '../config/combat';
import { clearVirtualInput, runtimeState } from '../engine/runtimeState';
import {
  getEffectiveControlScheme, requiresPointerLock, useControlStore,
} from '../store/useControlStore';
import { useGameStore } from '../store/useGameStore';
import { useGraphicsStore } from '../store/useGraphicsStore';
import type { GameMode } from '../store/useGameStore';
import { togglePowerPreview } from './devTuning';
import { beginReload, equipPlayerWeapon } from './playerActions';
import { requestGamePointerLock } from './pointerLock';
import { getWhiteboxInteraction } from './whiteboxInteractions';

const LOOK_SENSITIVITY = 0.0022;
const DRAG_THRESHOLD = 6;
const HELD_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

interface PlayerInput {
  keys: Set<string>;
  aimHold: boolean;
  aimToggle: boolean;
  lookTravel: number;
  shotQueued: boolean;
  shoveQueued: boolean;
}

export function canControl(): boolean {
  return useGameStore.getState().mode === 'PLAYING'
    && (runtimeState.isPointerLocked || !requiresPointerLock(getEffectiveControlScheme()));
}

export function isAimActive(input: PlayerInput): boolean {
  return input.aimHold || input.aimToggle || runtimeState.virtualInput.aimActive;
}

export function isSprintHeld(input: PlayerInput): boolean {
  return input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
}

function applyLook(input: PlayerInput, yawDelta: number, pitchDelta: number): void {
  const { pitch } = runtimeState;
  runtimeState.yaw += yawDelta;
  runtimeState.pitch = Math.max(-1.25, Math.min(1.25, pitch + pitchDelta));
  input.lookTravel += Math.hypot(yawDelta, runtimeState.pitch - pitch);
}

export function applyFrameLook(input: PlayerInput, delta: number): void {
  const axis = (positive: string, negative: string) => Number(input.keys.has(positive)) - Number(input.keys.has(negative));
  const virtual = runtimeState.virtualInput;
  // Apply physical and virtual turns separately so opposite gestures still interrupt focus.
  applyLook(input, 1.85 * delta * axis('ArrowLeft', 'ArrowRight'), 1.25 * delta * axis('ArrowUp', 'ArrowDown'));
  applyLook(input, virtual.lookYawDelta, virtual.lookPitchDelta);
}

function toggleAim(input: PlayerInput): void {
  const sprintHeld = input.keys.has('KeyW') && isSprintHeld(input);
  input.aimToggle = !sprintHeld && !input.aimToggle;
}

function handleGameplayKey(code: string, input: PlayerInput, queueShot: () => void): void {
  switch (code) {
    case 'KeyQ': toggleAim(input); break;
    case 'KeyJ':
    case 'Enter':
      queueShot();
      break;
    case 'KeyF': useGameStore.getState().toggleFlashlight(); break;
    case 'KeyR': beginReload(); break;
    case 'KeyV':
    case 'Space':
      input.shoveQueued = true;
      break;
    case 'Digit1': equipPlayerWeapon('wpn_pistol'); break;
    case 'Digit2': equipPlayerWeapon('wpn_shotgun'); break;
  }
}

type ModeAction = 'closeModal' | 'toggleInventory' | 'togglePause' | 'toggleMap';

const modeKeys: Partial<Record<GameMode, Readonly<Record<string, ModeAction>>>> = {
  PLAYING: { Tab: 'toggleInventory', KeyI: 'toggleInventory', KeyP: 'togglePause', KeyM: 'toggleMap' },
  PAUSED: { KeyP: 'togglePause' },
  INVENTORY: { Tab: 'closeModal', KeyI: 'closeModal' },
  DOCUMENT: { Tab: 'closeModal' },
  KEYPAD: { Tab: 'closeModal' },
  STORAGE: { Tab: 'closeModal' },
  MAP: { Tab: 'closeModal', KeyM: 'toggleMap' },
};

function handleModeKey(event: KeyboardEvent): boolean {
  if (event.code === 'F3') {
    event.preventDefault();
    if (!event.repeat) useGraphicsStore.getState().togglePerfOverlay();
    return true;
  }
  const game = useGameStore.getState();
  const action = modeKeys[game.mode]?.[event.code];
  if (!action) return false;
  event.preventDefault();
  if (!event.repeat) {
    game[action]();
    if (useGameStore.getState().mode === 'PLAYING') void requestGamePointerLock();
  }
  return true;
}

function handleInteractionKey(event: KeyboardEvent): boolean {
  if (useGameStore.getState().mode !== 'PLAYING') return false;
  if (event.code !== 'KeyE' && event.code !== 'KeyT') return false;
  if (!event.repeat) {
    if (event.code === 'KeyE') getWhiteboxInteraction()?.perform?.();
    else togglePowerPreview();
  }
  return true;
}

function createShotHandler(input: PlayerInput): () => void {
  let lastAimToastAt = -Infinity;
  return () => {
    if (isAimActive(input) || ALLOW_HIP_FIRE) {
      input.shotQueued = true;
      return;
    }
    const nowMs = performance.now();
    if (nowMs - lastAimToastAt < 4_000) return;
    lastAimToastAt = nowMs;
    const scheme = getEffectiveControlScheme();
    useGameStore.getState().showToast(
      scheme === 'trackpad'
        ? '请先按 Q 切换举枪，再点击左键或按 J 开火'
        : '请先按住鼠标右键举枪，再按左键开火',
    );
  };
}

function attachMouseInput(
  canvas: HTMLCanvasElement, input: PlayerInput, queueShot: () => void, signal: AbortSignal,
): void {
  canvas.addEventListener('mousedown', (event) => {
    if (!canControl()) return;
    const scheme = getEffectiveControlScheme();
    if (scheme === 'touch') return;
    if (event.button === 2) {
      const { aimMode } = useControlStore.getState();
      if (scheme === 'trackpad' || aimMode === 'toggle') toggleAim(input);
      else input.aimHold = true;
    }
    if (event.button === 0 && scheme === 'mouse') queueShot();
  }, { signal });
  document.addEventListener('mouseup', (event) => {
    if (event.button === 2) input.aimHold = false;
  }, { signal });
  document.addEventListener('mousemove', (event) => {
    if (!canControl() || !runtimeState.isPointerLocked || getEffectiveControlScheme() !== 'mouse') return;
    applyLook(input, -event.movementX * LOOK_SENSITIVITY, -event.movementY * LOOK_SENSITIVITY);
  }, { signal });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
}

function attachTrackpadDrag(
  canvas: HTMLCanvasElement, input: PlayerInput, queueShot: () => void, signal: AbortSignal,
): () => void {
  let drag: { id: number; x: number; y: number; moved: boolean } | undefined;
  const clear = () => {
    const id = drag?.id;
    drag = undefined;
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0 || getEffectiveControlScheme() !== 'trackpad' || !canControl()) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    canvas.setPointerCapture(event.pointerId);
  }, { signal });
  const move = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id || !canControl()) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD) return;
    drag.moved = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    applyLook(input, -dx * LOOK_SENSITIVITY, -dy * LOOK_SENSITIVITY);
  };
  canvas.addEventListener('pointermove', move, { signal });
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.id) return;
    move(event);
    const shouldShoot = !drag.moved && canControl();
    clear();
    if (shouldShoot) queueShot();
  }, { signal });
  const cancel = (event: PointerEvent) => { if (event.pointerId === drag?.id) clear(); };
  canvas.addEventListener('pointercancel', cancel, { signal });
  canvas.addEventListener('lostpointercapture', cancel, { signal });
  return clear;
}

export function usePlayerInput(canvas: RootState['gl']['domElement']): PlayerInput {
  const [input] = useState<PlayerInput>(() => ({
    keys: new Set(), aimHold: false, aimToggle: false, lookTravel: 0, shotQueued: false, shoveQueued: false,
  }));
  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const queueShot = createShotHandler(input);
    const clearDrag = attachTrackpadDrag(canvas, input, queueShot, signal);
    attachMouseInput(canvas, input, queueShot, signal);
    const clear = () => {
      clearDrag();
      input.keys.clear();
      Object.assign(input, { aimHold: false, aimToggle: false, shotQueued: false, shoveQueued: false, lookTravel: 0 });
      clearVirtualInput();
      runtimeState.isAiming = false;
      runtimeState.isSprinting = false;
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable], .game-dev')) return;
      if (event.defaultPrevented || handleModeKey(event) || handleInteractionKey(event) || !canControl()) return;
      if (event.code === 'Space' || event.code === 'Enter' || event.code.startsWith('Arrow')) event.preventDefault();
      if (HELD_KEYS.has(event.code)) {
        input.keys.add(event.code);
        if (input.keys.has('KeyW') && isSprintHeld(input)) input.aimToggle = false;
      } else if (!event.repeat) handleGameplayKey(event.code, input, queueShot);
    };
    document.addEventListener('keydown', keydown, { signal });
    document.addEventListener('keyup', (event) => input.keys.delete(event.code), { signal });
    document.addEventListener('pointerlockchange', () => {
      if (requiresPointerLock(getEffectiveControlScheme()) && document.pointerLockElement !== canvas) clear();
    }, { signal });
    window.addEventListener('blur', clear, { signal });
    const unsubscribe = useGameStore.subscribe(({ mode }, previous) => { if (mode !== previous.mode) clear(); });
    const unsubscribeControls = useControlStore.subscribe(({ controlScheme, aimMode }, previous) => {
      if (controlScheme !== previous.controlScheme || aimMode !== previous.aimMode) clear();
    });
    return () => {
      unsubscribe();
      unsubscribeControls();
      listeners.abort();
      clear();
    };
  }, [canvas, input]);
  return input;
}
