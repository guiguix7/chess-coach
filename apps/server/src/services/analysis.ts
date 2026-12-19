import { createHash, randomUUID } from 'node:crypto';
import { Chess } from 'chess.js';
import {
  MOVE_CLASSES,
  classifyMove,
  evalNumberFor,
  moveAccuracy,
  round1,
  whitePerspective,
  type MoveClass,
  type PositionEval,
  type Side,
} from '../analysis/metrics.js';
import type { Db } from '../db.js';
import { stockfish, type EngineScore } from '../engine/stockfish.js';
import { AppError } from '../errors.js';
import { createOwnErrorPuzzles } from '../training/puzzles.js';
import { getGame, START_FEN, type MoveRow } from './games.js';

export const ANALYSIS_VERSION = 1;
export const ANALYSIS_DEFAULTS = { depth: 12, movetimeMs: 300, multipv: 3 } as const;
export const ANALYSIS_LIMITS = {
  depth: { min: 4, max: 18 },
  movetimeMs: { min: 20, max: 2000 },
  multipv: { min: 1, max: 5 },
} as const;

export interface AnalysisParams {
  depth: number;
  movetimeMs: number;
  multipv: number;
}

export type AnalysisStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface AnalysisMeta {
  id: string;
  gameId: string;
  status: AnalysisStatus;
  params: AnalysisParams;
  progress: number;
  total: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  cached?: boolean;
}

export interface PvMoveInfo {
  uci: string;
  san: string;
  pvUci: string[];
  pvSan: string[];
}

export interface BestMoveInfo extends PvMoveInfo {
  evalWhite: PositionEval;
}

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  side: Side;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: PositionEval;
  evalAfter: PositionEval;
  bestMove: BestMoveInfo;
  alternatives: BestMoveInfo[];
  classification: MoveClass;
  centipawnLoss: number;
  accuracy: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  tags: { capture: boolean; check: boolean; castling: boolean; promotion: boolean; checkmate: boolean };
  timeSpentMs: number | null;
}

export interface SideSummary {
  side: Side;
  moves: number;
  accuracy: number;
  averageCpLoss: number;
  bestMoves: number;
  counts: Record<MoveClass, number>;
}

export interface CriticalMoment {
  ply: number;
  moveNumber: number;
  side: Side;
  san: string;
  classification: MoveClass;
  centipawnLoss: number;
  accuracy: number;
  bestSan: string;
  bestUci: string;
  phase: MoveAnalysis['phase'];
  evalBefore: PositionEval;
  evalAfter: PositionEval;
}

export interface AnalysisReport {
  version: number;
  gameId: string;
  source: 'stockfish-uci';
  engine: string;
  params: AnalysisParams;
  generatedAt: string;
  evaluations: { ply: number; fen: string; evalWhite: PositionEval }[];
  moves: MoveAnalysis[];
  summary: {
    totalMoves: number;
    white: SideSummary;
    black: SideSummary;
    criticalMoments: CriticalMoment[];
  };
}

export interface AnalysisDetail extends AnalysisMeta {
  result: AnalysisReport | null;
}

interface AnalysisRow {
  id: string;
  game_id: string;
  fingerprint: string;
  status: AnalysisStatus;
  depth: number;
  movetime_ms: number;
  multipv: number;
  progress: number;
  total: number;
  result_json: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

interface ReplayedMove {
  san: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  color: Side;
}

interface PositionResult {
  evalWhite: PositionEval;
  bestUci: string;
  lines: { score: PositionEval; pv: string[] }[];
}

const FINISHED: ReadonlySet<AnalysisStatus> = new Set(['done', 'error', 'cancelled']);

function nowIso(): string {
  return new Date().toISOString();
}

function toMeta(row: AnalysisRow): AnalysisMeta {
  return {
    id: row.id,
    gameId: row.game_id,
    status: row.status,
    params: { depth: row.depth, movetimeMs: row.movetime_ms, multipv: row.multipv },
    progress: row.progress,
    total: row.total,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(db: Db, id: string): AnalysisRow | undefined {
  return db.prepare('SELECT * FROM analyses WHERE id = ?').get(id) as unknown as AnalysisRow | undefined;
}

function fingerprintFor(ucis: string[], params: AnalysisParams): string {
  const payload = [ANALYSIS_VERSION, ucis.join(' '), params.depth, params.movetimeMs, params.multipv].join('|');
  return createHash('sha256').update(payload).digest('hex');
}

function toEval(score: EngineScore): PositionEval {
  if (score.mate !== undefined) return { mate: score.mate };
  return { cp: score.cp ?? 0 };
}

function pvToSan(fen: string, pvUci: string[], maxPlies = 12): { uci: string[]; san: string[] } {
  const chess = new Chess(fen);
  const uci: string[] = [];
  const san: string[] = [];
  for (const candidate of pvUci.slice(0, maxPlies)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(candidate)) break;
    try {
      const move = chess.move({
        from: candidate.slice(0, 2),
        to: candidate.slice(2, 4),
        promotion: candidate[4],
      });
      if (!move) break;
      uci.push(candidate);
      san.push(move.san);
    } catch {
      break;
    }
  }
  return { uci, san };
}

function singleMoveSan(fen: string, uci: string): string {
  const converted = pvToSan(fen, [uci], 1);
  return converted.san[0] ?? uci;
}

function nonPawnMaterial(chess: Chess): number {
  const values: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 };
  let total = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (piece && values[piece.type] !== undefined) total += values[piece.type]!;
    }
  }
  return total;
}

function phaseFor(chess: Chess, ply: number): MoveAnalysis['phase'] {
  if (nonPawnMaterial(chess) <= 20) return 'endgame';
  if (ply <= 20) return 'opening';
  return 'middlegame';
}

function replayForAnalysis(moves: MoveRow[]): { fens: string[]; verbose: ReplayedMove[] } {
  const chess = new Chess();
  const fens = [START_FEN];
  const verbose: ReplayedMove[] = [];
  for (const move of moves) {
    const played = chess.move(move.san);
    if (!played) throw new AppError(500, 'Estado da partida inconsistente.');
    verbose.push({
      san: played.san,
      from: played.from,
      to: played.to,
      promotion: played.promotion,
      captured: played.captured,
      color: played.color,
    });
    fens.push(chess.fen());
  }
  return { fens, verbose };
}

function summarize(side: Side, moves: MoveAnalysis[]): SideSummary {
  const own = moves.filter((move) => move.side === side);
  const counts = Object.fromEntries(MOVE_CLASSES.map((cls) => [cls, 0])) as Record<MoveClass, number>;
  let accuracySum = 0;
  let lossSum = 0;
  for (const move of own) {
    counts[move.classification] += 1;
    accuracySum += move.accuracy;
    lossSum += move.centipawnLoss;
  }
  return {
    side,
    moves: own.length,
    accuracy: own.length ? round1(accuracySum / own.length) : 0,
    averageCpLoss: own.length ? round1(lossSum / own.length) : 0,
    bestMoves: counts.best,
    counts,
  };
}

function buildReport(
  gameId: string,
  params: AnalysisParams,
  moves: MoveRow[],
  fens: string[],
  verbose: ReplayedMove[],
  positions: PositionResult[],
): AnalysisReport {
  const moveAnalyses: MoveAnalysis[] = [];

  for (let index = 0; index < moves.length; index++) {
    const row = moves[index]!;
    const replayed = verbose[index]!;
    const ply = index + 1;
    const side: Side = ply % 2 === 1 ? 'w' : 'b';
    const fenBefore = fens[index]!;
    const fenAfter = fens[index + 1]!;
    const positionBefore = positions[index]!;
    const evalBefore = positionBefore.evalWhite;
    const evalAfter = positions[index + 1]!.evalWhite;

    const beforeMover = evalNumberFor(evalBefore, side);
    const afterMover = evalNumberFor(evalAfter, side);
    const loss = Math.max(0, beforeMover - afterMover);
    const isBest = positionBefore.bestUci.toLowerCase() === row.uci.toLowerCase();
    const classification = classifyMove({ isBest, loss, before: beforeMover, after: afterMover });
    const accuracy = classification === 'best' ? 100 : moveAccuracy(beforeMover, afterMover, false);

    const primaryLine = positionBefore.lines[0];
    const bestPvSource = primaryLine?.pv.length ? primaryLine.pv : [positionBefore.bestUci];
    const bestPv = pvToSan(fenBefore, bestPvSource);
    const bestMove: BestMoveInfo = {
      uci: positionBefore.bestUci,
      san: bestPv.san[0] ?? singleMoveSan(fenBefore, positionBefore.bestUci),
      evalWhite: evalBefore,
      pvUci: bestPv.uci,
      pvSan: bestPv.san,
    };

    const alternatives: BestMoveInfo[] = [];
    for (const line of positionBefore.lines.slice(1)) {
      const converted = pvToSan(fenBefore, line.pv);
      if (converted.san.length === 0 || converted.uci.length === 0) continue;
      alternatives.push({
        uci: converted.uci[0]!,
        san: converted.san[0]!,
        evalWhite: line.score,
        pvUci: converted.uci,
        pvSan: converted.san,
      });
    }

    const chessBefore = new Chess(fenBefore);
    moveAnalyses.push({
      ply,
      moveNumber: Math.ceil(ply / 2),
      side,
      san: row.san,
      uci: row.uci,
      fenBefore,
      fenAfter,
      evalBefore,
      evalAfter,
      bestMove,
      alternatives,
      classification,
      centipawnLoss: Math.round(loss),
      accuracy,
      phase: phaseFor(chessBefore, ply),
      tags: {
        capture: Boolean(replayed.captured),
        check: row.san.includes('+') || row.san.includes('#'),
        castling: row.san.startsWith('O-O'),
        promotion: Boolean(replayed.promotion),
        checkmate: row.san.includes('#'),
      },
      timeSpentMs: row.time_spent_ms,
    });
  }

  const evaluations = fens.map((fen, index) => ({
    ply: index,
    fen,
    evalWhite: positions[index]?.evalWhite ?? { cp: 0 },
  }));

  const criticalMoments: CriticalMoment[] = moveAnalyses
    .filter(
      (move) =>
        move.centipawnLoss >= 100 ||
        move.classification === 'mistake' ||
        move.classification === 'blunder' ||
        move.classification === 'decisive-blunder',
    )
    .sort((a, b) => b.centipawnLoss - a.centipawnLoss)
    .slice(0, 5)
    .map((move) => ({
      ply: move.ply,
      moveNumber: move.moveNumber,
      side: move.side,
      san: move.san,
      classification: move.classification,
      centipawnLoss: move.centipawnLoss,
      accuracy: move.accuracy,
      bestSan: move.bestMove.san,
      bestUci: move.bestMove.uci,
      phase: move.phase,
      evalBefore: move.evalBefore,
      evalAfter: move.evalAfter,
    }));

  return {
    version: ANALYSIS_VERSION,
    gameId,
    source: 'stockfish-uci',
    engine: stockfish.status.version || 'Stockfish',
    params,
    generatedAt: nowIso(),
    evaluations,
    moves: moveAnalyses,
    summary: {
      totalMoves: moveAnalyses.length,
      white: summarize('w', moveAnalyses),
      black: summarize('b', moveAnalyses),
      criticalMoments,
    },
  };
}

// ---------- Fila de trabalhos e cancelamento (em memória; um processo) ----------

let jobChain: Promise<void> = Promise.resolve();
const cancelledJobs = new Set<string>();

function enqueueJob(task: () => Promise<void>): void {
  jobChain = jobChain.then(task, task).catch(() => undefined);
}

function markCancelled(db: Db, id: string): void {
  db.prepare("UPDATE analyses SET status = 'cancelled', updated_at = ? WHERE id = ? AND status NOT IN ('done', 'error')").run(
    nowIso(),
    id,
  );
}

async function processAnalysis(db: Db, id: string): Promise<void> {
  try {
    const row = getRow(db, id);
    if (!row || row.status !== 'queued') return;
    if (cancelledJobs.has(id)) {
      markCancelled(db, id);
      return;
    }
    db.prepare("UPDATE analyses SET status = 'running', updated_at = ? WHERE id = ?").run(nowIso(), id);

    const game = getGame(db, row.game_id);
    if (!game) throw new AppError(404, 'Partida não encontrada.');
    const params: AnalysisParams = { depth: row.depth, movetimeMs: row.movetime_ms, multipv: row.multipv };
    const { fens, verbose } = replayForAnalysis(game.moves);
    const total = fens.length;
    db.prepare('UPDATE analyses SET total = ?, updated_at = ? WHERE id = ?').run(total, nowIso(), id);

    const positions: PositionResult[] = [];
    for (let index = 0; index < total; index++) {
      if (cancelledJobs.has(id)) {
        markCancelled(db, id);
        return;
      }
      const fen = fens[index]!;
      const position = new Chess(fen);
      const turn = position.turn();
      let result: PositionResult;

      if (position.isCheckmate()) {
        result = {
          evalWhite: { terminal: turn === 'w' ? 'black-mate' : 'white-mate' },
          bestUci: '',
          lines: [],
        };
      } else if (position.isGameOver() || position.moves().length === 0) {
        result = { evalWhite: { terminal: 'draw' }, bestUci: '', lines: [] };
      } else {
        const analysed = await stockfish.analyse(fen, params);
        if (!analysed.bestMove || analysed.bestMove === '(none)') {
          throw new AppError(422, 'O motor não encontrou um lance legal em uma posição da partida.');
        }
        const lines = analysed.lines.map((line) => ({
          score: whitePerspective(toEval(line.score), turn),
          pv: line.pv,
        }));
        result = { evalWhite: lines[0]?.score ?? { cp: 0 }, bestUci: analysed.bestMove, lines };
      }

      positions.push(result);
      db.prepare('UPDATE analyses SET progress = ?, updated_at = ? WHERE id = ?').run(index + 1, nowIso(), id);

      if (cancelledJobs.has(id)) {
        markCancelled(db, id);
        return;
      }
    }

    const report = buildReport(row.game_id, params, game.moves, fens, verbose, positions);
    db.prepare(
      "UPDATE analyses SET status = 'done', result_json = ?, error = NULL, progress = ?, total = ?, updated_at = ? WHERE id = ?",
    ).run(JSON.stringify(report), total, total, nowIso(), id);

    // Fase 4: cada erro do jogador vira um exercício de treino (idempotente).
    try {
      createOwnErrorPuzzles(db, row.game_id, id, report, game.game.player_color);
    } catch (error) {
      console.error('[training] falha ao gerar exercícios a partir da análise:', error);
    }
  } catch (error) {
    const message = error instanceof AppError ? error.message : 'Falha inesperada durante a análise.';
    try {
      db.prepare("UPDATE analyses SET status = 'error', error = ?, updated_at = ? WHERE id = ?").run(
        message,
        nowIso(),
        id,
      );
    } catch {
      // banco já fechado (encerramento ou teste)
    }
  } finally {
    cancelledJobs.delete(id);
  }
}

// ---------- API do serviço ----------

export interface CreateAnalysisInput {
  depth?: number;
  movetimeMs?: number;
  multipv?: number;
  force?: boolean;
}

function validateParams(input: CreateAnalysisInput): AnalysisParams {
  const depth = input.depth ?? ANALYSIS_DEFAULTS.depth;
  const movetimeMs = input.movetimeMs ?? ANALYSIS_DEFAULTS.movetimeMs;
  const multipv = input.multipv ?? ANALYSIS_DEFAULTS.multipv;
  for (const [name, value, limits] of [
    ['depth', depth, ANALYSIS_LIMITS.depth],
    ['movetimeMs', movetimeMs, ANALYSIS_LIMITS.movetimeMs],
    ['multipv', multipv, ANALYSIS_LIMITS.multipv],
  ] as const) {
    if (!Number.isInteger(value) || value < limits.min || value > limits.max) {
      throw new AppError(400, `Parâmetro ${name} fora do intervalo permitido.`);
    }
  }
  return { depth, movetimeMs, multipv };
}

export function recoverStaleAnalyses(db: Db): void {
  db.prepare(
    "UPDATE analyses SET status = 'error', error = ?, updated_at = ? WHERE status IN ('queued', 'running')",
  ).run('Análise interrompida por reinício do servidor.', nowIso());
}

export function createAnalysis(db: Db, gameId: string, input: CreateAnalysisInput): AnalysisMeta {
  const game = getGame(db, gameId);
  if (!game) throw new AppError(404, 'Partida não encontrada.');
  if (game.moves.length === 0) throw new AppError(400, 'A partida não tem lances para analisar.');

  const params = validateParams(input);
  const fingerprint = fingerprintFor(
    game.moves.map((move) => move.uci),
    params,
  );

  if (!input.force) {
    const cached = db
      .prepare(
        "SELECT * FROM analyses WHERE game_id = ? AND fingerprint = ? AND status = 'done' ORDER BY created_at DESC, rowid DESC LIMIT 1",
      )
      .get(gameId, fingerprint) as unknown as AnalysisRow | undefined;
    if (cached) return { ...toMeta(cached), cached: true };
  }

  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO analyses (id, game_id, fingerprint, status, depth, movetime_ms, multipv, progress, total, created_at, updated_at)
     VALUES (?, ?, ?, 'queued', ?, ?, ?, 0, 0, ?, ?)`,
  ).run(id, gameId, fingerprint, params.depth, params.movetimeMs, params.multipv, now, now);

  enqueueJob(() => processAnalysis(db, id));
  return { ...toMeta(getRow(db, id)!), cached: false };
}

export function getAnalysis(db: Db, id: string): AnalysisDetail | null {
  const row = getRow(db, id);
  if (!row) return null;
  let result: AnalysisReport | null = null;
  if (row.status === 'done' && row.result_json) {
    try {
      result = JSON.parse(row.result_json) as AnalysisReport;
    } catch {
      result = null;
    }
  }
  return { ...toMeta(row), result };
}

export function listGameAnalyses(db: Db, gameId: string, limit = 20): AnalysisMeta[] {
  const game = getGame(db, gameId);
  if (!game) throw new AppError(404, 'Partida não encontrada.');
  const rows = db
    .prepare('SELECT * FROM analyses WHERE game_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
    .all(gameId, limit) as unknown as AnalysisRow[];
  return rows.map(toMeta);
}

export function cancelAnalysis(db: Db, id: string): AnalysisMeta {
  const row = getRow(db, id);
  if (!row) throw new AppError(404, 'Análise não encontrada.');
  if (row.status === 'done' || row.status === 'error') {
    throw new AppError(409, 'A análise já foi finalizada.');
  }
  if (row.status === 'cancelled') return toMeta(row);

  cancelledJobs.add(id);
  if (row.status === 'queued') {
    markCancelled(db, id);
  }
  return toMeta(getRow(db, id)!);
}

/** Usado apenas para testes: aguarda a fila atual terminar. */
export async function waitForAnalysisIdle(): Promise<void> {
  await jobChain;
}

export { FINISHED };
