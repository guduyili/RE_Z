import { useEffect, useRef } from 'react';
import { runtimeState } from '../engine/runtimeState';
import { useGraphicsStore } from '../store/useGraphicsStore';

export function PerfOverlay() {
  const enabled = useGraphicsStore((state) => state.perfOverlayEnabled);
  const summary = useRef<HTMLSpanElement>(null);
  const calls = useRef<HTMLSpanElement>(null);
  const tris = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    let next = 0;
    const draw = (now: number) => {
      if (now >= next && summary.current && calls.current && tris.current) {
        next = now + 250;
        const stats = runtimeState.perfStats;
        summary.current.textContent = `${stats.fps} FPS · 几何体 ${stats.geometries} · 纹理 ${stats.textures}`;
        calls.current.textContent = `Draw Calls ${stats.drawCalls}`;
        calls.current.dataset.over = String(stats.drawCalls >= 100);
        tris.current.textContent = `Tris ${stats.triangles.toLocaleString('zh-CN')}`;
        tris.current.dataset.over = String(stats.triangles >= 150_000);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [enabled]);
  if (!enabled) return null;
  return (
    <aside className="perf-overlay" data-testid="perf-overlay" aria-label="性能监控">
      <span ref={summary} />
      <span ref={calls} />
      <span ref={tris} />
    </aside>
  );
}
