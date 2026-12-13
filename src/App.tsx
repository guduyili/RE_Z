import { SceneRoot } from './scene/SceneRoot';
import { ClearSummaryModal, DocumentModal } from './ui/DocumentModal';
import { MapModal } from './ui/MapModal';
import { TouchControlsOverlay } from './ui/TouchControlsOverlay';
import { InventoryModal } from './ui/InventoryModal';
import { SafeKeypadModal } from './ui/SafeKeypadModal';
import { PerfOverlay } from './ui/PerfOverlay';
import { HudOverlay } from './ui/HudOverlay';
import { TitlePauseOverlay } from './ui/TitlePauseOverlay';

export function App() {
  return (
    <main className="game-shell">
      <SceneRoot />
      <HudOverlay />
      <TouchControlsOverlay />
      <MapModal />
      <TitlePauseOverlay />
      <InventoryModal />
      <SafeKeypadModal />
      <DocumentModal />
      <ClearSummaryModal />
      <PerfOverlay />
    </main>
  );
}
