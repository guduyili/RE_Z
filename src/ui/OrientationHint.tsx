import { useState } from 'react';

export function OrientationHint() {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <aside className="orientation-hint" role="note" aria-label="横屏建议">
      <p>建议横屏游玩《冷库 04 号》，以便更清晰地观察走廊与操作触屏按键。</p>
      <button className="game-button" type="button" onClick={() => setDismissed(true)}>继续竖屏</button>
    </aside>
  );
}
