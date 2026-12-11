import { useEffect, useState } from 'react';
import type { RootState } from '@react-three/fiber';
import type { WeaponId } from '../config/combat';
import { ALLOW_HIP_FIRE, WEAPONS } from '../config/combat';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { togglePowerPreview } from './devTuning';
import { requestGamePointerLock } from './pointerLock';
import { getWhiteboxInteraction } from './whiteboxInteractions';

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);

interface PlayerInput {
  keys: Set<string>;
  aiming: boolean;
  lookTravel: number;
  shotQueued: boolean;
  shoveQueued: boolean;
}

function canControl(): boolean {
  return runtimeState.isPointerLocked && useGameStore.getState().mode === 'PLAYING';
}

function equip(weapon: WeaponId): void {
  const game = useGameStore.getState();
  if (game.equippedWeapon === weapon) return;
  if (!useInventoryStore.getState().items.some(({ itemId }) => itemId === weapon)) return;
  runtimeState.reloadCooldownRemaining = 0;
  game.equipWeapon(weapon);
}

function beginReload(): void {
  if (runtimeState.reloadCooldownRemaining > 0) return;
  const { equippedWeapon } = useGameStore.getState();
  const { items } = useInventoryStore.getState();
  const config = WEAPONS[equippedWeapon];
  const active = items.find(({ itemId }) => itemId === equippedWeapon);
  if (active && (active.loadedAmmo ?? 0) < config.magazineSize && items.some(({ itemId }) => itemId === config.ammoItemId)) {
    runtimeState.reloadCooldownRemaining = config.reloadSec;
  }
}

function handleGameplayKey(code: string, input: PlayerInput): void {
  switch (code) {
    case 'KeyF': useGameStore.getState().toggleFlashlight(); break;
    case 'KeyR': beginReload(); break;
    case 'KeyV':
    case 'Space':
      input.shoveQueued = true;
      break;
    case 'Digit1': equip('wpn_pistol'); break;
    case 'Digit2': equip('wpn_shotgun'); break;
  }
}

function handleModeKey(event: KeyboardEvent): boolean {
  const game = useGameStore.getState();
  const { mode } = game;
  const tab = event.code === 'Tab';
  const inventoryKey = tab || event.code === 'KeyI';
  const close = (mode === 'INVENTORY' && inventoryKey)
    || (tab && (mode === 'DOCUMENT' || mode === 'KEYPAD' || mode === 'STORAGE'));
  let action: (() => void) | undefined;
  if (close) action = game.closeModal;
  else if (inventoryKey && mode === 'PLAYING') action = game.toggleInventory;
  else if (event.code === 'KeyP' && (mode === 'PLAYING' || mode === 'PAUSED')) action = game.togglePause;
  if (!action) return false;
  event.preventDefault();
  if (!event.repeat) {
    action();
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

function createCombatMouseHandler(input: PlayerInput): (event: MouseEvent) => void {
  let lastAimToastAt = -Infinity;
  return (event) => {
    if (!canControl()) return;
    if (event.button === 2) input.aiming = true;
    if (event.button !== 0) return;
    if (input.aiming || ALLOW_HIP_FIRE) {
      input.shotQueued = true;
      return;
    }
    const nowMs = performance.now();
    if (nowMs - lastAimToastAt < 4_000) return;
    lastAimToastAt = nowMs;
    useGameStore.getState().showToast('请先按住鼠标右键举枪，再按左键开火');
  };
}

export function usePlayerInput(canvas: RootState['gl']['domElement']): PlayerInput {
  const [input] = useState<PlayerInput>(() => ({ keys: new Set(), aiming: false, lookTravel: 0, shotQueued: false, shoveQueued: false }));
  useEffect(() => {
    const clear = () => {
      input.keys.clear();
      input.aiming = false;
      input.shotQueued = false;
      input.shoveQueued = false;
      input.lookTravel = 0;
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable], .game-dev')) return;
      if (event.defaultPrevented || handleModeKey(event) || handleInteractionKey(event) || !canControl()) return;
      if (event.code === 'Space') event.preventDefault();
      if (MOVE_KEYS.has(event.code)) input.keys.add(event.code);
      else if (!event.repeat) handleGameplayKey(event.code, input);
    };
    const keyup = (event: KeyboardEvent) => input.keys.delete(event.code);
    const mousemove = (event: MouseEvent) => {
      if (!canControl()) return;
      const yawDelta = -event.movementX * 0.0022;
      const oldPitch = runtimeState.pitch;
      const pitch = Math.max(-1.25, Math.min(1.25, oldPitch - event.movementY * 0.0022));
      runtimeState.yaw += yawDelta;
      runtimeState.pitch = pitch;
      input.lookTravel += Math.hypot(yawDelta, pitch - oldPitch);
    };
    const mousedown = createCombatMouseHandler(input);
    const mouseup = (event: MouseEvent) => {
      if (event.button === 2) input.aiming = false;
    };
    const suppressMenu = (event: MouseEvent) => event.preventDefault();
    const lockChange = () => { if (document.pointerLockElement !== canvas) clear(); };
    const unsubscribe = useGameStore.subscribe(({ mode }, previous) => { if (mode !== previous.mode) clear(); });

    document.addEventListener('keydown', keydown);
    document.addEventListener('keyup', keyup);
    document.addEventListener('mousemove', mousemove);
    canvas.addEventListener('mousedown', mousedown);
    document.addEventListener('mouseup', mouseup);
    canvas.addEventListener('contextmenu', suppressMenu);
    document.addEventListener('pointerlockchange', lockChange);
    window.addEventListener('blur', clear);
    return () => {
      unsubscribe();
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('keyup', keyup);
      document.removeEventListener('mousemove', mousemove);
      canvas.removeEventListener('mousedown', mousedown);
      document.removeEventListener('mouseup', mouseup);
      canvas.removeEventListener('contextmenu', suppressMenu);
      document.removeEventListener('pointerlockchange', lockChange);
      window.removeEventListener('blur', clear);
    };
  }, [canvas, input]);
  return input;
}
