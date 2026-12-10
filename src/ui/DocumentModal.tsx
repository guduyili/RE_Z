import { DOCUMENTS } from '../config/documents';
import { ROOMS } from '../config/level';
import { calculateClearGrade } from '../engine/grading';
import { useGameStore } from '../store/useGameStore';
import { closeGameModal, restartInspection } from './sessionActions';

export function DocumentModal() {
  const docId = useGameStore((state) => state.mode === 'DOCUMENT' ? state.activeDocumentId : null);
  if (!docId) return null;
  const doc = DOCUMENTS[docId];
  return (
    <div className="game-modal">
      <article className="game-dialog document-dialog" role="dialog" aria-modal="true" aria-labelledby="document-title"
        data-testid="document-modal">
        <header className="document-heading">
          <p>{doc.room} {ROOMS[doc.room].name} <span>{doc.date}</span></p>
          <h2 id="document-title" data-testid="document-title">{doc.title}</h2>
        </header>
        <div className="document-body">{doc.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</div>
        <aside className="document-clue">
          <h3>巡检线索</h3><p data-testid="document-clue">{doc.clue}</p>
        </aside>
        <button type="button" className="game-button" data-testid="document-close" onClick={closeGameModal}>
          返回巡检 <kbd>Tab</kbd>
        </button>
      </article>
    </div>
  );
}

export function ClearSummaryModal() {
  const stats = useGameStore((state) => state.mode === 'CLEAR' ? state.stats : null);
  if (!stats) return null;
  const { rank, elapsedText, accuracyText } = calculateClearGrade(stats);
  return (
    <div className="game-modal">
      <section className="game-dialog clear-dialog" role="dialog" aria-modal="true" aria-labelledby="clear-title"
        data-testid="clear-modal">
        <header className="clear-heading">
          <div><p>1998.12.18 / B2 巡检结案</p><h2 id="clear-title">撤离成功</h2></div>
          <div className="clear-stamp" aria-label={`评级 ${rank}`} data-testid="clear-rank">{rank}</div>
        </header>
        <dl className="clear-stats">
          <div><dt>通关耗时</dt><dd>{elapsedText}</dd></div>
          <div><dt>存档次数</dt><dd>{stats.savesCount}</dd></div>
          <div><dt>命中率</dt><dd>{accuracyText}</dd></div>
          <div><dt>受击次数</dt><dd>{stats.damageTakenCount}</dd></div>
        </dl>
        <p className="clear-epilogue">主任亲手切断了电源，把自己和夜班全员锁进地下二层。他知道感染已进入换气系统，要把它留在这里。</p>
        <button type="button" className="game-button game-button-primary" data-testid="clear-restart" onClick={restartInspection}>
          重新巡检
        </button>
      </section>
    </div>
  );
}
