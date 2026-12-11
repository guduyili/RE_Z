import { useEffect, useId, useRef, useState } from 'react';
import { PASSAGES, ROOMS } from '../config/level';
import type { RoomId } from '../config/level';
import { getDoorMapStatuses, getRoomMapStatuses } from '../engine/mapStatus';
import type { RoomMapStatus } from '../engine/mapStatus';
import { runtimeState } from '../engine/runtimeState';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { closeGameModal } from './sessionActions';

type RoomArea = (typeof ROOMS)[RoomId]['areas'][number];
const roomAreas = Object.values(ROOMS).flatMap(({ areas }) => areas);
const minX = Math.min(...roomAreas.map((area) => area.minX)) - 1;
const maxX = Math.max(...roomAreas.map((area) => area.maxX)) + 1;
const minZ = Math.min(...roomAreas.map((area) => area.minZ)) - 1;
const maxZ = Math.max(...roomAreas.map((area) => area.maxZ)) + 1;
const mapViewBox = `${minX} ${minZ} ${maxX - minX} ${maxZ - minZ}`;

function roomOutline(areas: readonly RoomArea[]): string {
  const [main, wing] = areas;
  if (!main) return '';
  if (!wing) return `M${main.minX},${main.minZ}H${main.maxX}V${main.maxZ}H${main.minX}Z`;
  return `M${wing.minX},${wing.minZ}H${main.maxX}V${main.maxZ}H${main.minX}V${wing.maxZ}H${wing.minX}Z`;
}

function MapRoom({ room, selected, select }: { room: RoomMapStatus; selected: boolean; select: () => void }) {
  const { roomId, name, status, isSafeRoom } = room;
  const [main] = ROOMS[roomId].areas;
  if (!main) return null;
  const x = (main.minX + main.maxX) / 2;
  const z = (main.minZ + main.maxZ) / 2;
  return (
    <g role="button" tabIndex={0} aria-label={`${roomId} ${name}`} aria-pressed={selected}
      className="map-room" data-status={status} data-testid={`map-room-${roomId}`} onClick={select}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        select();
      }}>
      <path d={roomOutline(ROOMS[roomId].areas)} />
      <text x={x} y={z} textAnchor="middle">{roomId}</text>
      {isSafeRoom && <text className="map-safe-label" x={x} y={z + 1} textAnchor="middle">安全屋</text>}
    </g>
  );
}

function MapPassages() {
  return PASSAGES.map(({ id, position: [x, , z], width, axis }) => {
    const dx = axis === 'x' ? width / 2 : 0;
    const dz = axis === 'z' ? width / 2 : 0;
    return <line className="map-passage" key={id} x1={x - dx} x2={x + dx} y1={z - dz} y2={z + dz} />;
  });
}

function MapDoors({ doors }: { doors: ReturnType<typeof getDoorMapStatuses> }) {
  return doors.map(({ doorId, name, position: [x, , z], isOpen, label }) => (
    <g key={doorId} transform={`translate(${x} ${z})`} className="map-door" data-open={isOpen}
      data-testid={`map-door-${doorId}`} role="img" aria-label={`${name} · ${label}`}>
      <title>{name} · {label}</title>
      <circle r="0.47" />
      <path d={isOpen ? 'M-.23 0l.16 .16 .3 -.32' : 'M-.19 0h.38v.22h-.38z M-.12 0v-.1a.12 .12 0 0 1 .24 0V0'} />
    </g>
  ));
}

function MapRoomDetails({ room }: { room: RoomMapStatus }) {
  return (
    <aside className="map-details" aria-live="polite">
      <h3>{room.roomId} {room.name}</h3>
      {room.isCurrent && <p className="map-current-label">当前位置</p>}
      {room.remainingCount > 0 ? (
        <>
          <p>剩余 {room.remainingCount} 项</p>
          <ul>{room.remainingHints.map((hint) => <li key={hint}>{hint}</li>)}</ul>
        </>
      ) : <p>已搜查完毕</p>}
    </aside>
  );
}

function MapPanel() {
  const flags = useGameStore((state) => state.flags);
  const currentRoom = useGameStore((state) => state.currentRoom);
  const returned = useInventoryStore((state) => state.returnedLoot);
  const hasRedCard = useInventoryStore((state) => state.items.some(({ itemId }) => itemId === 'key_card_red'));
  const rooms = getRoomMapStatuses(flags, returned, currentRoom);
  const [selected, select] = useState(currentRoom);
  const selectedRoom = rooms.find(({ roomId }) => roomId === selected);
  const [{ x, z, yaw }] = useState(() => ({ ...runtimeState.playerPosition, yaw: runtimeState.yaw }));
  const grid = useId();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);

  return (
    <div className="game-modal">
      <section className="game-dialog map-dialog" ref={panel} tabIndex={-1} role="dialog"
        aria-modal="true" aria-labelledby="map-title" data-testid="map-modal">
        <header className="dialog-heading">
          <h2 id="map-title">B2 平面地图</h2>
          <button className="game-button" type="button" onClick={closeGameModal}>关闭 <kbd>[M / Tab]</kbd></button>
        </header>
        <div className="map-layout">
          <svg className="map-blueprint" viewBox={mapViewBox} aria-label="地下二层房间与通道">
            <defs>
              <pattern id={grid} width="1" height="1" patternUnits="userSpaceOnUse">
                <path d="M0 1V0H1" fill="none" stroke="#33515e" strokeWidth="0.04" />
              </pattern>
            </defs>
            <rect x={minX} y={minZ} width={maxX - minX} height={maxZ - minZ} fill={`url(#${grid})`} />
            {rooms.map((room) => <MapRoom key={room.roomId} room={room}
              selected={selected === room.roomId} select={() => select(room.roomId)} />)}
            <MapPassages />
            <MapDoors doors={getDoorMapStatuses(flags, hasRedCard)} />
            <g className="map-player" transform={`translate(${x} ${z}) rotate(${-yaw * 180 / Math.PI})`}
              aria-label="玩家位置与朝向" role="img">
              <path d="M0 -.98l.28 .5h-.56z" />
              <circle r=".31" />
            </g>
          </svg>
          {selectedRoom && <MapRoomDetails room={selectedRoom} />}
        </div>
        <footer className="map-legend">
          <span data-status="incomplete">待搜查</span>
          <span data-status="cleared">已搜查</span>
          <span className="map-legend-player">玩家</span>
        </footer>
      </section>
    </div>
  );
}

export function MapModal() {
  const open = useGameStore((state) => state.mode === 'MAP');
  return open ? <MapPanel /> : null;
}
