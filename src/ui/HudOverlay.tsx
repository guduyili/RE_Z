import { useEffect, useRef } from 'react';
import { audioManager } from '../audio/AudioManager';
import { EMERGENCY_SHOVE, WEAPONS } from '../config/combat';
import { ITEMS } from '../config/items';
import { ROOMS } from '../config/level';
import { runtimeState } from '../engine/runtimeState';
import { requestGamePointerLock } from '../scene/pointerLock';
import { getWhiteboxInteraction } from '../scene/whiteboxInteractions';
import { requiresPointerLock, selectEffectiveControlScheme, useControlStore } from '../store/useControlStore';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';

function drawDamageFlash(element: HTMLDivElement | null, pulse: number): void {
  if (!element) return;
  const opacity = String(Math.round(pulse * 1_000) / 1_000);
  if (element.style.opacity !== opacity) element.style.opacity = opacity;
}

function useRuntimeHud(scheme: ReturnType<typeof selectEffectiveControlScheme>) {
  const needsLock = requiresPointerLock(scheme);
  const crosshair = useRef<HTMLDivElement>(null);
  const cooldown = useRef<HTMLSpanElement>(null);
  const cooldownText = useRef<HTMLSpanElement>(null);
  const lockPrompt = useRef<HTMLButtonElement>(null);
  const interaction = useRef<HTMLDivElement>(null);
  const reload = useRef<HTMLSpanElement>(null);
  const damageFlash = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let nextInteractionCheck = 0;
    const draw = (now: number) => {
      const { isAiming, isFocused, crosshairRadiusPx, shoveCooldownRemaining, reloadCooldownRemaining,
        pointerLockNeedsClick, isPointerLocked, weaponKick, playerHurtFlash } = runtimeState;
      drawDamageFlash(damageFlash.current, playerHurtFlash);
      if (crosshair.current) {
        crosshair.current.hidden = !isAiming || (!isPointerLocked && needsLock);
        crosshair.current.style.setProperty('--radius', `${(crosshairRadiusPx + 7 * weaponKick).toFixed(2)}px`);
        crosshair.current.dataset.focused = String(isFocused);
      }
      const progress = 1 - shoveCooldownRemaining / EMERGENCY_SHOVE.cooldownSec;
      if (cooldown.current) cooldown.current.style.transform = `scaleX(${progress})`;
      if (cooldownText.current) {
        const text = shoveCooldownRemaining > 0 ? `${shoveCooldownRemaining.toFixed(1)} 秒` : '就绪';
        if (cooldownText.current.textContent !== text) cooldownText.current.textContent = text;
      }
      if (reload.current) reload.current.hidden = reloadCooldownRemaining === 0;
      if (lockPrompt.current) lockPrompt.current.hidden = !needsLock || !pointerLockNeedsClick;
      if (interaction.current && now >= nextInteractionCheck) {
        nextInteractionCheck = now + 80;
        const nearby = getWhiteboxInteraction();
        const text = nearby ? `${nearby.perform && scheme !== 'touch' ? '[E] ' : ''}${nearby.label}` : '';
        interaction.current.hidden = !nearby;
        if (interaction.current.textContent !== text) interaction.current.textContent = text;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [needsLock, scheme]);

  return { crosshair, cooldown, cooldownText, lockPrompt, interaction, reload, damageFlash };
}

function PlayingHud({ refs, scheme }: {
  refs: ReturnType<typeof useRuntimeHud>;
  scheme: ReturnType<typeof selectEffectiveControlScheme>;
}) {
  const hp = useGameStore((state) => state.hp);
  const status = useGameStore((state) => state.healthStatus);
  const room = useGameStore((state) => state.currentRoom);
  const weapon = useGameStore((state) => state.equippedWeapon);
  const flashlightOn = useGameStore((state) => state.flashlightOn);
  const items = useInventoryStore((state) => state.items);
  const { ammoItemId } = WEAPONS[weapon];
  const magazine = items.find(({ itemId }) => itemId === weapon)?.loadedAmmo ?? 0;
  const reserve = items.reduce((sum, item) => sum + (item.itemId === ammoItemId ? item.quantity : 0), 0);

  return (
    <>
      <div className="hud-crosshair" ref={refs.crosshair} aria-hidden="true" hidden>
        <i /><i /><i /><i />
      </div>
      <div className="hud-left">
        <div className="hud-room"><span>{room}</span> {ROOMS[room].name}</div>
        <div className="hud-health" data-status={status}>
          <HealthWaveform />
          <strong>{status}</strong>
          <span className="hud-hp">{Math.ceil(hp)} <small>HP</small></span>
        </div>
      </div>
      <div className="hud-right">
        <div className="hud-weapon">
          <span>{ITEMS[weapon].name}</span>
          <div aria-label={`弹匣 ${magazine}，备弹 ${reserve}`} className="hud-ammo">
            <strong>{String(magazine).padStart(2, '0')}</strong><span>/ {String(reserve).padStart(2, '0')}</span>
          </div>
        </div>
        {scheme === 'mouse' && <div className="hud-combat-controls">按住右键举枪 · 左键开火 · R 换弹 · 1/2 切枪</div>}
        {scheme !== 'touch' && (
          <div className="hud-combat-controls hud-keyboard-controls" data-trackpad={scheme === 'trackpad'}>
            Q 切换举枪 · J 开火 · 方向键视角 · M 地图
            {scheme === 'trackpad' && <span>按住拖动转向 · 轻点开火</span>}
          </div>
        )}
        <div className="hud-tools">
          <span>{scheme !== 'touch' && <kbd>F</kbd>} 手电 {flashlightOn ? '开启' : '关闭'}</span>
          <span ref={refs.reload} hidden>装填中</span>
        </div>
        <div className="hud-shove">
          <span>{scheme !== 'touch' && <kbd>V</kbd>} 枪托推击</span><span ref={refs.cooldownText}>就绪</span>
          <div className="hud-meter" aria-hidden="true"><span ref={refs.cooldown} /></div>
        </div>
      </div>
      <div className="hud-interaction" data-testid="hud-interaction" ref={refs.interaction} hidden />
      <button type="button" className="hud-lock" ref={refs.lockPrompt} hidden
        onClick={() => { void requestGamePointerLock(); }}>
        点击画面恢复视角锁定
      </button>
    </>
  );
}

const waveform = 'M0 19H12l4-5 4 5h6l4-14 6 28 5-14h6l4-4 4 4h17';

function HealthWaveform() {
  return (
    <svg className="hud-pulse" viewBox="0 0 72 36" aria-hidden="true" fill="none">
      <path className="hud-pulse-trace" d={waveform} />
      <path className="hud-pulse-scan" d={waveform} pathLength="100" />
    </svg>
  );
}

function HudToast() {
  const message = useGameStore((state) => state.toastMessage);
  const id = useGameStore((state) => state.toastId);
  useEffect(() => {
    if (message === null) return;
    const timer = window.setTimeout(() => {
      const game = useGameStore.getState();
      if (game.toastId === id) game.clearToast();
    }, 3_600);
    return () => window.clearTimeout(timer);
  }, [message, id]);
  return message === null ? null : <div key={id} className="hud-toast" role="status">{message}</div>;
}

export function HudOverlay() {
  const playing = useGameStore((state) => state.mode === 'PLAYING');
  const room = useGameStore((state) => state.currentRoom);
  const scheme = useControlStore(selectEffectiveControlScheme);
  const refs = useRuntimeHud(scheme);
  useEffect(() => { audioManager.syncRoomAmbience(room); }, [room]);
  return (
    <>
      <div className="game-hud">
        <div className="hud-damage-flash" data-testid="hud-damage-flash" ref={refs.damageFlash} aria-hidden="true" />
        {playing && <PlayingHud refs={refs} scheme={scheme} />}
      </div>
      <HudToast />
    </>
  );
}
