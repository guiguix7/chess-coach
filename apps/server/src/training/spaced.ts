/**
 * Repetição espaçada (Fase 4).
 *
 * Cada exercício tem um nível = número de acertos consecutivos (0..5).
 * Acertar avança o nível e aplica o intervalo [1, 3, 7, 14, 30] dias.
 * Errar zera o nível e agenda nova tentativa em 1 dia. Ver docs/TRAINING.md.
 */

export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;
export const MAX_LEVEL = REVIEW_INTERVALS_DAYS.length;

const DAY_MS = 24 * 60 * 60 * 1000;

export function intervalDaysForLevel(level: number): number {
  const index = Math.min(Math.max(level, 1), MAX_LEVEL) - 1;
  return REVIEW_INTERVALS_DAYS[index]!;
}

export function nextLevelFor(currentLevel: number, correct: boolean): number {
  if (!correct) return 0;
  return Math.min(currentLevel + 1, MAX_LEVEL);
}

export function scheduleAfter(
  correct: boolean,
  newLevel: number,
  now: Date,
): { dueAt: string; intervalDays: number } {
  const intervalDays = correct ? intervalDaysForLevel(newLevel) : 1;
  return {
    dueAt: new Date(now.getTime() + intervalDays * DAY_MS).toISOString(),
    intervalDays,
  };
}
