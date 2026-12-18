import { randomUUID } from 'node:crypto';
import { Chess } from 'chess.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';

export type PlayerColor = 'w' | 'b';
export type PgnResult = '1-0' | '0-1' | '1/2-1/2' | '*';
export type MoveSide = 'player' | 'engine' | 'imported';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface GameRow {
  id: string;
  created_at: string;
  updated_at: string;
  mode: 'vs-engine' | 'imported';
  player_color: PlayerColor;
  engine_level: number | null;
  white_name: string;
  black_name: string;
  result: PgnResult | null;
  result_reason: string | null;
  pgn: string;
  final_fen: string;
  move_count: number;
  clock_initial_ms: number | null;
  clock_increment_ms: number | null;
}

export interface MoveRow {
  id: number;
  game_id: string;
  ply: number;
  san: string;
  uci: string;
  by_side: MoveSide;
  fen_before: string;
  fen_after: string;
  time_spent_ms: number | null;
  created_at: string;
}

export interface GameStatus {
  over: boolean;
  result: PgnResult | null;
  reason: string | null;
  check: boolean;
  turn: PlayerColor;
  canClaimDraw: boolean;
  claimReasons: string[];
}

export const RESULT_REASONS = new Set([
  'checkmate',
  'stalemate',
  'insufficient-material',
  'fivefold-repetition',
  'seventy-five-move',
  'threefold-claim',
  'fifty-move-claim',
  'agreement',
  'resignation',
  'timeout',
  'abandoned',
]);

const DRAW_RESULT: PgnResult = '1/2-1/2';

function nowIso(): string {
  return new Date().toISOString();
}

function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

function halfmoveClock(fen: string): number {
  return Number(fen.split(' ')[4] ?? 0);
}

/**
 * Status oficial da posição.
 * Automáticos (FIDE): mate, afogamento, material insuficiente, 5x repetição, 75 lances.
 * Reivindicáveis: 3x repetição e 50 lances — o app oferece "Reivindicar empate".
 */
export function computeStatus(chess: Chess, fens: string[]): GameStatus {
  const turn = chess.turn();
  const base: GameStatus = {
    over: false,
    result: null,
    reason: null,
    check: chess.inCheck(),
    turn,
    canClaimDraw: false,
    claimReasons: [],
  };

  if (chess.isCheckmate()) {
    return { ...base, over: true, result: turn === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  }
  if (chess.isStalemate()) {
    return { ...base, over: true, result: DRAW_RESULT, reason: 'stalemate' };
  }
  if (chess.isInsufficientMaterial()) {
    return { ...base, over: true, result: DRAW_RESULT, reason: 'insufficient-material' };
  }

  const halfmove = halfmoveClock(chess.fen());
  const currentKey = positionKey(chess.fen());
  const occurrences = fens.filter((fen) => positionKey(fen) === currentKey).length;
  if (occurrences >= 5) {
    return { ...base, over: true, result: DRAW_RESULT, reason: 'fivefold-repetition' };
  }
  if (halfmove >= 150) {
    return { ...base, over: true, result: DRAW_RESULT, reason: 'seventy-five-move' };
  }

  const claims: string[] = [];
  if (chess.isThreefoldRepetition()) claims.push('threefold');
  if (halfmove >= 100) claims.push('fifty-move');

  return { ...base, canClaimDraw: claims.length > 0, claimReasons: claims };
}

function listMoves(db: Db, gameId: string): MoveRow[] {
  return db
    .prepare('SELECT * FROM moves WHERE game_id = ? ORDER BY ply ASC')
    .all(gameId) as unknown as MoveRow[];
}

function getGameRow(db: Db, id: string): GameRow | undefined {
  return db.prepare('SELECT * FROM games WHERE id = ?').get(id) as unknown as GameRow | undefined;
}

function replay(moves: Pick<MoveRow, 'san'>[]): { chess: Chess; fens: string[] } {
  const chess = new Chess();
  const fens = [START_FEN];
  for (const move of moves) {
    try {
      chess.move(move.san);
    } catch {
      throw new AppError(500, 'Estado da partida inconsistente.');
    }
    fens.push(chess.fen());
  }
  return { chess, fens };
}

interface CreateGameInput {
  playerColor: PlayerColor;
  engineLevel: number;
  clockInitialMs?: number | null;
  clockIncrementMs?: number | null;
}

export function createGame(db: Db, input: CreateGameInput): GameRow {
  const id = randomUUID();
  const now = nowIso();
  const playerIsWhite = input.playerColor === 'w';
  const row: GameRow = {
    id,
    created_at: now,
    updated_at: now,
    mode: 'vs-engine',
    player_color: input.playerColor,
    engine_level: input.engineLevel,
    white_name: playerIsWhite ? 'Você' : 'Stockfish',
    black_name: playerIsWhite ? 'Stockfish' : 'Você',
    result: null,
    result_reason: null,
    pgn: '',
    final_fen: START_FEN,
    move_count: 0,
    clock_initial_ms: input.clockInitialMs ?? null,
    clock_increment_ms: input.clockIncrementMs ?? null,
  };

  db.prepare(
    `INSERT INTO games (
      id, created_at, updated_at, mode, player_color, engine_level,
      white_name, black_name, result, result_reason, pgn, final_fen,
      move_count, clock_initial_ms, clock_increment_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.created_at,
    row.updated_at,
    row.mode,
    row.player_color,
    row.engine_level,
    row.white_name,
    row.black_name,
    row.result,
    row.result_reason,
    row.pgn,
    row.final_fen,
    row.move_count,
    row.clock_initial_ms,
    row.clock_increment_ms,
  );

  return row;
}

export interface GameDetail {
  game: GameRow;
  moves: MoveRow[];
  status: GameStatus;
}

export function getGame(db: Db, id: string): GameDetail | null {
  const game = getGameRow(db, id);
  if (!game) return null;
  const moves = listMoves(db, id);
  const { chess, fens } = replay(moves);
  return { game, moves, status: computeStatus(chess, fens) };
}

export function listGames(db: Db, limit = 100): GameRow[] {
  return db
    .prepare('SELECT * FROM games ORDER BY updated_at DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 500)) as unknown as GameRow[];
}

export function appendMove(
  db: Db,
  gameId: string,
  input: { san: string; by: MoveSide; timeSpentMs?: number | null },
): { game: GameRow; move: MoveRow; status: GameStatus } {
  const game = getGameRow(db, gameId);
  if (!game) throw new AppError(404, 'Partida não encontrada.');
  if (game.mode === 'imported') throw new AppError(409, 'Partidas importadas servem apenas para análise.');
  if (input.by === 'imported') throw new AppError(400, 'Origem de lance inválida.');
  if (game.result) throw new AppError(409, 'A partida já foi encerrada.');

  const moves = listMoves(db, gameId);
  const { chess, fens } = replay(moves);
  if (input.by === 'player' && chess.turn() !== game.player_color) {
    throw new AppError(400, 'Não é a vez do jogador.');
  }
  if (input.by === 'engine' && chess.turn() === game.player_color) {
    throw new AppError(400, 'Não é a vez do motor.');
  }

  let move;
  try {
    move = chess.move(input.san);
  } catch {
    throw new AppError(400, `Lance ilegal: ${input.san}`);
  }
  if (!move) throw new AppError(400, `Lance ilegal: ${input.san}`);

  if (input.by === 'player' && move.color !== game.player_color) {
    throw new AppError(400, 'Não é a vez do jogador.');
  }
  if (input.by === 'engine' && move.color === game.player_color) {
    throw new AppError(400, 'Não é a vez do motor.');
  }

  const fenAfter = chess.fen();
  fens.push(fenAfter);
  const status = computeStatus(chess, fens);
  const timestamp = nowIso();
  const ply = moves.length + 1;
  const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
  const timeSpent = input.timeSpentMs == null ? null : Math.max(0, Math.round(input.timeSpentMs));

  let insertedId = 0;
  transaction(db, () => {
    const inserted = db
      .prepare(
        `INSERT INTO moves (game_id, ply, san, uci, by_side, fen_before, fen_after, time_spent_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(gameId, ply, move.san, uci, input.by, fens[fens.length - 2]!, fenAfter, timeSpent, timestamp);
    insertedId = Number(inserted.lastInsertRowid);

    db.prepare(
      `UPDATE games SET updated_at = ?, final_fen = ?, move_count = ?,
         result = COALESCE(?, result), result_reason = COALESCE(?, result_reason)
       WHERE id = ?`,
    ).run(timestamp, fenAfter, ply, status.over ? status.result : null, status.over ? status.reason : null, gameId);
  });

  const row: MoveRow = {
    id: insertedId,
    game_id: gameId,
    ply,
    san: move.san,
    uci,
    by_side: input.by,
    fen_before: fens[fens.length - 2]!,
    fen_after: fenAfter,
    time_spent_ms: timeSpent,
    created_at: timestamp,
  };
  return { game: getGameRow(db, gameId)!, move: row, status };
}

export function setResult(
  db: Db,
  gameId: string,
  input: { result: PgnResult; reason: string },
): GameRow {
  const game = getGameRow(db, gameId);
  if (!game) throw new AppError(404, 'Partida não encontrada.');
  if (!['1-0', '0-1', '1/2-1/2', '*'].includes(input.result)) {
    throw new AppError(400, 'Resultado inválido.');
  }
  if (!RESULT_REASONS.has(input.reason)) {
    throw new AppError(400, 'Motivo de término inválido.');
  }
  if (game.result) {
    if (game.result === input.result && game.result_reason === input.reason) return game;
    throw new AppError(409, 'A partida já foi encerrada.');
  }

  const timestamp = nowIso();
  db.prepare('UPDATE games SET result = ?, result_reason = ?, updated_at = ? WHERE id = ?').run(
    input.result,
    input.reason,
    timestamp,
    gameId,
  );
  return getGameRow(db, gameId)!;
}

export function undoPlies(db: Db, gameId: string, plies: number): GameDetail {
  const game = getGameRow(db, gameId);
  if (!game) throw new AppError(404, 'Partida não encontrada.');
  if (game.result) throw new AppError(409, 'Não é possível desfazer depois do fim da partida.');

  const moves = listMoves(db, gameId);
  if (moves.length === 0) throw new AppError(400, 'Não há lances para desfazer.');
  const remaining = moves.slice(0, Math.max(0, moves.length - plies));
  const { chess } = replay(remaining);
  const timestamp = nowIso();

  transaction(db, () => {
    db.prepare('DELETE FROM moves WHERE game_id = ? AND ply > ?').run(gameId, remaining.length);
    db.prepare('UPDATE games SET updated_at = ?, final_fen = ?, move_count = ? WHERE id = ?').run(
      timestamp,
      chess.fen(),
      remaining.length,
      gameId,
    );
  });

  return getGame(db, gameId)!;
}

export function deleteGame(db: Db, gameId: string): boolean {
  const result = db.prepare('DELETE FROM games WHERE id = ?').run(gameId);
  return Number(result.changes) > 0;
}

function normalizeResult(value: string | null | undefined): PgnResult {
  if (value === '1-0' || value === '0-1' || value === '1/2-1/2') return value;
  return '*';
}

export function importPgn(
  db: Db,
  pgn: string,
  playerColor: PlayerColor = 'w',
): { game: GameRow; moves: MoveRow[] } {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    throw new AppError(400, 'PGN inválido ou com lance ilegal.');
  }
  const history = chess.history({ verbose: true });
  if (history.length === 0) throw new AppError(400, 'O PGN não contém lances.');

  const headers = chess.header();
  const id = randomUUID();
  const timestamp = nowIso();
  const result = normalizeResult(headers.Result);
  const whiteName = (headers.White || 'Brancas').slice(0, 80);
  const blackName = (headers.Black || 'Pretas').slice(0, 80);

  transaction(db, () => {
    db.prepare(
      `INSERT INTO games (
        id, created_at, updated_at, mode, player_color, engine_level,
        white_name, black_name, result, result_reason, pgn, final_fen,
        move_count, clock_initial_ms, clock_increment_ms
      ) VALUES (?, ?, ?, 'imported', ?, NULL, ?, ?, ?, NULL, ?, ?, ?, NULL, NULL)`,
    ).run(
      id,
      timestamp,
      timestamp,
      playerColor,
      whiteName,
      blackName,
      result,
      pgn,
      chess.fen(),
      history.length,
    );

    const insertMove = db.prepare(
      `INSERT INTO moves (game_id, ply, san, uci, by_side, fen_before, fen_after, time_spent_ms, created_at)
       VALUES (?, ?, ?, ?, 'imported', ?, ?, NULL, ?)`,
    );
    history.forEach((move, index) => {
      const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
      insertMove.run(id, index + 1, move.san, uci, move.before ?? '', move.after ?? '', timestamp);
    });
  });

  return { game: getGameRow(db, id)!, moves: listMoves(db, id) };
}

export function exportPgn(db: Db, id: string): string {
  const game = getGameRow(db, id);
  if (!game) throw new AppError(404, 'Partida não encontrada.');
  if (game.mode === 'imported' && game.pgn.trim()) return game.pgn;

  const moves = listMoves(db, id);
  const { chess } = replay(moves);
  const date = game.created_at.slice(0, 10).replace(/-/g, '.');
  const pairs: string[] = [
    'Event',
    'ChessCoach',
    'Site',
    'Local',
    'Date',
    date,
    'White',
    game.white_name,
    'Black',
    game.black_name,
    'Result',
    game.result ?? '*',
  ];
  if (game.clock_initial_ms != null) {
    pairs.push(
      'TimeControl',
      `${Math.round(game.clock_initial_ms / 1000)}+${Math.round((game.clock_increment_ms ?? 0) / 1000)}`,
    );
  }
  chess.header(...pairs);
  return chess.pgn();
}
