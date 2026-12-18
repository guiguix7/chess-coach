import type { Game, PgnResult } from '../../lib/api';

export const RESULT_REASON_LABEL: Record<string, string> = {
  checkmate: 'Xeque-mate',
  stalemate: 'Afogamento',
  'insufficient-material': 'Material insuficiente',
  'fivefold-repetition': 'Repetição quíntupla',
  'seventy-five-move': 'Regra dos 75 lances',
  'threefold-claim': 'Tripla repetição reivindicada',
  'fifty-move-claim': 'Regra dos 50 lances reivindicada',
  agreement: 'Acordo mútuo',
  resignation: 'Desistência',
  timeout: 'Tempo esgotado',
  abandoned: 'Partida abandonada',
};

export type Outcome = 'win' | 'loss' | 'draw';

export function outcomeFor(game: Game, result: PgnResult): Outcome | null {
  if (result === '*') return null;
  if (result === '1/2-1/2') return 'draw';
  const playerWon = (result === '1-0' && game.player_color === 'w') || (result === '0-1' && game.player_color === 'b');
  return playerWon ? 'win' : 'loss';
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  win: 'Vitória',
  loss: 'Derrota',
  draw: 'Empate',
};

export function colorLabel(color: 'w' | 'b'): string {
  return color === 'w' ? 'Brancas' : 'Pretas';
}
