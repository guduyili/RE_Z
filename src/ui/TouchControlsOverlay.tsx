import { useEffect, useRef } from 'react';
import type { PointerEvent, ReactNode, RefObject } from 'react';
import { clearVirtualInput, runtimeState } from '../engine/runtimeState';
import { equipPlayerWeapon } from '../scene/playerActions';
import { getWhiteboxInteraction } from '../scene/whiteboxInteractions';
import { selectEffectiveControlScheme, useControlStore } from '../store/useControlStore';
import { useGameStore } from '../store/useGameStore';

type TouchPointer = PointerEvent<HTMLDivElement>;
type PointerOrigin = { id: number; x: number; y: number };

function capturePointer(event: TouchPointer): PointerOrigin {
  event.currentTarget.setPointerCapture(event.pointerId);
  return { id: event.pointerId, x: event.clientX, y: event.clientY };
}

function useTouchPointer(
  onMove: (event: TouchPointer, origin: PointerOrigin) => void, onRelease?: () => void,
) {
  const origin = useRef<PointerOrigin>(null);
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;
  const clear = () => {
    origin.current = null;
    releaseRef.current?.();
  };
  useEffect(() => {
    const onBlur = () => {
      origin.current = null;
      releaseRef.current?.();
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, []);
  const onPointerDown = (event: TouchPointer) => {
    if (!origin.current && event.button === 0) origin.current = capturePointer(event);
  };
  const onPointerMove = (event: TouchPointer) => {
    if (origin.current?.id === event.pointerId) onMove(event, origin.current);
  };
  const release = (event: TouchPointer) => { if (origin.current?.id === event.pointerId) clear(); };
  return { handlers: {
    onPointerDown, onPointerMove, onPointerUp: release, onPointerCancel: release, onLostPointerCapture: release,
  } };
}

function Joystick() {
  const thumb = useRef<HTMLDivElement>(null);
  const radius = useRef(1);
  const { handlers } = useTouchPointer((event, origin) => {
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    const length = Math.max(radius.current, Math.hypot(dx, dy));
    const moveX = dx / length;
    const moveY = -dy / length;
    const virtual = runtimeState.virtualInput;
    virtual.moveX = moveX;
    virtual.moveY = moveY;
    virtual.sprint = moveY >= 0.88 && Math.abs(moveX) <= 0.35;
    if (thumb.current) thumb.current.style.transform = `translate(${moveX * radius.current}px, ${-moveY * radius.current}px)`;
  }, () => {
    Object.assign(runtimeState.virtualInput, { moveX: 0, moveY: 0, sprint: false });
    if (thumb.current) thumb.current.style.transform = '';
  });

  return (
    <div className="touch-joystick" data-testid="touch-joystick" aria-label="移动摇杆" {...handlers}
      onPointerDown={(event) => {
        radius.current = event.currentTarget.clientWidth * 0.36;
        handlers.onPointerDown(event);
      }}>
      <div className="touch-joystick-thumb" ref={thumb} />
    </div>
  );
}

function Lookpad() {
  const { handlers } = useTouchPointer((event, previous) => {
    const virtual = runtimeState.virtualInput;
    virtual.lookYawDelta -= (event.clientX - previous.x) * 0.004;
    virtual.lookPitchDelta -= (event.clientY - previous.y) * 0.004;
    previous.x = event.clientX;
    previous.y = event.clientY;
  });

  return <div className="touch-lookpad" data-testid="touch-lookpad" aria-label="滑动转向" {...handlers} />;
}

interface TouchButtonProps {
  name: string;
  children: ReactNode;
  action: (button: HTMLButtonElement) => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  disabled?: boolean;
  pressed?: boolean;
}

function TouchButton({ name, children, action, buttonRef, disabled, pressed }: TouchButtonProps) {
  return (
    <button className={`touch-button touch-${name}`} type="button" data-testid={`touch-btn-${name}`}
      ref={buttonRef} disabled={disabled} aria-pressed={pressed}
      onPointerDown={(event) => {
        // An independent finger can activate a control while the joystick has another pointer captured.
        if (event.button === 0) action(event.currentTarget);
      }}
      onClick={(event) => {
        if (event.detail === 0) action(event.currentTarget);
      }}>{children}</button>
  );
}

function fireTouchShot(): void {
  if (runtimeState.virtualInput.aimActive || runtimeState.isAiming) runtimeState.virtualInput.shotQueued = true;
  else useGameStore.getState().showToast('请先点击「举枪」按钮，再点击「开火」');
}

function TouchCombatButtons() {
  const aim = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const reset = () => aim.current?.setAttribute('aria-pressed', 'false');
    window.addEventListener('blur', reset);
    return () => window.removeEventListener('blur', reset);
  }, []);

  return (
    <div className="touch-combat">
      <TouchButton name="shove" action={() => { runtimeState.virtualInput.shoveQueued = true; }}>推击</TouchButton>
      <TouchButton name="reload" action={() => { runtimeState.virtualInput.reloadQueued = true; }}>换弹</TouchButton>
      <TouchButton name="aim" buttonRef={aim} pressed={false} action={(button) => {
        const input = runtimeState.virtualInput;
        input.aimActive = !input.aimActive;
        button.setAttribute('aria-pressed', String(input.aimActive));
      }}>举枪</TouchButton>
      <TouchButton name="fire" action={fireTouchShot}>开火</TouchButton>
    </div>
  );
}

function TouchInteractButton() {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let frame = 0;
    let lastCheck = -Infinity;
    const check = (now: number) => {
      if (button.current && now - lastCheck >= 80) {
        const nearby = getWhiteboxInteraction();
        const label = nearby?.label ?? '';
        if (button.current.title !== label) button.current.title = label;
        const disabled = !nearby?.perform;
        if (button.current.disabled !== disabled) button.current.disabled = disabled;
        lastCheck = now;
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <TouchButton name="interact" buttonRef={button} disabled
      action={() => getWhiteboxInteraction()?.perform?.()}>交互</TouchButton>
  );
}

function TouchControls() {
  useEffect(() => () => clearVirtualInput(), []);
  return (
    <div className="touch-controls" aria-label="触屏控制">
      <Lookpad />
      <Joystick />
      <div className="touch-utility">
        <TouchButton name="flashlight" action={() => useGameStore.getState().toggleFlashlight()}>手电</TouchButton>
        <TouchButton name="weapon" action={() => equipPlayerWeapon(
          useGameStore.getState().equippedWeapon === 'wpn_pistol' ? 'wpn_shotgun' : 'wpn_pistol',
        )}>切枪</TouchButton>
        <TouchButton name="inventory" action={() => useGameStore.getState().toggleInventory()}>背包</TouchButton>
        <TouchButton name="map" action={() => useGameStore.getState().toggleMap()}>地图</TouchButton>
        <TouchButton name="pause" action={() => useGameStore.getState().togglePause()}>暂停</TouchButton>
      </div>
      <TouchInteractButton />
      <TouchCombatButtons />
    </div>
  );
}

export function TouchControlsOverlay() {
  const mode = useGameStore((state) => state.mode);
  const scheme = useControlStore(selectEffectiveControlScheme);
  return mode === 'PLAYING' && scheme === 'touch' ? <TouchControls /> : null;
}
