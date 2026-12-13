import { useState } from 'react';
import { audioManager } from '../audio/AudioManager';
import { selectEffectiveControlScheme, useControlStore } from '../store/useControlStore';
import type { ControlScheme } from '../store/useControlStore';
import { useGameStore } from '../store/useGameStore';
import { getQualitySettings, useGraphicsStore } from '../store/useGraphicsStore';
import { restartInspection, resumeInspection, startInspection } from './sessionActions';

function TitleScreen() {
  return (
    <section className="title-screen" aria-labelledby="game-title">
      <div className="title-copy">
        <p className="title-location">东港生物样本中转站 / 地下二层</p>
        <h1 id="game-title">冷库 04 号<span className="title-separator">：</span><span className="title-subtitle">停电 37 分钟</span></h1>
        <button className="game-button game-button-primary" type="button" onClick={startInspection}>开始巡检</button>
      </div>
      <dl className="title-controls">
        <div><dt>WASD / Shift</dt><dd>移动 / 疾跑</dd></div>
        <div><dt>右键 / 左键</dt><dd>举枪 / 开火</dd></div>
        <div><dt>E / F / R</dt><dd>交互 / 手电 / 装填</dd></div>
        <div><dt>Tab / P</dt><dd>背包 / 暂停</dd></div>
        <div><dt>Q / J / M</dt><dd>切换举枪 / 无鼠标开火 / 地图</dd></div>
      </dl>
    </section>
  );
}

const controlLabels: Record<ControlScheme, string> = {
  auto: '自动', mouse: '鼠标', trackpad: '触控板', touch: '触屏',
};

function ControlSettings() {
  const { controlScheme, aimMode, cycleControlScheme, toggleAimMode } = useControlStore();
  const mouse = useControlStore(selectEffectiveControlScheme) === 'mouse';
  return (
    <>
      <button className="game-button" type="button" data-testid="btn-cycle-control" onClick={cycleControlScheme}>
        操作方式：<span>{controlLabels[controlScheme]}</span>
      </button>
      <button className="game-button" type="button" data-testid="btn-toggle-aim-mode"
        title="触控板与触屏使用切换举枪" disabled={!mouse} onClick={toggleAimMode}>
        举枪方式：<span>{mouse && aimMode === 'hold' ? '按住' : '切换'}</span>
      </button>
    </>
  );
}

function PausePanel({ gameOver }: { gameOver: boolean }) {
  const {
    qualityPreset, cycleQualityPreset, postFxEnabled, togglePostFx, perfOverlayEnabled, togglePerfOverlay,
  } = useGraphicsStore();
  const [muted, setMuted] = useState(() => audioManager.isMuted());
  return (
    <div className="game-modal">
      <section className="game-dialog pause-dialog" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <header className="dialog-heading">
          <h2 id="pause-title">{gameOver ? '巡检终止' : '巡检暂停'}</h2>
        </header>
        <div className="dialog-actions">
          {!gameOver && <>
            <button className="game-button game-button-primary" type="button" onClick={resumeInspection}>继续巡检</button>
            <ControlSettings />
            <button className="game-button" type="button" data-testid="btn-cycle-quality" onClick={cycleQualityPreset}>
              画面画质：<span>{getQualitySettings(qualityPreset).label}</span>
            </button>
            <button className="game-button" type="button" data-testid="btn-toggle-postfx"
              aria-pressed={postFxEnabled} onClick={togglePostFx}>
              画面后处理：<span>{postFxEnabled ? '开启' : '关闭'}</span>
            </button>
            <button className="game-button" type="button" data-testid="btn-toggle-perf" title="F3"
              aria-pressed={perfOverlayEnabled} onClick={togglePerfOverlay}>
              性能监控：<span>{perfOverlayEnabled ? '开启' : '关闭'}</span>
            </button>
            <button className="game-button" type="button" aria-pressed={muted} onClick={() => setMuted(audioManager.toggleMute())}>
              静音 <span>{muted ? '开启' : '关闭'}</span>
            </button>
          </>}
          <button className="game-button" type="button" onClick={restartInspection}>重新开始</button>
        </div>
      </section>
    </div>
  );
}

export function TitlePauseOverlay() {
  const mode = useGameStore((state) => state.mode);
  if (mode === 'TITLE') return <TitleScreen />;
  if (mode === 'PAUSED' || mode === 'GAMEOVER') return <PausePanel gameOver={mode === 'GAMEOVER'} />;
  return null;
}
