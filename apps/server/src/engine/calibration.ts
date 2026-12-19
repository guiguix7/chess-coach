import { Chess } from 'chess.js';
import { CURATED_PUZZLES } from '../training/content.js';
import { ENGINE_LEVELS, stockfish, type EngineLevel, type EngineScore } from './stockfish.js';

/**
 * Calibração prática dos níveis do bot (não é medição de Elo).
 *
 * Para cada posição da amostra, o Stockfish em força máxima define o melhor
 * lance e a avaliação de referência. Cada nível joga a posição com a sua
 * configuração real (Skill Level ou UCI_Elo + movetime) e o lance escolhido é
 * avaliado: se for o melhor, a perda é 0; senão, perda = avaliação antes −
 * avaliação depois (em centipawns, limitada a maxLossCp). Níveis mais fortes
 * devem acertar mais e perder menos.
 */
export interface CalibrationPosition {
  id: string;
  label: string;
  fen: string;
}

export const CALIBRATION_POSITIONS: readonly CalibrationPosition[] = [
  ...CURATED_PUZZLES.map((puzzle) => ({
    id: puzzle.key,
    label: `curado: ${puzzle.title}`,
    fen: puzzle.fen,
  })),
  {
    id: 'real-19-d4',
    label: 'meio-jogo real: lances 19–22',
    fen: '2k1r3/p1qn1p1r/1ppbb2p/2p1p1p1/2P1P3/1PNPQNB1/P4PPP/2R1R1K1 w - - 5 19',
  },
  {
    id: 'real-20-qd3',
    label: 'meio-jogo real: lance 20',
    fen: '2k1r3/p1qn1p1r/1ppbb2p/4p1p1/2PpP3/1PN1QNB1/P4PPP/2R1R1K1 w - - 0 20',
  },
  {
    id: 'real-22-nxe5',
    label: 'meio-jogo real: lance 22',
    fen: '2k1r3/p1qn3r/1ppbbp1p/4p1p1/2P1P3/1PRQ1NB1/P4PPP/4R1K1 w - - 0 22',
  },
  {
    id: 'tatica-dama-atacada',
    label: 'tática: dama atacada',
    fen: '4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1',
  },
];

export const CALIBRATION_OPTIONS = {
  /** Avaliação de referência (melhor lance e nota antes do lance). */
  baseline: { depth: 16, movetimeMs: 500, multipv: 1 },
  /** Avaliação da posição depois do lance escolhido pelo nível. */
  evaluate: { depth: 12, movetimeMs: 150, multipv: 1 },
  /** Teto da perda em centipawns para uma média que não exploda em mates perdidos. */
  maxLossCp: 1000,
} as const;

export interface CalibrationRow {
  id: string;
  move: string;
  best: string;
  lossCp: number;
  legal: boolean;
}

export interface LevelCalibrationResult {
  elo: number;
  label: string;
  positions: number;
  bestMoves: number;
  bestRate: number;
  averageLossCp: number;
  medianLossCp: number;
  maxLossCp: number;
  averageMs: number;
  illegal: number;
  rows: CalibrationRow[];
}

export interface CalibrationReport {
  baseline: { depth: number; movetimeMs: number };
  evaluate: { depth: number; movetimeMs: number };
  results: LevelCalibrationResult[];
}

/** Avaliação a partir do ponto de vista de quem tem o lance (escala centipawns; mate ~ ±20000). */
export function sideToMoveScore(score: EngineScore | undefined): number {
  if (!score) return 0;
  if (score.mate !== undefined) {
    const sign = score.mate > 0 ? 1 : -1;
    return sign * (20000 - Math.min(Math.abs(score.mate), 30) * 100);
  }
  return score.cp ?? 0;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

export async function calibrateLevels(levelFilter?: readonly number[]): Promise<CalibrationReport> {
  const levels = levelFilter
    ? ENGINE_LEVELS.filter((item) => levelFilter.includes(item.elo))
    : ENGINE_LEVELS;

  const baselines = new Map<string, { best: string; beforeMover: number; turn: 'w' | 'b' }>();
  for (const position of CALIBRATION_POSITIONS) {
    const chess = new Chess(position.fen);
    const base = await stockfish.analyse(position.fen, { ...CALIBRATION_OPTIONS.baseline });
    baselines.set(position.id, {
      best: base.bestMove,
      beforeMover: sideToMoveScore(base.lines[0]?.score),
      turn: chess.turn(),
    });
  }

  const results: LevelCalibrationResult[] = [];
  for (const level of levels) {
    const rows: CalibrationRow[] = [];
    let totalMs = 0;
    for (const position of CALIBRATION_POSITIONS) {
      const info = baselines.get(position.id)!;
      const played = await stockfish.bestMove(position.fen, level);
      totalMs += played.elapsedMs;
      const probe = new Chess(position.fen);
      let legal = true;
      try {
        probe.move({
          from: played.bestMove.slice(0, 2),
          to: played.bestMove.slice(2, 4),
          ...(played.bestMove[4] ? { promotion: played.bestMove[4] } : {}),
        });
      } catch {
        legal = false;
      }

      let lossCp: number = CALIBRATION_OPTIONS.maxLossCp;
      if (legal) {
        if (played.bestMove === info.best) {
          lossCp = 0;
        } else if (probe.isCheckmate()) {
          lossCp = 0;
        } else if (probe.isDraw()) {
          lossCp = Math.max(0, Math.min(CALIBRATION_OPTIONS.maxLossCp, Math.round(info.beforeMover)));
        } else {
          const after = await stockfish.analyse(probe.fen(), { ...CALIBRATION_OPTIONS.evaluate });
          const white =
            probe.turn() === 'w'
              ? sideToMoveScore(after.lines[0]?.score)
              : -sideToMoveScore(after.lines[0]?.score);
          const afterMover = info.turn === 'w' ? white : -white;
          lossCp = Math.max(
            0,
            Math.min(CALIBRATION_OPTIONS.maxLossCp, Math.round(info.beforeMover - afterMover)),
          );
        }
      }

      rows.push({ id: position.id, move: played.bestMove, best: info.best, lossCp, legal });
    }

    const losses = rows.map((row) => row.lossCp);
    const bestMoves = rows.filter((row) => row.legal && row.move === row.best).length;
    results.push({
      elo: level.elo,
      label: level.label,
      positions: rows.length,
      bestMoves,
      bestRate: rows.length === 0 ? 0 : bestMoves / rows.length,
      averageLossCp: rows.length === 0 ? 0 : Math.round(losses.reduce((a, b) => a + b, 0) / rows.length),
      medianLossCp: median(losses),
      maxLossCp: Math.max(0, ...losses),
      averageMs: rows.length === 0 ? 0 : Math.round(totalMs / rows.length),
      illegal: rows.filter((row) => !row.legal).length,
      rows,
    });
  }

  return {
    baseline: { depth: CALIBRATION_OPTIONS.baseline.depth, movetimeMs: CALIBRATION_OPTIONS.baseline.movetimeMs },
    evaluate: { depth: CALIBRATION_OPTIONS.evaluate.depth, movetimeMs: CALIBRATION_OPTIONS.evaluate.movetimeMs },
    results,
  };
}

/* -------------------------------------------------------------------------- */
/* Partidas de calibração entre dois níveis                                    */
/* -------------------------------------------------------------------------- */

export interface MatchOptions {
  /** Teto de tempo por lance para o teste ficar rápido (o padrão do nível continua valendo se for menor). */
  movetimeCapMs?: number;
  maxPlies?: number;
  /** Vantagem em centipawns que encerra a partida como vitória do lado à frente. */
  adjudicateCp?: number;
  evalDepth?: number;
  evalMovetimeMs?: number;
}

export interface MatchGameResult {
  white: number;
  black: number;
  result: '1-0' | '0-1' | '1/2-1/2';
  reason: 'checkmate' | 'draw' | 'adjudication' | 'move-cap';
  plies: number;
  moves: string[];
}

export interface MatchResult {
  a: { elo: number; label: string };
  b: { elo: number; label: string };
  games: MatchGameResult[];
  aPoints: number;
  bPoints: number;
}

export const MATCH_OPTIONS: Required<MatchOptions> = {
  movetimeCapMs: 200,
  maxPlies: 60,
  adjudicateCp: 400,
  evalDepth: 10,
  evalMovetimeMs: 100,
};

/** Joga 2 partidas entre dois níveis (uma com cada cor), com adjudicação por avaliação. */
export async function playMatch(
  levelA: EngineLevel,
  levelB: EngineLevel,
  options: MatchOptions = {},
): Promise<MatchResult> {
  const opts = { ...MATCH_OPTIONS, ...options };
  const games: MatchGameResult[] = [];

  for (let gameIndex = 0; gameIndex < 2; gameIndex++) {
    const chess = new Chess();
    const white = gameIndex === 0 ? levelA : levelB;
    const black = gameIndex === 0 ? levelB : levelA;
    const moves: string[] = [];
    let result: MatchGameResult['result'] | null = null;
    let reason: MatchGameResult['reason'] = 'move-cap';

    while (!chess.isGameOver() && moves.length < opts.maxPlies) {
      const level = chess.turn() === 'w' ? white : black;
      const played = await stockfish.bestMove(chess.fen(), {
        ...level,
        movetimeMs: Math.min(level.movetimeMs, opts.movetimeCapMs),
      });
      let move;
      try {
        move = chess.move({
          from: played.bestMove.slice(0, 2),
          to: played.bestMove.slice(2, 4),
          ...(played.bestMove[4] ? { promotion: played.bestMove[4] } : {}),
        });
      } catch {
        throw new Error(`Nível ${level.elo} devolveu lance ilegal: ${played.bestMove}`);
      }
      moves.push(move.san);

      if (chess.isCheckmate()) {
        result = chess.turn() === 'w' ? '0-1' : '1-0';
        reason = 'checkmate';
        break;
      }
      if (chess.isDraw()) {
        result = '1/2-1/2';
        reason = 'draw';
        break;
      }
      if (moves.length % 2 === 0) {
        const evaluated = await stockfish.analyse(chess.fen(), {
          depth: opts.evalDepth,
          movetimeMs: opts.evalMovetimeMs,
          multipv: 1,
        });
        const raw = sideToMoveScore(evaluated.lines[0]?.score);
        const whiteScore = chess.turn() === 'w' ? raw : -raw;
        if (Math.abs(whiteScore) >= opts.adjudicateCp) {
          result = whiteScore > 0 ? '1-0' : '0-1';
          reason = 'adjudication';
          break;
        }
      }
    }

    games.push({
      white: white.elo,
      black: black.elo,
      result: result ?? '1/2-1/2',
      reason: result ? reason : 'move-cap',
      plies: moves.length,
      moves,
    });
  }

  const pointsFor = (elo: number) =>
    games.reduce((sum, game) => {
      if (game.result === '1/2-1/2') return sum + 0.5;
      const winner = game.result === '1-0' ? game.white : game.black;
      return sum + (winner === elo ? 1 : 0);
    }, 0);

  return {
    a: { elo: levelA.elo, label: levelA.label },
    b: { elo: levelB.elo, label: levelB.label },
    games,
    aPoints: pointsFor(levelA.elo),
    bPoints: pointsFor(levelB.elo),
  };
}
