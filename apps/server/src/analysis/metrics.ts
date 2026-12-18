/**
 * Métricas objetivas de análise. Documentadas em docs/ANALYSIS.md.
 * As pontuações são sempre relativas às brancas quando indicado;
 * a perda de centipawns e a classificação usam a perspectiva de quem jogou.
 */

export type Side = 'w' | 'b';

export interface PositionEval {
  cp?: number;
  mate?: number;
  terminal?: 'white-mate' | 'black-mate' | 'draw';
}

export type MoveClass =
  | 'best'
  | 'excellent'
  | 'very-good'
  | 'good'
  | 'acceptable'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'decisive-blunder';

export const MOVE_CLASSES: readonly MoveClass[] = [
  'best',
  'excellent',
  'very-good',
  'good',
  'acceptable',
  'inaccuracy',
  'mistake',
  'blunder',
  'decisive-blunder',
];

export const MOVE_CLASS_LABELS_PT: Record<MoveClass, string> = {
  best: 'Melhor jogada',
  excellent: 'Excelente',
  'very-good': 'Muito boa',
  good: 'Boa',
  acceptable: 'Precisão aceitável',
  inaccuracy: 'Imprecisão',
  mistake: 'Erro',
  blunder: 'Erro grave',
  'decisive-blunder': 'Lance decisivamente perdedor',
};

/** Converte a avaliação para a perspectiva das brancas. */
export function whitePerspective(score: PositionEval, turn: Side): PositionEval {
  if (score.terminal) return score;
  if (turn === 'w') return score;
  const flipped: PositionEval = {};
  if (score.cp !== undefined) flipped.cp = -score.cp;
  if (score.mate !== undefined) flipped.mate = -score.mate;
  return flipped;
}

/** Valor numérico em centipawns na perspectiva das brancas (mate ≈ ±10000). */
export function evalNumberWhite(score: PositionEval): number {
  if (score.terminal === 'white-mate') return 10000;
  if (score.terminal === 'black-mate') return -10000;
  if (score.terminal === 'draw') return 0;
  if (score.mate !== undefined) {
    return score.mate > 0 ? 10000 - score.mate * 10 : -10000 - score.mate * 10;
  }
  return score.cp ?? 0;
}

export function evalNumberFor(score: PositionEval, mover: Side): number {
  const value = evalNumberWhite(score);
  return mover === 'w' ? value : -value;
}

export type ResultStage = 'win' | 'draw' | 'loss';

/** Vantagem de quem jogou: vitória a partir de +2 peões, derrota a partir de -2. */
export function resultStage(moverScore: number): ResultStage {
  if (moverScore >= 200) return 'win';
  if (moverScore <= -200) return 'loss';
  return 'draw';
}

const RANK: Record<MoveClass, number> = {
  best: 0,
  excellent: 1,
  'very-good': 2,
  good: 3,
  acceptable: 4,
  inaccuracy: 5,
  mistake: 6,
  blunder: 7,
  'decisive-blunder': 8,
};

function worse(a: MoveClass, b: MoveClass): MoveClass {
  return RANK[a] >= RANK[b] ? a : b;
}

function capAt(current: MoveClass, maximum: MoveClass): MoveClass {
  return RANK[current] > RANK[maximum] ? maximum : current;
}

function baseClass(loss: number): MoveClass {
  if (loss <= 10) return 'excellent';
  if (loss <= 30) return 'very-good';
  if (loss <= 65) return 'good';
  if (loss <= 110) return 'acceptable';
  if (loss <= 180) return 'inaccuracy';
  if (loss <= 320) return 'mistake';
  if (loss <= 580) return 'blunder';
  return 'decisive-blunder';
}

export interface ClassifyInput {
  isBest: boolean;
  /** Perda em centipawns na perspectiva de quem jogou (>= 0). */
  loss: number;
  /** Avaliação antes do lance, na perspectiva de quem jogou. */
  before: number;
  /** Avaliação depois do lance, na perspectiva de quem jogou. */
  after: number;
}

/**
 * Limiares fixos de centipawns formam a base; o contexto de resultado
 * (vitória/empate/derrota) ajusta a classificação. Ver docs/ANALYSIS.md.
 */
export function classifyMove(input: ClassifyInput): MoveClass {
  const { isBest, loss, before, after } = input;
  const beforeStage = resultStage(before);
  const afterStage = resultStage(after);

  if (isBest && !(beforeStage === 'win' && afterStage === 'loss')) return 'best';

  const cls = baseClass(loss);

  if (beforeStage === 'win') {
    if (afterStage === 'loss') return 'decisive-blunder';
    if (afterStage === 'draw') return worse(cls, 'mistake');
    return capAt(cls, 'inaccuracy');
  }

  if (beforeStage === 'loss') {
    if (afterStage === 'loss') return capAt(cls, 'mistake');
    return cls;
  }

  // Antes em posição de empate
  if (afterStage === 'loss') {
    let out = worse(cls, 'mistake');
    if (loss >= 250) out = worse(out, 'blunder');
    if (after <= -700) out = 'decisive-blunder';
    return out;
  }
  return cls;
}

/** Probabilidade de vitória (0–100) a partir de centipawns, estilo Lichess. */
export function winPercent(cp: number): number {
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Precisão "ChessCoach" por lance, 0–100. Fórmula explícita inspirada na
 * fórmula pública da Lichess; não é uma medida universal de qualidade.
 */
export function moveAccuracy(beforeMover: number, afterMover: number, isBest = false): number {
  if (isBest) return 100;
  const drop = Math.max(0, winPercent(beforeMover) - winPercent(afterMover));
  const value = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
