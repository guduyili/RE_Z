import { expect, it } from 'vitest';
import { calculateClearGrade } from '../grading';
import type { GameStats } from '../../schemas/game';

const stats: GameStats = {
  startedAtMs: 0, elapsedSec: 120.9, savesCount: 0, shotsFired: 10, shotsHit: 9, damageTakenCount: 0,
};

it.each([
  [{}, 'S'],
  [{ elapsedSec: 720.1 }, 'A'],
  [{ savesCount: 4 }, 'B'],
  [{ damageTakenCount: 11 }, 'C'],
  [{ shotsHit: 3 }, 'C'],
] as const)('uses all four thresholds for %o', (override, rank) => {
  expect(calculateClearGrade({ ...stats, ...override }).rank).toBe(rank);
});

it('formats elapsed time and accuracy, with a dash for zero shots', () => {
  expect(calculateClearGrade(stats)).toMatchObject({ elapsedText: '02:00', accuracyText: '90%' });
  expect(calculateClearGrade({ ...stats, elapsedSec: 3_725, shotsFired: 0, shotsHit: 0 }))
    .toEqual({ rank: 'C', elapsedText: '62:05', accuracyText: '--' });
  expect(calculateClearGrade({ ...stats, shotsFired: 0, shotsHit: 0 }).rank).toBe('S');
});
