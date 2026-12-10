import { SceneRoot } from './scene/SceneRoot';
import { HudOverlay } from './ui/HudOverlay';
import { TitlePauseOverlay } from './ui/TitlePauseOverlay';

export function App() {
  return (
    <main className="game-shell">
      <SceneRoot />
      <HudOverlay />
      <TitlePauseOverlay />
    </main>
  );
}
