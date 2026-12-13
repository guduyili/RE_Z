import { useEffect, useRef } from 'react';
import { audioManager } from '../audio/AudioManager';
import { EMERGENCY_SHOVE, WEAPONS } from '../config/combat';
import { ITEMS } from '../config/items';
import { ROOMS } from '../config/level';
import { GRAPPLE_SECONDS } from '../engine/immersion';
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

function drawGrapple(prompt: HTMLDivElement | null): void {
  if (!prompt) return;
  const { grapple } = runtimeState;
  const hide = !grapple.active || useGameStore.getState().mode !== 'PLAYING';
  if (prompt.hidden !== hide) prompt.hidden = hide;
  if (!hide) prompt.style.setProperty('--remaining', String(grapple.remaining / GRAPPLE_SECONDS));
}

function drawDanger(pulse: HTMLDivElement | null, now: number): void {
  if (!pulse) return;
  const { mode, healthStatus } = useGameStore.getState();
  const hidePulse = mode !== 'PLAYING' || healthStatus !== 'DANGER';
  if (pulse.hidden !== hidePulse) pulse.hidden = hidePulse;
  if (hidePulse) {
    runtimeState.lastHeartbeatMs = -Infinity;
    drawDamageFlash(pulse, 0);
    return;
  }
  if (now - runtimeState.lastHeartbeatMs >= 1050) {
    runtimeState.lastHeartbeatMs = now;
    audioManager.playSfx('heartbeat');
  }
  const age = now - runtimeState.lastHeartbeatMs;
  const first = Math.exp(-age / 210);
  const second = age < 210 ? 0 : Math.exp(-(age - 210) / 145);
  drawDamageFlash(pulse, 0.22 + 0.55 * first + 0.33 * second);
}

interface HitMarkerDisplay {
  hit: typeof runtimeState.lastHitMarker;
  shownAtMs: number;
}

function drawHitMarker(element: HTMLDivElement | null, display: HitMarkerDisplay): void {
  if (!element) return;
  const hit = runtimeState.lastHitMarker;
  const now = performance.now();
  if (!hit?.hitZone) {
    display.hit = null;
  } else if (hit !== display.hit) {
    display.hit = hit;
    // Anchor fade to the first painted frame so slow frames (>240ms) never skip hit feedback completely.
    display.shownAtMs = now - hit.atMs < 2_000 ? now : -Infinity;
  }
  const age = display.hit ? now - display.shownAtMs : Infinity;
  if (!display.hit?.hitZone || age >= 240) {
    if (!element.hidden) {
      element.hidden = true;
      delete element.dataset.zone;
    }
    return;
  }
  const opacity = 1 - age / 240;
  element.dataset.zone = display.hit.hitZone;
  element.style.opacity = String(opacity);
  element.style.transform = `translate(-50%, -50%) scale(${0.88 + opacity * 0.34})`;
  element.hidden = false;
}

function drawCrosshair(element: HTMLDivElement | null, needsLock: boolean): void {
  if (!element) return;
  const { isAiming, isFocused, isPointerLocked, crosshairRadiusPx, weaponKick } = runtimeState;
  element.hidden = !isAiming || (!isPointerLocked && needsLock);
  element.style.setProperty('--radius', `${(crosshairRadiusPx + 7 * weaponKick).toFixed(2)}px`);
  element.dataset.focused = String(isFocused);
}

function drawShoveCooldown(meter: HTMLSpanElement | null, label: HTMLSpanElement | null): void {
  const shoveCooldownRemaining = runtimeState.grapple.active ? 0 : runtimeState.shoveCooldownRemaining;
  const progress = 1 - shoveCooldownRemaining / EMERGENCY_SHOVE.cooldownSec;
  if (meter) meter.style.transform = `scaleX(${progress})`;
  if (!label) return;
  const text = shoveCooldownRemaining > 0 ? `${shoveCooldownRemaining.toFixed(1)} 秒` : '就绪';
  if (label.textContent !== text) label.textContent = text;
}

function useRuntimeHud(scheme: ReturnType<typeof selectEffectiveControlScheme>) {
  const needsLock = requiresPointerLock(scheme);
  const hitMarker = useRef<HTMLDivElement>(null);
  const crosshair = useRef<HTMLDivElement>(null);
  const cooldown = useRef<HTMLSpanElement>(null);
  const cooldownText = useRef<HTMLSpanElement>(null);
  const lockPrompt = useRef<HTMLButtonElement>(null);
  const interaction = useRef<HTMLDivElement>(null);
  const reload = useRef<HTMLSpanElement>(null);
  const damageFlash = useRef<HTMLDivElement>(null);
  const grapple = useRef<HTMLDivElement>(null);
  const danger = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let nextInteractionCheck = 0;
    const hitDisplay: HitMarkerDisplay = { hit: null, shownAtMs: -Infinity };
    const draw = (now: number) => {
      const { reloadCooldownRemaining, pointerLockNeedsClick, playerHurtFlash } = runtimeState;
      drawHitMarker(hitMarker.current, hitDisplay);
      drawDamageFlash(damageFlash.current, playerHurtFlash);
      drawGrapple(grapple.current);
      drawDanger(danger.current, now);
      drawCrosshair(crosshair.current, needsLock);
      drawShoveCooldown(cooldown.current, cooldownText.current);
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

  return { hitMarker, crosshair, cooldown, cooldownText, lockPrompt, interaction, reload, damageFlash, grapple, danger };
}

function Reticle({ refs }: { refs: ReturnType<typeof useRuntimeHud> }) {
  return (
    <>
      <div className="hud-crosshair" ref={refs.crosshair} aria-hidden="true" hidden>
        <i /><i /><i /><i />
      </div>
      <div className="hud-hit-marker" data-testid="hud-hit-marker" ref={refs.hitMarker} aria-hidden="true" hidden>
        <i /><i /><i /><i />
      </div>
    </>
  );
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
      <Reticle refs={refs} />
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
        <div className="hud-danger-pulse" data-testid="hud-danger-pulse" ref={refs.danger} aria-hidden="true" hidden />
        <div className="hud-damage-flash" data-testid="hud-damage-flash" ref={refs.damageFlash} aria-hidden="true" />
        <div className="hud-grapple" data-testid="hud-grapple-prompt" ref={refs.grapple} hidden>
          {scheme === 'touch' ? '按推击挣脱！' : '按 V / Space 推击挣脱！'}
          <div className="hud-meter" aria-hidden="true"><span /></div>
        </div>
        {playing && <PlayingHud refs={refs} scheme={scheme} />}
      </div>
      <HudToast />
    </>
  );
}
