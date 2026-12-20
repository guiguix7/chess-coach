import { Chess } from 'chess.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { OPENINGS, type OpeningLine } from '../training/content.js';

export type OpeningColor = 'w' | 'b';

export interface OpeningStats {
  attempts: number;
  correct: number;
  accuracy: number | null;
}

export interface OpeningRepertoireItem extends OpeningStats {
  openingId: string;
  name: string;
  family: OpeningLine['family'];
  color: OpeningColor;
  steps: number;
  selected: boolean;
}

export interface OpeningRepertoireOverview {
  items: OpeningRepertoireItem[];
  totals: { selected: number } & OpeningStats;
}

export interface OpeningQuizPrompt {
  openingId: string;
  name: string;
  color: OpeningColor;
  ply: number;
  step: number;
  totalSteps: number;
  fen: string;
  lastMoveUci: string | null;
  prompt: string;
}

export interface OpeningQuizMoveResult {
  correct: boolean;
  expected: string;
  played: string;
  completed: boolean;
  next: OpeningQuizPrompt | null;
  stats: OpeningStats;
}

const COLORS: readonly OpeningColor[] = ['w', 'b'];

function accuracyOf(attempts: number, correct: number): number | null {
  return attempts > 0 ? Math.round((correct / attempts) * 1000) / 10 : null;
}

function findOpening(openingId: string): OpeningLine {
  const opening = OPENINGS.find((item) => item.id === openingId);
  if (!opening) throw new AppError(404, 'Abertura não encontrada.');
  return opening;
}

function sideAt(ply: number): OpeningColor {
  return ply % 2 === 0 ? 'w' : 'b';
}

function playerPlies(opening: OpeningLine, color: OpeningColor): number[] {
  const plies: number[] = [];
  for (let ply = 0; ply < opening.moves.length; ply += 1) {
    if (sideAt(ply) === color) plies.push(ply);
  }
  return plies;
}

function positionAt(opening: OpeningLine, ply: number): { fen: string; lastMoveUci: string | null } {
  const chess = new Chess();
  let lastMoveUci: string | null = null;
  for (const san of opening.moves.slice(0, ply)) {
    let move;
    try {
      move = chess.move(san);
    } catch {
      throw new AppError(500, `Linha da abertura ${opening.id} inválida.`);
    }
    lastMoveUci = `${move.from}${move.to}${move.promotion ?? ''}`;
  }
  return { fen: chess.fen(), lastMoveUci };
}

function statsFor(db: Db, openingId: string, color: OpeningColor): OpeningStats {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS attempts, COALESCE(SUM(correct), 0) AS correct
       FROM opening_attempts WHERE opening_id = ? AND color = ?`,
    )
    .get(openingId, color) as unknown as { attempts: number; correct: number };
  const attempts = Number(row.attempts);
  const correct = Number(row.correct);
  return { attempts, correct, accuracy: accuracyOf(attempts, correct) };
}

export function getOpeningRepertoire(db: Db): OpeningRepertoireOverview {
  const selectedRows = db
    .prepare('SELECT opening_id, color FROM opening_repertoire')
    .all() as unknown as { opening_id: string; color: OpeningColor }[];
  const selected = new Set(selectedRows.map((row) => `${row.opening_id}:${row.color}`));
  const items: OpeningRepertoireItem[] = [];
  let totalSelected = 0;
  let totalAttempts = 0;
  let totalCorrect = 0;

  for (const opening of OPENINGS) {
    for (const color of COLORS) {
      const stats = statsFor(db, opening.id, color);
      const isSelected = selected.has(`${opening.id}:${color}`);
      if (isSelected) totalSelected += 1;
      totalAttempts += stats.attempts;
      totalCorrect += stats.correct;
      items.push({
        openingId: opening.id,
        name: opening.name,
        family: opening.family,
        color,
        steps: playerPlies(opening, color).length,
        selected: isSelected,
        ...stats,
      });
    }
  }

  return {
    items,
    totals: {
      selected: totalSelected,
      attempts: totalAttempts,
      correct: totalCorrect,
      accuracy: accuracyOf(totalAttempts, totalCorrect),
    },
  };
}

export function setOpeningRepertoire(
  db: Db,
  openingId: string,
  color: OpeningColor,
  selected: boolean,
): OpeningRepertoireOverview {
  findOpening(openingId);
  if (selected) {
    db.prepare(
      `INSERT OR IGNORE INTO opening_repertoire (opening_id, color, created_at)
       VALUES (?, ?, ?)`,
    ).run(openingId, color, new Date().toISOString());
  } else {
    db.prepare('DELETE FROM opening_repertoire WHERE opening_id = ? AND color = ?').run(openingId, color);
  }
  return getOpeningRepertoire(db);
}

function promptFor(
  opening: OpeningLine,
  color: OpeningColor,
  ply: number,
  step: number,
  totalSteps: number,
): OpeningQuizPrompt {
  const { fen, lastMoveUci } = positionAt(opening, ply);
  return {
    openingId: opening.id,
    name: opening.name,
    color,
    ply,
    step,
    totalSteps,
    fen,
    lastMoveUci,
    prompt: color === 'w' ? 'Qual é o próximo lance das brancas?' : 'Qual é o próximo lance das pretas?',
  };
}

export function startOpeningQuiz(openingId: string, color: OpeningColor): OpeningQuizPrompt {
  const opening = findOpening(openingId);
  const plies = playerPlies(opening, color);
  const first = plies[0];
  if (first === undefined) throw new AppError(400, 'Esta abertura não tem lances para este lado.');
  return promptFor(opening, color, first, 1, plies.length);
}

export function submitOpeningQuizMove(
  db: Db,
  openingId: string,
  color: OpeningColor,
  ply: number,
  san: string,
): OpeningQuizMoveResult {
  const opening = findOpening(openingId);
  const expected = opening.moves[ply];
  if (expected === undefined || !Number.isInteger(ply) || ply < 0) {
    throw new AppError(400, 'Lance fora da linha principal da abertura.');
  }
  if (sideAt(ply) !== color) {
    throw new AppError(400, 'Não é a vez deste lado nesta posição.');
  }

  const { fen } = positionAt(opening, ply);
  const chess = new Chess(fen);
  let played: string;
  try {
    const move = chess.move(san.trim());
    played = move.san;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AppError(400, `Lance inválido: ${detail}`);
  }

  const correct = played === expected;
  db.prepare(
    `INSERT INTO opening_attempts (opening_id, color, ply, expected_san, played_san, correct, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(openingId, color, ply, expected, played, correct ? 1 : 0, new Date().toISOString());

  const stats = statsFor(db, openingId, color);
  const plies = playerPlies(opening, color);
  const stepIndex = plies.indexOf(ply);
  const current = promptFor(opening, color, ply, stepIndex + 1, plies.length);

  if (!correct) {
    return { correct: false, expected, played, completed: false, next: current, stats };
  }

  const nextPly = plies[stepIndex + 1];
  if (nextPly === undefined) {
    return { correct: true, expected, played, completed: true, next: null, stats };
  }
  return {
    correct: true,
    expected,
    played,
    completed: false,
    next: promptFor(opening, color, nextPly, stepIndex + 2, plies.length),
    stats,
  };
}
