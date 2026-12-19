import { Chess } from 'chess.js';
import type { Side } from '../analysis/metrics.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { CURATED_PUZZLES, LESSONS, OPENINGS } from '../training/content.js';
import { CATEGORY_LABELS, syncOwnErrorPuzzles, type TrainingCategory } from '../training/puzzles.js';
import { nextLevelFor, scheduleAfter } from '../training/spaced.js';

export type PuzzleSource = 'own-error' | 'curated';
export type LastResult = 'correct' | 'wrong';

export interface PuzzleRow {
  id: string;
  source: PuzzleSource;
  category: TrainingCategory;
  title: string;
  objective: string;
  hint: string;
  fen: string;
  solution_json: string;
  alternatives_json: string | null;
  explanation: string;
  concept: string;
  difficulty: number;
  side_to_move: Side;
  dedupe_key: string;
  origin_game_id: string | null;
  origin_analysis_id: string | null;
  origin_ply: number | null;
  created_at: string;
}

interface JoinedPuzzleRow extends PuzzleRow {
  pp_level: number;
  pp_due_at: string;
  pp_last_result: LastResult | null;
  pp_correct_count: number;
  pp_wrong_count: number;
}

interface ProgressRow {
  puzzle_id: string;
  level: number;
  due_at: string;
  last_result: LastResult | null;
  last_reviewed_at: string | null;
  correct_count: number;
  wrong_count: number;
  created_at: string;
  updated_at: string;
}

export interface PuzzleProgress {
  level: number;
  dueAt: string;
  due: boolean;
  lastResult: LastResult | null;
  correctCount: number;
  wrongCount: number;
}

export interface PuzzleMeta {
  id: string;
  source: PuzzleSource;
  category: TrainingCategory;
  categoryLabel: string;
  title: string;
  objective: string;
  hint: string;
  concept: string;
  fen: string;
  sideToMove: Side;
  difficulty: number;
  solutionLength: number;
  createdAt: string;
  originGameId: string | null;
  originPly: number | null;
  progress: PuzzleProgress;
}

export interface ProgressUpdate {
  level: number;
  dueAt: string;
  intervalDays: number;
  lastResult: LastResult;
  correctCount: number;
  wrongCount: number;
}

export type PuzzleOutcome =
  | { status: 'continue'; reply: string; final: boolean }
  | {
      status: 'solved' | 'wrong';
      solution: string[];
      /** Primeiros lances alternativos aceitos (igualmente vencedores). */
      alternatives: string[];
      explanation: string;
      concept: string;
      progress: ProgressUpdate;
    }
  | {
      status: 'revealed';
      solution: string[];
      alternatives: string[];
      explanation: string;
      concept: string;
      progress: ProgressUpdate;
    };

export interface PuzzleFilters {
  due?: boolean;
  category?: TrainingCategory;
  source?: PuzzleSource;
  limit?: number;
}

export interface TrainingOverview {
  generatedAt: string;
  totals: { puzzles: number; ownErrors: number; curated: number; dueNow: number };
  attempts: {
    total: number;
    correct: number;
    wrong: number;
    accuracy: number | null;
    averageTimeMs: number | null;
    last24h: number;
  };
  categories: {
    category: TrainingCategory;
    label: string;
    total: number;
    due: number;
    correct: number;
    wrong: number;
    accuracy: number | null;
  }[];
  recent: { puzzleId: string; title: string; correct: boolean; timeMs: number | null; createdAt: string }[];
}

function toMeta(row: JoinedPuzzleRow, nowIso: string): PuzzleMeta {
  let solutionLength = 1;
  try {
    const parsed = JSON.parse(row.solution_json) as unknown;
    if (Array.isArray(parsed)) solutionLength = parsed.length;
  } catch {
    solutionLength = 1;
  }
  return {
    id: row.id,
    source: row.source,
    category: row.category,
    categoryLabel: CATEGORY_LABELS[row.category] ?? row.category,
    title: row.title,
    objective: row.objective,
    hint: row.hint,
    concept: row.concept,
    fen: row.fen,
    sideToMove: row.side_to_move,
    difficulty: row.difficulty,
    solutionLength,
    createdAt: row.created_at,
    originGameId: row.origin_game_id,
    originPly: row.origin_ply,
    progress: {
      level: row.pp_level,
      dueAt: row.pp_due_at,
      due: row.pp_due_at <= nowIso,
      lastResult: row.pp_last_result,
      correctCount: row.pp_correct_count,
      wrongCount: row.pp_wrong_count,
    },
  };
}

const JOINED_SELECT = `
  SELECT p.*, pp.level AS pp_level, pp.due_at AS pp_due_at, pp.last_result AS pp_last_result,
         pp.correct_count AS pp_correct_count, pp.wrong_count AS pp_wrong_count
  FROM puzzles p
  JOIN puzzle_progress pp ON pp.puzzle_id = p.id
`;

function getJoined(db: Db, id: string): JoinedPuzzleRow | undefined {
  return db
    .prepare(`${JOINED_SELECT} WHERE p.id = ?`)
    .get(id) as unknown as JoinedPuzzleRow | undefined;
}

// ---------- Semeadura e sincronização ----------

/**
 * Insere/atualiza os exercícios curados (sem apagar o progresso) e converte
 * erros de análises já concluídas em exercícios próprios. Idempotente.
 */
export function seedTrainingContent(db: Db, now: Date = new Date()): void {
  const timestamp = now.toISOString();
  const upsertPuzzle = db.prepare(
    `INSERT INTO puzzles (
      id, source, category, title, objective, hint, fen, solution_json, alternatives_json,
      explanation, concept, difficulty, side_to_move, dedupe_key, origin_game_id,
      origin_analysis_id, origin_ply, created_at
    ) VALUES (?, 'curated', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)
    ON CONFLICT(id) DO UPDATE SET
      category = excluded.category,
      title = excluded.title,
      objective = excluded.objective,
      hint = excluded.hint,
      fen = excluded.fen,
      solution_json = excluded.solution_json,
      alternatives_json = excluded.alternatives_json,
      explanation = excluded.explanation,
      concept = excluded.concept,
      difficulty = excluded.difficulty,
      side_to_move = excluded.side_to_move`,
  );
  const ensureProgress = db.prepare(
    `INSERT OR IGNORE INTO puzzle_progress (
      puzzle_id, level, due_at, last_result, last_reviewed_at, correct_count, wrong_count,
      created_at, updated_at
    ) VALUES (?, 0, ?, NULL, NULL, 0, 0, ?, ?)`,
  );

  for (const item of CURATED_PUZZLES) {
    const id = `curated:${item.key}`;
    const side = new Chess(item.fen).turn();
    upsertPuzzle.run(
      id,
      item.category,
      item.title,
      item.objective,
      item.hint,
      item.fen,
      JSON.stringify(item.solution),
      item.alternatives && item.alternatives.length > 0 ? JSON.stringify(item.alternatives) : null,
      item.explanation,
      item.concept,
      item.difficulty,
      side,
      `curated:${item.key}`,
      timestamp,
    );
    ensureProgress.run(id, timestamp, timestamp, timestamp);
  }

  syncOwnErrorPuzzles(db, now);
}

// ---------- Consultas ----------

export function listPuzzles(db: Db, filters: PuzzleFilters = {}, now: Date = new Date()): PuzzleMeta[] {
  const nowIso = now.toISOString();
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (filters.category) {
    clauses.push('p.category = ?');
    params.push(filters.category);
  }
  if (filters.source) {
    clauses.push('p.source = ?');
    params.push(filters.source);
  }
  if (filters.due) {
    clauses.push('pp.due_at <= ?');
    params.push(nowIso);
  }
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `${JOINED_SELECT} ${where}
       ORDER BY CASE WHEN pp.due_at <= ? THEN 0 ELSE 1 END, pp.due_at ASC, p.created_at ASC
       LIMIT ?`,
    )
    .all(...params, nowIso, limit) as unknown as JoinedPuzzleRow[];
  return rows.map((row) => toMeta(row, nowIso));
}

function accuracyOf(correct: number, wrong: number): number | null {
  const total = correct + wrong;
  if (total === 0) return null;
  return Math.round((correct / total) * 1000) / 10;
}

export function trainingOverview(db: Db, now: Date = new Date()): TrainingOverview {
  const nowIso = now.toISOString();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const sourceRows = db
    .prepare('SELECT source, COUNT(*) AS total FROM puzzles GROUP BY source')
    .all() as unknown as { source: PuzzleSource; total: number }[];
  const ownErrors = Number(sourceRows.find((row) => row.source === 'own-error')?.total ?? 0);
  const curated = Number(sourceRows.find((row) => row.source === 'curated')?.total ?? 0);
  const dueRow = db
    .prepare('SELECT COUNT(*) AS total FROM puzzle_progress WHERE due_at <= ?')
    .get(nowIso) as unknown as { total: number };
  const attemptRow = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(correct), 0) AS correct,
              COALESCE(AVG(time_ms), NULL) AS avg_time,
              COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS last24h
       FROM puzzle_attempts`,
    )
    .get(dayAgo) as unknown as { total: number; correct: number; avg_time: number | null; last24h: number };

  const categoryRows = db
    .prepare(
      `SELECT p.category AS category,
              COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN pp.due_at <= ? THEN 1 ELSE 0 END), 0) AS due,
              COALESCE(SUM(pp.correct_count), 0) AS correct,
              COALESCE(SUM(pp.wrong_count), 0) AS wrong
       FROM puzzles p
       JOIN puzzle_progress pp ON pp.puzzle_id = p.id
       GROUP BY p.category`,
    )
    .all(nowIso) as unknown as {
    category: TrainingCategory;
    total: number;
    due: number;
    correct: number;
    wrong: number;
  }[];

  const recentRows = db
    .prepare(
      `SELECT a.puzzle_id AS puzzle_id, p.title AS title, a.correct AS correct,
              a.time_ms AS time_ms, a.created_at AS created_at
       FROM puzzle_attempts a
       JOIN puzzles p ON p.id = a.puzzle_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT 8`,
    )
    .all() as unknown as {
    puzzle_id: string;
    title: string;
    correct: number;
    time_ms: number | null;
    created_at: string;
  }[];

  const correct = Number(attemptRow.correct);
  const totalAttempts = Number(attemptRow.total);
  const wrong = totalAttempts - correct;

  return {
    generatedAt: nowIso,
    totals: {
      puzzles: ownErrors + curated,
      ownErrors,
      curated,
      dueNow: Number(dueRow.total),
    },
    attempts: {
      total: totalAttempts,
      correct,
      wrong,
      accuracy: accuracyOf(correct, wrong),
      averageTimeMs: attemptRow.avg_time === null ? null : Math.round(Number(attemptRow.avg_time)),
      last24h: Number(attemptRow.last24h),
    },
    categories: categoryRows
      .map((row) => ({
        category: row.category,
        label: CATEGORY_LABELS[row.category] ?? row.category,
        total: Number(row.total),
        due: Number(row.due),
        correct: Number(row.correct),
        wrong: Number(row.wrong),
        accuracy: accuracyOf(Number(row.correct), Number(row.wrong)),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
    recent: recentRows.map((row) => ({
      puzzleId: row.puzzle_id,
      title: row.title,
      correct: row.correct === 1,
      timeMs: row.time_ms === null ? null : Number(row.time_ms),
      createdAt: row.created_at,
    })),
  };
}

// ---------- Resolução ----------

function recordAttempt(
  db: Db,
  puzzle: JoinedPuzzleRow,
  correct: boolean,
  timeMs: number | null,
  moves: string[],
  now: Date,
): ProgressUpdate {
  const timestamp = now.toISOString();
  const progress = db
    .prepare('SELECT * FROM puzzle_progress WHERE puzzle_id = ?')
    .get(puzzle.id) as unknown as ProgressRow | undefined;
  const currentLevel = progress?.level ?? 0;
  const level = nextLevelFor(currentLevel, correct);
  const { dueAt, intervalDays } = scheduleAfter(correct, level, now);
  const correctCount = (progress?.correct_count ?? 0) + (correct ? 1 : 0);
  const wrongCount = (progress?.wrong_count ?? 0) + (correct ? 0 : 1);
  const lastResult: LastResult = correct ? 'correct' : 'wrong';
  const safeTime = timeMs === null ? null : Math.max(0, Math.round(timeMs));

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO puzzle_attempts (puzzle_id, correct, time_ms, played_moves_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(puzzle.id, correct ? 1 : 0, safeTime, JSON.stringify(moves), timestamp);

    if (progress) {
      db.prepare(
        `UPDATE puzzle_progress
         SET level = ?, due_at = ?, last_result = ?, last_reviewed_at = ?,
             correct_count = ?, wrong_count = ?, updated_at = ?
         WHERE puzzle_id = ?`,
      ).run(level, dueAt, lastResult, timestamp, correctCount, wrongCount, timestamp, puzzle.id);
    } else {
      db.prepare(
        `INSERT INTO puzzle_progress (
           puzzle_id, level, due_at, last_result, last_reviewed_at, correct_count, wrong_count,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(puzzle.id, level, dueAt, lastResult, timestamp, correctCount, wrongCount, timestamp, timestamp);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return { level, dueAt, intervalDays, lastResult, correctCount, wrongCount };
}

function parseSolution(row: PuzzleRow): string[] {
  const parsed = JSON.parse(row.solution_json) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.some((item) => typeof item !== 'string')) {
    throw new AppError(500, 'Exercício com solução inválida no banco.');
  }
  return parsed as string[];
}

/** Alternativas são opcionais: um JSON inválido vira lista vazia, sem derrubar o exercício. */
function parseAlternatives(row: PuzzleRow): string[] {
  if (!row.alternatives_json) return [];
  try {
    const parsed = JSON.parse(row.alternatives_json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

/**
 * Confere os lances enviados pelo jogador contra a linha-solução.
 * `moves` contém todos os lances desde a posição inicial do exercício, em SAN,
 * incluindo as respostas do adversário. O servidor normaliza cada lance com chess.js.
 */
export function submitPuzzleMoves(
  db: Db,
  puzzleId: string,
  moves: string[],
  options: { timeMs?: number | null; now?: Date } = {},
): PuzzleOutcome {
  const now = options.now ?? new Date();
  const puzzle = getJoined(db, puzzleId);
  if (!puzzle) throw new AppError(404, 'Exercício não encontrado.');
  if (moves.length === 0) throw new AppError(400, 'Envie ao menos um lance.');
  if (moves.length > 40) throw new AppError(400, 'Sequência de lances longa demais.');
  const solution = parseSolution(puzzle);
  const alternatives = parseAlternatives(puzzle).filter((san) => san !== solution[0]);

  const chess = new Chess(puzzle.fen);
  const normalized: string[] = [];
  for (const san of moves) {
    let played;
    try {
      played = chess.move(san);
    } catch {
      played = null;
    }
    if (!played) throw new AppError(400, `Lance inválido: ${san}`);
    normalized.push(played.san);
  }

  // Primeiro lance: a linha principal ou qualquer alternativa igualmente vencedora.
  const firstMove = normalized[0]!;
  if (normalized.length === 1 && alternatives.includes(firstMove)) {
    const progress = recordAttempt(db, puzzle, true, options.timeMs ?? null, normalized, now);
    return {
      status: 'solved',
      solution,
      alternatives,
      explanation: puzzle.explanation,
      concept: puzzle.concept,
      progress,
    };
  }

  let mismatch = -1;
  const compared = Math.min(normalized.length, solution.length);
  for (let index = 0; index < compared; index++) {
    if (normalized[index] !== solution[index]) {
      mismatch = index;
      break;
    }
  }
  if (mismatch < 0 && normalized.length > solution.length) mismatch = solution.length;

  if (mismatch >= 0) {
    const progress = recordAttempt(db, puzzle, false, options.timeMs ?? null, normalized, now);
    return {
      status: 'wrong',
      solution,
      alternatives,
      explanation: puzzle.explanation,
      concept: puzzle.concept,
      progress,
    };
  }

  if (normalized.length === solution.length) {
    const progress = recordAttempt(db, puzzle, true, options.timeMs ?? null, normalized, now);
    return {
      status: 'solved',
      solution,
      alternatives,
      explanation: puzzle.explanation,
      concept: puzzle.concept,
      progress,
    };
  }

  if (normalized.length % 2 === 0) {
    throw new AppError(400, 'Aguardando o lance do jogador.');
  }
  return {
    status: 'continue',
    reply: solution[normalized.length]!,
    final: normalized.length + 1 === solution.length,
  };
}

export function giveUpPuzzle(
  db: Db,
  puzzleId: string,
  options: { timeMs?: number | null; now?: Date } = {},
): PuzzleOutcome {
  const now = options.now ?? new Date();
  const puzzle = getJoined(db, puzzleId);
  if (!puzzle) throw new AppError(404, 'Exercício não encontrado.');
  const solution = parseSolution(puzzle);
  const alternatives = parseAlternatives(puzzle).filter((san) => san !== solution[0]);
  const progress = recordAttempt(db, puzzle, false, options.timeMs ?? null, [], now);
  return {
    status: 'revealed',
    solution,
    alternatives,
    explanation: puzzle.explanation,
    concept: puzzle.concept,
    progress,
  };
}

export function getTrainingLibrary() {
  return {
    openings: OPENINGS,
    lessons: LESSONS,
  };
}
