import { useEffect, useRef, useState } from 'react';
import { audioManager } from '../audio/AudioManager';
import { SAFE_CODE } from '../config/documents';
import { SAFE_CONTENTS_R03 } from '../config/level';
import { takePropLoot } from '../scene/whiteboxLoot';
import { useGameStore } from '../store/useGameStore';
import { closeGameModal, lockPlayingView } from './sessionActions';

const digits = '1234567890';

function unlockSafe(): void {
  const game = useGameStore.getState();
  if (game.mode !== 'KEYPAD' || game.flags.r03SafeOpened) return;
  audioManager.playSfx('safeUnlock');
  game.openSafe();
  game.closeModal();
  takePropLoot(SAFE_CONTENTS_R03);
  lockPlayingView();
}

function KeypadPanel() {
  const [code, setCode] = useState('');
  const [errorCount, setErrorCount] = useState(0);
  const panel = useRef<HTMLElement>(null);

  const enterDigit = (digit: string) => {
    audioManager.playSfx('keypadBeep');
    setErrorCount(0);
    setCode((previous) => previous.length < SAFE_CODE.length ? previous + digit : previous);
  };

  const clear = () => {
    audioManager.playSfx('keypadBeep');
    setCode('');
    setErrorCount(0);
  };

  const confirm = (attempt: string) => {
    if (attempt === SAFE_CODE) {
      unlockSafe();
      return;
    }
    audioManager.playSfx('keypadError');
    setErrorCount((count) => count + 1);
  };

  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      const { key } = event;
      if (/^[0-9]$/.test(key)) enterDigit(key);
      else if (key === 'Enter') confirm(code);
      else if (key === 'Backspace') {
        audioManager.playSfx('keypadBeep');
        setCode((previous) => previous.slice(0, -1));
        setErrorCount(0);
      } else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [code]);

  const digitButton = (digit: string) => (
    <button key={digit} type="button" className="game-button keypad-digit" data-testid={`keypad-digit-${digit}`}
      onClick={() => enterDigit(digit)}>{digit}</button>
  );

  return (
    <div className="game-modal">
      <section className="game-dialog keypad-dialog" role="dialog" aria-modal="true" aria-labelledby="keypad-title"
        data-testid="safe-keypad-modal" ref={panel} tabIndex={-1}>
        <header className="dialog-heading">
          <h2 id="keypad-title">R03 档案室密码箱</h2>
        </header>
        <div key={errorCount} className="keypad-display" data-error={errorCount > 0}>
          <span data-testid="keypad-display" aria-label="已输入的四位密码">{code || '····'}</span>
        </div>
        <div className="keypad-feedback">
          {errorCount > 0 ? <span role="alert" data-testid="keypad-error">
            {code.length === SAFE_CODE.length ? '密码错误，请核对样本编号。' : '请输入四位密码。'}
          </span> : <span>输入四位密码</span>}
        </div>
        <div className="keypad-buttons">
          {[...digits.slice(0, -1)].map(digitButton)}
          <button type="button" className="game-button" data-testid="keypad-clear" onClick={clear}>清除</button>
          {digitButton('0')}
          <button type="button" className="game-button game-button-primary" data-testid="keypad-submit"
            onClick={() => confirm(code)}>确认</button>
        </div>
        <button type="button" className="game-button keypad-close" data-testid="keypad-close" onClick={closeGameModal}>
          返回巡检 <kbd>Tab</kbd>
        </button>
      </section>
    </div>
  );
}

export function SafeKeypadModal() {
  const mode = useGameStore((state) => state.mode);
  return mode === 'KEYPAD' ? <KeypadPanel /> : null;
}
