import { ITEMS } from '../config/items';
import { buildOccupancyGrid, GRID_COLS, GRID_ROWS } from '../engine/gridLogic';
import { requestGamePointerLock } from '../scene/pointerLock';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';

function start(): void {
  useGameStore.getState().startGame();
  void requestGamePointerLock();
}

function restart(): void {
  useInventoryStore.getState().resetInventory();
  useGameStore.getState().resetGame();
  start();
}

function resume(): void {
  useGameStore.getState().setMode('PLAYING');
  void requestGamePointerLock();
}

function closeInventory(): void {
  useGameStore.getState().toggleInventory();
  if (useGameStore.getState().mode === 'PLAYING') void requestGamePointerLock();
}

function TitleScreen() {
  return (
    <section className="title-screen" aria-labelledby="game-title">
      <div className="title-copy">
        <p className="title-location">东港生物样本中转站 / 地下二层</p>
        <h1 id="game-title">冷库 04 号<span className="title-separator">：</span><span className="title-subtitle">停电 37 分钟</span></h1>
        <button className="game-button game-button-primary" type="button" onClick={start}>开始巡检</button>
      </div>
      <dl className="title-controls">
        <div><dt>WASD / Shift</dt><dd>移动 / 疾跑</dd></div>
        <div><dt>右键 / 左键</dt><dd>举枪 / 开火</dd></div>
        <div><dt>E / F / R</dt><dd>交互 / 手电 / 装填</dd></div>
        <div><dt>Tab / P</dt><dd>背包 / 暂停</dd></div>
      </dl>
    </section>
  );
}

function InventoryPreview() {
  const items = useInventoryStore((state) => state.items);
  const pending = useInventoryStore((state) => state.pendingPickup);
  const grid = buildOccupancyGrid(items);
  return (
    <section className="game-dialog inventory-preview" aria-labelledby="inventory-title">
      <header className="dialog-heading">
        <h2 id="inventory-title">巡检背包</h2><span>{GRID_COLS} × {GRID_ROWS}</span>
      </header>
      <div className="inventory-grid" aria-label="背包占用">
        {grid.flatMap((row, rowIndex) => row.map((id, colIndex) => (
          <div key={`${rowIndex}-${colIndex}`} data-occupied={id !== null}
            style={{ gridArea: `${rowIndex + 1} / ${colIndex + 1}` }} />
        )))}
        {items.map((item) => {
          const definition = ITEMS[item.itemId];
          const width = item.rotated ? definition.height : definition.width;
          const height = item.rotated ? definition.width : definition.height;
          return (
            <div className="inventory-item" key={item.instanceId} data-category={definition.category}
              style={{ gridArea: `${item.row + 1} / ${item.col + 1} / span ${height} / span ${width}` }}>
              <span>{definition.name}</span>
              <small>{item.loadedAmmo === undefined ? `×${item.quantity}` : `${item.loadedAmmo} 发`}</small>
            </div>
          );
        })}
      </div>
      {pending && <p className="inventory-pending">待拾取 {ITEMS[pending.itemId].name} ×{pending.quantity}</p>}
      <button className="game-button" type="button" onClick={closeInventory}><kbd>Tab / I</kbd> 返回巡检</button>
    </section>
  );
}

export function TitlePauseOverlay() {
  const mode = useGameStore((state) => state.mode);
  if (mode === 'TITLE') return <TitleScreen />;
  if (mode === 'PLAYING') return null;

  return (
    <div className="game-modal">
      {mode === 'INVENTORY' ? <InventoryPreview /> : (
        <section className="game-dialog" aria-labelledby="pause-title">
          <header className="dialog-heading">
            <h2 id="pause-title">{mode === 'GAMEOVER' ? '巡检终止' : mode === 'CLEAR' ? '撤离成功' : '巡检暂停'}</h2>
          </header>
          <div className="dialog-actions">
            {mode !== 'GAMEOVER' && mode !== 'CLEAR' &&
              <button className="game-button game-button-primary" type="button" onClick={resume}>继续巡检</button>}
            <button className="game-button" type="button" onClick={restart}>重新开始</button>
          </div>
        </section>
      )}
    </div>
  );
}
