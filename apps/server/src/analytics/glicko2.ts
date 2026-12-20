/**
 * Glicko-2 (Glickman, 2013) para o rating interno do ChessCoach.
 * Não é Elo oficial: os ratings dos bots são níveis internos, com calibração
 * parcial documentada em docs/BOT-LEVELS.md.
 */

export interface GlickoState {
  rating: number;
  rd: number;
  volatility: number;
}

export interface GlickoUpdate {
  state: GlickoState;
  delta: number;
}

const SCALE = 173.7178;
const DEFAULT_RATING = 1200;
const DEFAULT_RD = 350;
const DEFAULT_VOLATILITY = 0.06;
const TAU = 0.5;

export function initialGlicko(): GlickoState {
  return { rating: DEFAULT_RATING, rd: DEFAULT_RD, volatility: DEFAULT_VOLATILITY };
}

/** Atualiza o jogador contra um único adversário/resultado (1, 0.5 ou 0). */
export function updateGlicko2(
  state: GlickoState,
  opponent: { rating: number; rd: number },
  score: 0 | 0.5 | 1,
): GlickoUpdate {
  const mu = (state.rating - 1500) / SCALE;
  const phi = state.rd / SCALE;
  const muJ = (opponent.rating - 1500) / SCALE;
  const phiJ = Math.max(opponent.rd, 1) / SCALE;

  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const e = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * e * (1 - e));
  const delta = v * g * (score - e);
  const a = Math.log(state.volatility * state.volatility);

  const f = (x: number): number => {
    const ex = Math.exp(x);
    const denominator = 2 * (phi * phi + v + ex) ** 2;
    return (
      (ex * (delta * delta - phi * phi - v - ex)) / denominator - (x - a) / (TAU * TAU)
    );
  };

  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(A - k * TAU) < 0 && k < 1000) k += 1;
    B = A - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let iteration = 0; iteration < 100 && Math.abs(B - A) > 1e-7; iteration += 1) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const newVolatility = Math.exp(A / 2);
  const phiPre = Math.sqrt(phi * phi + newVolatility * newVolatility);
  const phiNew = 1 / Math.sqrt(1 / (phiPre * phiPre) + 1 / v);
  const muNew = mu + phiNew * phiNew * g * (score - e);

  const rating = 1500 + SCALE * muNew;
  const rd = Math.min(350, Math.max(30, SCALE * phiNew));
  return {
    state: { rating, rd, volatility: newVolatility },
    delta: rating - state.rating,
  };
}

export function glickoInterval(state: GlickoState): { low: number; high: number } {
  return {
    low: Math.round((state.rating - 1.96 * state.rd) * 10) / 10,
    high: Math.round((state.rating + 1.96 * state.rd) * 10) / 10,
  };
}

export function confidenceForRd(rd: number): 'alta' | 'media' | 'baixa' {
  if (rd <= 80) return 'alta';
  if (rd <= 150) return 'media';
  return 'baixa';
}
