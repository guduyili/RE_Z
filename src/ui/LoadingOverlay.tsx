import { getLoadingProgress, useLoadingStore } from '../store/useLoadingStore';

export function LoadingOverlay() {
  const levelReady = useLoadingStore((state) => state.levelReady);
  const propsReady = useLoadingStore((state) => state.propsReady);
  const shadersCompiled = useLoadingStore((state) => state.shadersCompiled);
  const { percent, label, ready } = getLoadingProgress({ levelReady, propsReady, shadersCompiled });
  if (ready) return null;

  return (
    <aside className="loading-overlay" data-testid="loading-overlay" data-ready={String(ready)} aria-live="polite">
      <div className="loading-header">
        <span>{label}</span>
        <strong>{percent}%</strong>
      </div>
      <div className="loading-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${percent / 100})` }} />
      </div>
    </aside>
  );
}
