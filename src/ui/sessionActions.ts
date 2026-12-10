import { audioManager } from '../audio/AudioManager';
import { requestGamePointerLock } from '../scene/pointerLock';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';

export function lockPlayingView(): void {
  if (useGameStore.getState().mode === 'PLAYING') void requestGamePointerLock();
}

export function closeGameModal(): void {
  useGameStore.getState().closeModal();
  lockPlayingView();
}

export function startInspection(): void {
  const game = useGameStore.getState();
  audioManager.unlock(game.currentRoom);
  game.startGame();
  lockPlayingView();
}

export function resumeInspection(): void {
  const game = useGameStore.getState();
  audioManager.unlock(game.currentRoom);
  game.setMode('PLAYING');
  lockPlayingView();
}

export function restartInspection(): void {
  useInventoryStore.getState().resetInventory();
  useGameStore.getState().resetGame();
  startInspection();
}
