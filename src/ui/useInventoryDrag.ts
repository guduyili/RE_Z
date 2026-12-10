import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { audioManager } from '../audio/AudioManager';
import { ITEMS } from '../config/items';
import type { ItemId } from '../config/items';
import {
  addItemAt, buildOccupancyGrid, canPlaceItem, craftItems, getItemFootprint, GRID_COLS, GRID_ROWS,
  mergeAmmoStacks, reloadWeaponFromStack,
} from '../engine/gridLogic';
import type { InventoryItemInstance } from '../schemas/inventory';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';

interface Cell {
  row: number;
  col: number;
}

interface Drag {
  itemId: ItemId;
  instanceId?: string;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  grab: Cell;
  rotated: boolean;
  active: boolean;
}

type DropAction = 'move' | 'craft' | 'merge' | 'reload' | 'pending';

interface Drop extends Cell {
  action?: DropAction;
  targetId?: string;
}

function pointToCell(grid: HTMLDivElement, x: number, y: number): Cell | null {
  const bounds = grid.getBoundingClientRect();
  if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return null;
  return {
    row: Math.floor((y - bounds.top) * GRID_ROWS / bounds.height),
    col: Math.floor((x - bounds.left) * GRID_COLS / bounds.width),
  };
}

function occupiedDrop(items: InventoryItemInstance[], source: string, target: string): DropAction | undefined {
  if (craftItems(items, source, target).ok) return 'craft';
  if (mergeAmmoStacks(items, source, target).ok) return 'merge';
  if (reloadWeaponFromStack(items, source, target).ok) return 'reload';
  return undefined;
}

function describeDrop(grid: HTMLDivElement | null, drag: Drag): Drop | null {
  if (!grid || !drag.active) return null;
  const hover = pointToCell(grid, drag.x, drag.y);
  if (!hover) return null;
  const row = hover.row - drag.grab.row;
  const col = hover.col - drag.grab.col;
  const { items, pendingPickup } = useInventoryStore.getState();
  const placement = { row, col, rotated: drag.rotated };
  if (!drag.instanceId) {
    const fits = pendingPickup?.itemId === drag.itemId && addItemAt(items, pendingPickup, placement).ok;
    return { row, col, action: fits ? 'pending' : undefined };
  }
  const targetId = buildOccupancyGrid(items)[row]?.[col] ?? undefined;
  if (targetId && targetId !== drag.instanceId) {
    return { row, col, targetId, action: occupiedDrop(items, drag.instanceId, targetId) };
  }
  const fits = canPlaceItem(items, drag.itemId, row, col, drag.rotated, drag.instanceId);
  return { row, col, action: fits ? 'move' : undefined };
}

function rotateDrag(drag: Drag): Drag {
  const { width, height } = getItemFootprint(drag.itemId, drag.rotated);
  const { row, col } = drag.grab;
  const grab = drag.rotated ? { row: width - 1 - col, col: row } : { row: col, col: height - 1 - row };
  return { ...drag, rotated: !drag.rotated, grab };
}

function finishDrop(drop: Drop, drag: Drag): void {
  const inventory = useInventoryStore.getState();
  const { showToast } = useGameStore.getState();
  const { action, row, col, targetId } = drop;
  if (action === 'pending') {
    if (inventory.placePendingPickup(row, col, drag.rotated)) audioManager.playSfx('pickupChime');
    return;
  }
  const source = drag.instanceId;
  if (!source) return;
  if (action === 'move') inventory.moveOrRotate(source, row, col, drag.rotated);
  if (!targetId) return;
  if (action === 'craft' && inventory.craft(source, targetId)) {
    const result = useInventoryStore.getState().items.find(({ instanceId }) => instanceId === targetId);
    audioManager.playSfx('craftMix');
    if (result) showToast(`已合成 ${ITEMS[result.itemId].name}`);
  }
  if (action === 'merge' && inventory.mergeStacks(source, targetId)) showToast('已合并弹药');
  if (action === 'reload' && inventory.reloadFromAmmoStack(source, targetId)) {
    audioManager.playSfx('reloadClick');
    showToast('已装填弹匣');
  }
}

export function useInventoryDrag() {
  const grid = useRef<HTMLDivElement>(null);
  const current = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  useEffect(() => {
    const update = (next: Drag | null) => {
      current.current = next;
      setDrag(next);
    };
    const cancel = () => update(null);
    const move = (event: PointerEvent) => {
      const previous = current.current;
      if (!previous || previous.pointerId !== event.pointerId) return;
      const { clientX: x, clientY: y } = event;
      const active = previous.active || Math.hypot(x - previous.startX, y - previous.startY) >= 5;
      if (active) update({ ...previous, x, y, active });
    };
    const end = (event: PointerEvent) => {
      const previous = current.current;
      if (!previous || previous.pointerId !== event.pointerId) return;
      const released = { ...previous, x: event.clientX, y: event.clientY };
      const drop = describeDrop(grid.current, released);
      cancel();
      if (drop?.action) finishDrop(drop, released);
    };
    const keydown = (event: KeyboardEvent) => {
      const previous = current.current;
      if (event.code !== 'KeyR' || !previous) return;
      event.preventDefault();
      if (!event.repeat) update(rotateDrag({ ...previous, active: true }));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', keydown);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('blur', cancel);
    };
  }, []);

  function begin(event: ReactPointerEvent<HTMLButtonElement>, itemId: ItemId, item?: InventoryItemInstance): void {
    if (!event.isPrimary || event.button !== 0 || current.current) return;
    const { clientX: x, clientY: y } = event;
    const cell = grid.current ? pointToCell(grid.current, x, y) : null;
    const grab = cell && item ? { row: cell.row - item.row, col: cell.col - item.col } : { row: 0, col: 0 };
    current.current = {
      itemId, instanceId: item?.instanceId, pointerId: event.pointerId, startX: x, startY: y, x, y, grab,
      rotated: item?.rotated ?? false, active: false,
    };
  }

  const drop = drag ? describeDrop(grid.current, drag) : null;
  return { grid, drag, drop, begin };
}
