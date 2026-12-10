import type { GameStats } from '../schemas/game';

const gradeThresholds = [
  { rank: 'S', seconds: 12 * 60, saves: 1, hitsTaken: 2, accuracy: 0.75 },
  { rank: 'A', seconds: 20 * 60, saves: 3, hitsTaken: 5, accuracy: 0.60 },
  { rank: 'B', seconds: 37 * 60, saves: 6, hitsTaken: 10, accuracy: 0.40 },
] as const;

export function calculateClearGrade(stats: GameStats) {
  const { elapsedSec, savesCount, damageTakenCount, shotsFired, shotsHit } = stats;
  const accuracy = shotsFired > 0 ? shotsHit / shotsFired : null;
  const rank = gradeThresholds.find((grade) => elapsedSec <= grade.seconds
    && savesCount <= grade.saves && damageTakenCount <= grade.hitsTaken
    && (accuracy === null || accuracy >= grade.accuracy))?.rank ?? 'C';
  const wholeSeconds = Math.floor(elapsedSec);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    rank,
    elapsedText: `${pad(Math.floor(wholeSeconds / 60))}:${pad(wholeSeconds % 60)}`,
    accuracyText: accuracy === null ? '--' : `${Math.round(accuracy * 100)}%`,
  };
}
