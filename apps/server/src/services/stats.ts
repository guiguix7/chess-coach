import type { Side } from '../analysis/metrics.js';
import type { Db } from '../db.js';
import { ENGINE_LEVELS } from '../engine/stockfish.js';
import { CATEGORY_LABELS, type TrainingCategory } from '../training/puzzles.js';
import type { AnalysisReport } from './analysis.js';

export type ResultForPlayer = 'win' | 'draw' | 'loss';

export interface StatsOverview {
  generatedAt: string;
  games: {
    total: number;
    finished: number;
    inProgress: number;
    wins: number;
    draws: number;
    losses: number;
    byColor: { color: Side; games: number; wins: number; draws: number; losses: number }[];
    byLevel: {
      elo: number | null;
      label: string;
      calibrated: boolean;
      games: number;
      wins: number;
      draws: number;
      losses: number;
      scorePct: number | null;
    }[];
  };
  analysis: {
    analyzedGames: number;
    playerMoves: number;
    averageAccuracy: number | null;
    averageCpLoss: number | null;
    byPhase: {
      phase: 'opening' | 'middlegame' | 'endgame';
      moves: number;
      accuracy: number | null;
      averageCpLoss: number | null;
    }[];
    errors: { inaccuracy: number; mistake: number; blunder: number; decisiveBlunder: number };
  };
  training: {
    attempts: number;
    correct: number;
    wrong: number;
    accuracy: number | null;
    averageTimeMs: number | null;
    activeDays: number;
    currentStreakDays: number;
    byCategory: {
      category: TrainingCategory;
      label: string;
      attempts: number;
      correct: number;
      accuracy: number | null;
    }[];
  };
  activity: {
    weekStart: string;
    games: number;
    analyses: number;
    trainingAttempts: number;
  }[];
  timeline: {
    gameId: string;
    title: string;
    playedAt: string;
    playerColor: Side;
    engineLevel: number | null;
    resultForPlayer: ResultForPlayer | null;
    playerAccuracy: number | null;
    moveCount: number;
    hasAnalysis: boolean;
  }[];
}

interface GameRow {
  id: string;
  created_at: string;
  player_color: Side;
  engine_level: number | null;
  white_name: string;
  black_name: string;
  result: string | null;
  move_count: number;
}

const PHASES: readonly ('opening' | 'middlegame' | 'endgame')[] = ['opening', 'middlegame', 'endgame'];

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function resultFor(game: GameRow, result: string | null): ResultForPlayer | null {
  if (!result || result === '*') return null;
  if (result === '1/2-1/2') return 'draw';
  return (result === '1-0' && game.player_color === 'w') || (result === '0-1' && game.player_color === 'b')
    ? 'win'
    : 'loss';
}

/** Dias consecutivos com tentativa de treino, terminando hoje ou ontem. */
function currentStreak(dayKeysDesc: string[], now: Date): number {
  if (dayKeysDesc.length === 0) return 0;
  const set = new Set(dayKeysDesc);
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayKey = cursor.toISOString().slice(0, 10);
  const yesterday = new Date(cursor.getTime() - 86_400_000).toISOString().slice(0, 10);
  if (!set.has(todayKey) && !set.has(yesterday)) return 0;
  if (!set.has(todayKey)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (set.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function statsOverview(db: Db, now: Date = new Date()): StatsOverview {
  const nowIso = now.toISOString();
  const games = db
    .prepare(
      'SELECT id, created_at, player_color, engine_level, white_name, black_name, result, move_count FROM games ORDER BY created_at DESC, rowid DESC',
    )
    .all() as unknown as GameRow[];

  // Resultados gerais e por cor/nível.
  const byColorMap = new Map<Side, { games: number; wins: number; draws: number; losses: number }>([
    ['w', { games: 0, wins: 0, draws: 0, losses: 0 }],
    ['b', { games: 0, wins: 0, draws: 0, losses: 0 }],
  ]);
  const byLevelMap = new Map<
    number | null,
    { games: number; wins: number; draws: number; losses: number }
  >();
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let finished = 0;
  for (const game of games) {
    const color = byColorMap.get(game.player_color)!;
    color.games += 1;
    if (!byLevelMap.has(game.engine_level)) {
      byLevelMap.set(game.engine_level, { games: 0, wins: 0, draws: 0, losses: 0 });
    }
    const levelBucket = byLevelMap.get(game.engine_level)!;
    levelBucket.games += 1;
    const outcome = resultFor(game, game.result);
    if (outcome) {
      finished += 1;
      if (outcome === 'win') {
        wins += 1;
        color.wins += 1;
        levelBucket.wins += 1;
      } else if (outcome === 'draw') {
        draws += 1;
        color.draws += 1;
        levelBucket.draws += 1;
      } else {
        losses += 1;
        color.losses += 1;
        levelBucket.losses += 1;
      }
    }
  }

  // Análise: usa a análise concluída mais recente de cada partida.
  const analysisRows = db
    .prepare(
      "SELECT game_id, result_json FROM analyses WHERE status = 'done' AND result_json IS NOT NULL ORDER BY created_at DESC, rowid DESC",
    )
    .all() as unknown as { game_id: string; result_json: string }[];
  const reportByGame = new Map<string, AnalysisReport>();
  for (const row of analysisRows) {
    if (reportByGame.has(row.game_id)) continue;
    try {
      reportByGame.set(row.game_id, JSON.parse(row.result_json) as AnalysisReport);
    } catch {
      // relatório ilegível é ignorado
    }
  }
  const gameById = new Map(games.map((game) => [game.id, game]));
  let playerMoves = 0;
  let accuracySum = 0;
  let cpLossSum = 0;
  let analyzedGames = 0;
  const phaseAgg = new Map<
    'opening' | 'middlegame' | 'endgame',
    { moves: number; accuracySum: number; cpLossSum: number }
  >(PHASES.map((phase) => [phase, { moves: 0, accuracySum: 0, cpLossSum: 0 }]));
  const errors = { inaccuracy: 0, mistake: 0, blunder: 0, decisiveBlunder: 0 };
  const playerAccuracyByGame = new Map<string, number>();
  for (const [gameId, report] of reportByGame) {
    const game = gameById.get(gameId);
    if (!game) continue;
    analyzedGames += 1;
    const summary = game.player_color === 'w' ? report.summary.white : report.summary.black;
    if (summary.moves > 0) {
      accuracySum += summary.accuracy;
      cpLossSum += summary.averageCpLoss;
      playerAccuracyByGame.set(gameId, summary.accuracy);
    }
    for (const move of report.moves) {
      if (move.side !== game.player_color) continue;
      playerMoves += 1;
      const bucket = phaseAgg.get(move.phase)!;
      bucket.moves += 1;
      bucket.accuracySum += move.accuracy;
      bucket.cpLossSum += move.centipawnLoss;
      const cls = move.classification;
      if (cls === 'inaccuracy') errors.inaccuracy += 1;
      else if (cls === 'mistake') errors.mistake += 1;
      else if (cls === 'blunder') errors.blunder += 1;
      else if (cls === 'decisive-blunder') errors.decisiveBlunder += 1;
    }
  }

  // Treino.
  const attemptRow = db
    .prepare(
      'SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct, AVG(time_ms) AS avg_time FROM puzzle_attempts',
    )
    .get() as unknown as { total: number; correct: number; avg_time: number | null };
  const totalAttempts = Number(attemptRow.total);
  const correctAttempts = Number(attemptRow.correct);
  const dayRows = db
    .prepare(
      "SELECT DISTINCT substr(created_at, 1, 10) AS day FROM puzzle_attempts ORDER BY day DESC",
    )
    .all() as unknown as { day: string }[];
  const dayKeys = dayRows.map((row) => row.day);
  const categoryRows = db
    .prepare(
      `SELECT p.category AS category, COUNT(*) AS attempts, COALESCE(SUM(a.correct), 0) AS correct
       FROM puzzle_attempts a
       JOIN puzzles p ON p.id = a.puzzle_id
       GROUP BY p.category`,
    )
    .all() as unknown as { category: TrainingCategory; attempts: number; correct: number }[];

  // Atividade: 8 semanas móveis de 7 dias, da mais antiga para a atual.
  const weekMs = 7 * 86_400_000;
  const activity: StatsOverview['activity'] = [];
  const gameTimes = games.map((game) => new Date(game.created_at).getTime());
  const analysisTimes = db
    .prepare("SELECT created_at FROM analyses WHERE status = 'done'")
    .all() as unknown as { created_at: string }[];
  const attemptTimes = db
    .prepare('SELECT created_at FROM puzzle_attempts')
    .all() as unknown as { created_at: string }[];
  const inRange = (iso: string, start: number, end: number) => {
    const value = new Date(iso).getTime();
    return value >= start && value < end;
  };
  for (let index = 7; index >= 0; index--) {
    const end = now.getTime() - index * weekMs;
    const start = end - weekMs;
    activity.push({
      weekStart: new Date(start).toISOString(),
      games: gameTimes.filter((value) => value >= start && value < end).length,
      analyses: analysisTimes.filter((row) => inRange(row.created_at, start, end)).length,
      trainingAttempts: attemptTimes.filter((row) => inRange(row.created_at, start, end)).length,
    });
  }

  // Linha do tempo: últimas 12 partidas finalizadas.
  const timeline: StatsOverview['timeline'] = games
    .filter((game) => resultFor(game, game.result) !== null)
    .slice(0, 12)
    .map((game) => ({
      gameId: game.id,
      title: `${game.white_name} x ${game.black_name}`,
      playedAt: game.created_at,
      playerColor: game.player_color,
      engineLevel: game.engine_level,
      resultForPlayer: resultFor(game, game.result),
      playerAccuracy: playerAccuracyByGame.has(game.id)
        ? round1(playerAccuracyByGame.get(game.id)!)
        : null,
      moveCount: game.move_count,
      hasAnalysis: reportByGame.has(game.id),
    }));

  const byLevel = [...byLevelMap.entries()]
    .map(([elo, bucket]) => {
      const level = ENGINE_LEVELS.find((item) => item.elo === elo);
      const decided = bucket.wins + bucket.draws + bucket.losses;
      return {
        elo,
        label: elo === null ? 'Sem nível' : (level?.label ?? `Nível ${elo}`),
        calibrated: level?.calibrated ?? false,
        games: bucket.games,
        wins: bucket.wins,
        draws: bucket.draws,
        losses: bucket.losses,
        scorePct: decided > 0 ? round1(((bucket.wins + 0.5 * bucket.draws) / decided) * 100) : null,
      };
    })
    .sort((a, b) => (a.elo ?? 0) - (b.elo ?? 0));

  return {
    generatedAt: nowIso,
    games: {
      total: games.length,
      finished,
      inProgress: games.length - finished,
      wins,
      draws,
      losses,
      byColor: (['w', 'b'] as const).map((color) => ({
        color,
        ...byColorMap.get(color)!,
      })),
      byLevel,
    },
    analysis: {
      analyzedGames,
      playerMoves,
      averageAccuracy: analyzedGames > 0 ? round1(accuracySum / analyzedGames) : null,
      averageCpLoss: analyzedGames > 0 ? round1(cpLossSum / analyzedGames) : null,
      byPhase: PHASES.map((phase) => {
        const bucket = phaseAgg.get(phase)!;
        return {
          phase,
          moves: bucket.moves,
          accuracy: bucket.moves > 0 ? round1(bucket.accuracySum / bucket.moves) : null,
          averageCpLoss: bucket.moves > 0 ? round1(bucket.cpLossSum / bucket.moves) : null,
        };
      }),
      errors,
    },
    training: {
      attempts: totalAttempts,
      correct: correctAttempts,
      wrong: totalAttempts - correctAttempts,
      accuracy: totalAttempts > 0 ? round1((correctAttempts / totalAttempts) * 100) : null,
      averageTimeMs: attemptRow.avg_time === null ? null : Math.round(Number(attemptRow.avg_time)),
      activeDays: dayKeys.length,
      currentStreakDays: currentStreak(dayKeys, now),
      byCategory: categoryRows
        .map((row) => ({
          category: row.category,
          label: CATEGORY_LABELS[row.category] ?? row.category,
          attempts: Number(row.attempts),
          correct: Number(row.correct),
          accuracy:
            Number(row.attempts) > 0 ? round1((Number(row.correct) / Number(row.attempts)) * 100) : null,
        }))
        .sort((a, b) => b.attempts - a.attempts || a.label.localeCompare(b.label, 'pt-BR')),
    },
    activity,
    timeline,
  };
}
