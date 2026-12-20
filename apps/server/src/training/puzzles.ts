import { createHash, randomUUID } from 'node:crypto';
import {
  MOVE_CLASS_LABELS_PT,
  evalNumberFor,
  type MoveClass,
  type PositionEval,
  type Side,
} from '../analysis/metrics.js';
import type { Db } from '../db.js';

export const TRAINING_CATEGORIES = [
  'mate-em-1',
  'mate-em-2',
  'garfo',
  'cravada',
  'espeto',
  'ataque-descoberto',
  'desvio',
  'sacrificio',
  'atracao',
  'sobrecarga',
  'eliminacao-defesa',
  'defensivas',
  'redes-mate',
  'xeques-descobertos',
  'final',
  'erro-proprio',
] as const;

export type TrainingCategory = (typeof TRAINING_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<TrainingCategory, string> = {
  'mate-em-1': 'Mate em um',
  'mate-em-2': 'Mate em dois',
  garfo: 'Garfo',
  cravada: 'Cravada',
  espeto: 'Espeto',
  'ataque-descoberto': 'Ataque descoberto',
  desvio: 'Desvio',
  sacrificio: 'Sacrifício',
  atracao: 'Atração',
  sobrecarga: 'Sobrecarga',
  'eliminacao-defesa': 'Eliminação da defesa',
  defensivas: 'Táticas defensivas',
  'redes-mate': 'Redes de mate',
  'xeques-descobertos': 'Xeques descobertos',
  final: 'Finais',
  'erro-proprio': 'Seus erros',
};

/** Estrutura mínima de um relatório de análise usada para gerar exercícios. */
export interface PuzzleMoveLike {
  ply: number;
  moveNumber: number;
  side: Side;
  san: string;
  fenBefore: string;
  phase: 'opening' | 'middlegame' | 'endgame';
  classification: MoveClass;
  centipawnLoss: number;
  bestMove: { uci: string; san: string; pvSan: string[]; evalWhite?: PositionEval };
  /** Alternativas verificadas pelo Stockfish na mesma posição (MultiPV). */
  alternatives?: { san: string; evalWhite?: PositionEval; pvSan?: string[] }[];
}

export interface PuzzleReportLike {
  moves: PuzzleMoveLike[];
}

const OWN_ERROR_CLASSES: ReadonlySet<MoveClass> = new Set(['mistake', 'blunder', 'decisive-blunder']);
const OWN_ERROR_MAX_PLIES = 6;

const CONCEPT_BY_PHASE: Record<PuzzleMoveLike['phase'], string> = {
  opening: 'Abertura: corrigir o desenvolvimento antes de sair dos princípios',
  middlegame: 'Tática e cálculo no meio-jogo',
  endgame: 'Técnica de final',
};

function isOwnError(move: PuzzleMoveLike): boolean {
  return OWN_ERROR_CLASSES.has(move.classification);
}

/** Linha-solução do exercício: começa sempre pelo melhor lance do Stockfish. */
export function solutionLineFor(move: PuzzleMoveLike): string[] {
  const pv = move.bestMove.pvSan;
  if (pv.length > 0 && pv[0] === move.bestMove.san) return pv.slice(0, OWN_ERROR_MAX_PLIES);
  return [move.bestMove.san];
}

function difficultyFor(move: PuzzleMoveLike, solution: string[]): number {
  const base = move.classification === 'mistake' ? 2 : move.classification === 'blunder' ? 3 : 4;
  return Math.min(5, base + (solution.length > 3 ? 1 : 0));
}

/**
 * Lances alternativos aceitos: alternativas do MultiPV da análise que o Stockfish
 * avalia como tão boas quanto o melhor lance (perda de até 15 centipawns para quem joga).
 */
export function alternativeMovesFor(move: PuzzleMoveLike): string[] {
  const alternatives = move.alternatives ?? [];
  if (!move.bestMove.evalWhite || alternatives.length === 0) return [];
  const bestForMover = evalNumberFor(move.bestMove.evalWhite, move.side);
  const accepted: string[] = [];
  for (const alt of alternatives) {
    if (!alt.evalWhite || alt.san === move.bestMove.san) continue;
    const altForMover = evalNumberFor(alt.evalWhite, move.side);
    if (bestForMover - altForMover <= 15 && !accepted.includes(alt.san)) {
      accepted.push(alt.san);
    }
  }
  return accepted.slice(0, 3);
}

export function dedupeKeyFor(move: PuzzleMoveLike): string {
  return createHash('sha1')
    .update(`own-error|${move.fenBefore}|${move.bestMove.uci}`)
    .digest('hex');
}

/**
 * Converte os erros do jogador em exercícios ("treine onde você erra").
 * A posição, a solução e a explicação vêm do relatório do Stockfish; nada é inventado.
 * É idempotente: a mesma posição + melhor lance gera um único exercício.
 */
export function createOwnErrorPuzzles(
  db: Db,
  gameId: string,
  analysisId: string,
  report: PuzzleReportLike,
  playerColor: Side,
  now: Date = new Date(),
): number {
  const timestamp = now.toISOString();
  const insertPuzzle = db.prepare(
    `INSERT OR IGNORE INTO puzzles (
      id, source, category, title, objective, hint, fen, solution_json, alternatives_json,
      explanation, concept, difficulty, side_to_move, dedupe_key, origin_game_id,
      origin_analysis_id, origin_ply, created_at
    ) VALUES (?, 'own-error', 'erro-proprio', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertProgress = db.prepare(
    `INSERT OR IGNORE INTO puzzle_progress (
      puzzle_id, level, due_at, last_result, last_reviewed_at, correct_count, wrong_count,
      created_at, updated_at
    ) VALUES (?, 0, ?, NULL, NULL, 0, 0, ?, ?)`,
  );

  let created = 0;
  for (const move of report.moves) {
    if (move.side !== playerColor || !isOwnError(move)) continue;
    const solution = solutionLineFor(move);
    if (solution.length === 0) continue;
    const dedupeKey = dedupeKeyFor(move);
    const label = MOVE_CLASS_LABELS_PT[move.classification];
    const moverLabel = playerColor === 'w' ? 'brancas' : 'pretas';
    const lineText = solution.length > 1 ? `, com a linha ${solution.join(' ')}` : '';
    const title = `${move.moveNumber}${move.side === 'w' ? '.' : '…'} ${move.san} — ${label}`;
    const objective = `Você jogou ${move.san} nesta posição. Encontre o melhor lance para as ${moverLabel}.`;
    const hint = `Na partida, ${move.san} custou ${move.centipawnLoss} centipawns. Compare as alternativas com calma antes de mover.`;
    const explanation = `Na partida, ${move.san} foi classificado como ${label.toLowerCase()}, com perda de ${move.centipawnLoss} centipawns. O Stockfish indicava ${move.bestMove.san}${lineText}. Este exercício volta à mesma posição para você treinar a decisão correta.`;
    const id = randomUUID();
    const alternatives = alternativeMovesFor(move);
    const result = insertPuzzle.run(
      id,
      title,
      objective,
      hint,
      move.fenBefore,
      JSON.stringify(solution),
      alternatives.length > 0 ? JSON.stringify(alternatives) : null,
      explanation,
      CONCEPT_BY_PHASE[move.phase],
      difficultyFor(move, solution),
      move.side,
      dedupeKey,
      gameId,
      analysisId,
      move.ply,
      timestamp,
    );
    if (Number(result.changes) > 0) {
      insertProgress.run(id, timestamp, timestamp, timestamp);
      created += 1;
    }
  }
  return created;
}

/**
 * Gera exercícios a partir da análise concluída mais recente de cada partida.
 * Cobre partidas analisadas antes da Fase 4 existir. Idempotente.
 */
export function syncOwnErrorPuzzles(db: Db, now: Date = new Date()): number {
  const games = db
    .prepare("SELECT game_id FROM analyses WHERE status = 'done' GROUP BY game_id")
    .all() as unknown as { game_id: string }[];
  const latestAnalysis = db.prepare(
    "SELECT id, result_json FROM analyses WHERE game_id = ? AND status = 'done' ORDER BY created_at DESC, rowid DESC LIMIT 1",
  );
  const playerColor = db.prepare('SELECT player_color FROM games WHERE id = ?');

  let total = 0;
  for (const game of games) {
    const analysis = latestAnalysis.get(game.game_id) as unknown as
      | { id: string; result_json: string | null }
      | undefined;
    const gameRow = playerColor.get(game.game_id) as unknown as { player_color: Side } | undefined;
    if (!analysis?.result_json || !gameRow) continue;
    let report: PuzzleReportLike;
    try {
      report = JSON.parse(analysis.result_json) as PuzzleReportLike;
    } catch {
      continue;
    }
    if (!Array.isArray(report.moves)) continue;
    try {
      total += createOwnErrorPuzzles(db, game.game_id, analysis.id, report, gameRow.player_color, now);
    } catch {
      // Um relatório inconsistente não pode derrubar a inicialização do treino.
    }
  }
  return total;
}
