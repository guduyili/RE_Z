import { useState } from 'react';
import { audioManager } from '../audio/AudioManager';
import { WEAPONS } from '../config/combat';
import { ITEMS } from '../config/items';
import type { ItemDefinition } from '../config/items';
import { buildOccupancyGrid, getItemFootprint } from '../engine/gridLogic';
import { runtimeState } from '../engine/runtimeState';
import { isWeaponId } from '../schemas/inventory';
import type { InventoryItemInstance, PendingPickup } from '../schemas/inventory';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { closeGameModal } from './sessionActions';
import { useInventoryDrag } from './useInventoryDrag';

const noDrop = { width: 0, height: 0 };

function InventoryGrid({ items, selectedId, select, dragState }: {
  items: InventoryItemInstance[];
  selectedId: string | null;
  select: (id: string) => void;
  dragState: ReturnType<typeof useInventoryDrag>;
}) {
  const { grid, drag, drop, begin } = dragState;
  const footprint = drag ? getItemFootprint(drag.itemId, drag.rotated) : noDrop;
  return (
    <div className="inventory-grid" aria-label="4 行 6 列巡检背包" data-testid="inv-grid" ref={grid}>
      {buildOccupancyGrid(items).flatMap((cells, row) => cells.map((id, col) => {
        const highlighted = drop && row >= drop.row && row < drop.row + footprint.height
          && col >= drop.col && col < drop.col + footprint.width;
        return <div key={`${row}-${col}`} data-testid={`inv-cell-${row}-${col}`} data-occupied={id !== null}
          data-drop={highlighted ? (drop.action ? 'valid' : 'invalid') : undefined}
          style={{ gridArea: `${row + 1} / ${col + 1}` }} aria-hidden="true" />;
      }))}
      {items.map((item) => {
        const definition = ITEMS[item.itemId];
        const { width, height } = getItemFootprint(item.itemId, item.rotated);
        return (
          <button type="button" className="inventory-item" key={item.instanceId}
            data-testid={`inv-item-${item.itemId}`} data-category={definition.category}
            data-dragging={drag?.instanceId === item.instanceId} aria-pressed={selectedId === item.instanceId}
            style={{ gridArea: `${item.row + 1} / ${item.col + 1} / span ${height} / span ${width}` }}
            onPointerDown={(event) => begin(event, item.itemId, item)}
            onClick={() => select(item.instanceId)}>
            <span>{definition.name}</span>
            <small>{item.loadedAmmo === undefined ? `×${item.quantity}` : `${item.loadedAmmo} 发`}</small>
          </button>
        );
      })}
    </div>
  );
}

function itemDescription(item: InventoryItemInstance, definition: ItemDefinition): string {
  switch (definition.category) {
    case 'weapon': return '装备后可射击。将匹配弹药拖到武器上即可装填。';
    case 'ammo': return '可拖至同类弹药合并，或拖至匹配武器装填。';
    case 'key': return item.itemId === 'key_fuse' ? '用于恢复 R05 配电箱供电。' : '与供电一起解锁 R01 撤离门。';
    case 'consumable': {
      if (definition.damageReduction) return `恢复 ${definition.heal} HP，并在 15 秒内降低受到的伤害。`;
      return definition.heal ? `使用后恢复 ${definition.heal} HP。可与其他草药合成。` : '与绿草药合成，单独使用无效。';
    }
  }
}

function notifyAction(action: () => boolean, success: string, failure: string): void {
  useGameStore.getState().showToast(action() ? success : failure);
}

function reloadItem(item: InventoryItemInstance): void {
  if (!useInventoryStore.getState().reloadWeaponById(item.instanceId)) {
    useGameStore.getState().showToast('弹匣已满或缺少匹配弹药');
    return;
  }
  audioManager.playSfx('reloadClick');
  useGameStore.getState().showToast('已装填弹匣');
}

function equipItem(item: InventoryItemInstance): void {
  if (!isWeaponId(item.itemId)) return;
  runtimeState.reloadCooldownRemaining = 0;
  const game = useGameStore.getState();
  game.equipWeapon(item.itemId);
  game.showToast(`已装备 ${ITEMS[item.itemId].name}`);
}

function ItemDetails({ item, storage }: { item: InventoryItemInstance | undefined; storage: boolean }) {
  if (!item) return <div className="inventory-details">选择物品查看详情，拖拽时按 <kbd>R</kbd> 旋转。</div>;
  const definition: ItemDefinition = ITEMS[item.itemId];
  const size = getItemFootprint(item.itemId, item.rotated);
  const { useHerb, moveOrRotate, moveToStorage, discardItem } = useInventoryStore.getState();
  const weapon = isWeaponId(item.itemId) ? WEAPONS[item.itemId] : null;
  const isKey = definition.category === 'key';

  return (
    <div className="inventory-details">
      <div className="inventory-detail-heading"><h3>{definition.name}</h3>
        <small>{size.width} × {size.height} 格{weapon && ` · 弹匣 ${item.loadedAmmo ?? 0}/${weapon.magazineSize}`}</small>
      </div>
      <p>{itemDescription(item, definition)}</p>
      <div className="dialog-actions inventory-actions">
        {definition.category === 'consumable' && definition.heal && (
          <button type="button" className="game-button" data-testid="inv-btn-use"
            onClick={() => notifyAction(() => useHerb(item.instanceId), '已使用草药', '当前无法使用草药')}>使用</button>
        )}
        {weapon && <>
          <button type="button" className="game-button" onClick={() => equipItem(item)}>装备</button>
          <button type="button" className="game-button" onClick={() => reloadItem(item)}>装填</button>
        </>}
        <button type="button" className="game-button" data-testid="inv-btn-rotate"
          onClick={() => notifyAction(() => moveOrRotate(item.instanceId, item.row, item.col, !item.rotated),
            '已旋转 90°', '旋转后会重叠或越界')}>旋转 90°</button>
        {storage && <button type="button" className="game-button" data-testid="inv-btn-store"
          onClick={() => notifyAction(() => moveToStorage(item.instanceId),
            '已存入储物箱', '储物箱空间不足')}>存入储物箱</button>}
        <button type="button" className="game-button" disabled={isKey}
          title={isKey ? '关键道具不可丢弃' : undefined}
          onClick={() => notifyAction(() => discardItem(item.instanceId), '已丢弃物品', '无法丢弃该物品')}>丢弃</button>
      </div>
      {isKey && <small className="inventory-key-note">关键道具不可丢弃</small>}
    </div>
  );
}

function StoragePanel({ items }: { items: InventoryItemInstance[] }) {
  return (
    <aside className="inventory-storage" data-testid="inv-storage-panel" aria-labelledby="inventory-storage-title">
      <h3 id="inventory-storage-title">R04 储物铁箱</h3>
      {items.length === 0 && <p>铁箱内没有物品。</p>}
      <ul>
        {items.map(({ instanceId, itemId, quantity, loadedAmmo }) => (
          <li key={instanceId}>
            <span>{ITEMS[itemId].name}<small>{loadedAmmo === undefined ? `×${quantity}` : `弹匣 ${loadedAmmo} 发`}</small></span>
            <button type="button" className="game-button" data-testid={`inv-btn-take-${itemId}`}
              onClick={() => notifyAction(() => useInventoryStore.getState().takeFromStorage(instanceId),
                '已取出物品', '背包空间不足')}>取出</button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function PendingPanel({ pending, begin }: {
  pending: PendingPickup;
  begin: ReturnType<typeof useInventoryDrag>['begin'];
}) {
  const name = ITEMS[pending.itemId].name;
  const claim = () => {
    const inventory = useInventoryStore.getState();
    if (inventory.autoClaimPendingPickup()) {
      audioManager.playSfx('pickupChime');
      useGameStore.getState().showToast(`已拾取 ${name}`);
      return;
    }
    const remaining = useInventoryStore.getState().pendingPickup?.quantity ?? 0;
    useGameStore.getState().showToast(remaining < pending.quantity ? `仍有 ${remaining} 件待整理` : '背包空间不足');
  };
  return (
    <div className="inventory-pending" data-testid="inv-pending">
      <span>背包空间不足</span>
      <button type="button" className="inventory-pending-item"
        onPointerDown={(event) => begin(event, pending.itemId)} title="拖到背包中放置">
        {name} ×{pending.quantity}
      </button>
      <div className="dialog-actions inventory-actions">
        <button type="button" className="game-button" data-testid="inv-btn-claim-pending" onClick={claim}>放入空位</button>
        <button type="button" className="game-button" onClick={() => {
          useInventoryStore.getState().returnPendingPickupToWorld();
          useGameStore.getState().showToast('已放回原地');
        }}>放回原地</button>
      </div>
    </div>
  );
}

function InventoryPanel({ storage }: { storage: boolean }) {
  const items = useInventoryStore((state) => state.items);
  const storageItems = useInventoryStore((state) => state.storageItems);
  const pending = useInventoryStore((state) => state.pendingPickup);
  const [selectedId, select] = useState<string | null>(null);
  const dragState = useInventoryDrag();
  const { drag, drop } = dragState;
  const selected = items.find(({ instanceId }) => instanceId === selectedId);

  return (
    <div className="game-modal">
      <section className="game-dialog inventory-dialog" data-storage={storage} data-testid="inventory-modal"
        role="dialog" aria-modal="true" aria-labelledby="inventory-title">
        <header className="dialog-heading">
          <h2 id="inventory-title">巡检背包</h2>
          <button className="game-button" type="button" data-testid="inv-close" onClick={closeGameModal}>返回巡检 <kbd>Tab</kbd></button>
        </header>
        <div className="inventory-layout">
          {storage && <StoragePanel items={storageItems} />}
          <div className="inventory-pack">
            <InventoryGrid items={items} selectedId={selectedId} select={select} dragState={dragState} />
            {pending && <PendingPanel key={pending.itemId} pending={pending} begin={dragState.begin} />}
            <ItemDetails item={selected} storage={storage} />
          </div>
        </div>
      </section>
      {drag && <div className="inventory-drag-ghost" aria-hidden="true" data-valid={Boolean(drop?.action)}
        style={{ left: drag.x, top: drag.y }}>
        <strong>{ITEMS[drag.itemId].name}</strong><small>{drag.rotated ? '90°' : '0°'} · <kbd>R</kbd> 旋转</small>
      </div>}
    </div>
  );
}

export function InventoryModal() {
  const mode = useGameStore((state) => state.mode);
  if (mode !== 'INVENTORY' && mode !== 'STORAGE') return null;
  return <InventoryPanel storage={mode === 'STORAGE'} />;
}
