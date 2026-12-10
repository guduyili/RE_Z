import { SceneRoot } from './scene/SceneRoot';
import { ClearSummaryModal, DocumentModal } from './ui/DocumentModal';
import { InventoryModal } from './ui/InventoryModal';
import { SafeKeypadModal } from './ui/SafeKeypadModal';
import { HudOverlay } from './ui/HudOverlay';
import { TitlePauseOverlay } from './ui/TitlePauseOverlay';

export function App() {
  return (
    <main className="game-shell">
      <SceneRoot />
      <HudOverlay />
      <TitlePauseOverlay />
      <InventoryModal />
      <SafeKeypadModal />
      <DocumentModal />
      <ClearSummaryModal />
    </main>
  );
}
