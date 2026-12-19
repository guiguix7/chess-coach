/** Atraso "humano" antes de o bot jogar (ms). */
export const BOT_MIN_DELAY_MS = 450;
export const BOT_MAX_DELAY_MS = 1100;

/**
 * Tempo de "pensar" do bot: níveis mais fortes demoram um pouco mais e há
 * variação aleatória de ±25% para não parecer um relógio. O tempo total do
 * lance é este atraso mais o cálculo do Stockfish.
 */
export function botDelayMs(levelElo: number | null, random: () => number = Math.random): number {
  const elo = Math.max(400, Math.min(2800, levelElo ?? 800));
  const base = 450 + ((elo - 400) / 2400) * 550;
  const jitter = 0.75 + random() * 0.5;
  return Math.round(Math.min(BOT_MAX_DELAY_MS, Math.max(BOT_MIN_DELAY_MS, base * jitter)));
}
