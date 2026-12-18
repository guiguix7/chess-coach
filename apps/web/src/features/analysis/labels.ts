import type { MoveClass, PositionEval } from '../../lib/api';

export const MOVE_CLASS_LABELS: Record<MoveClass, string> = {
  best: 'Melhor jogada',
  excellent: 'Excelente',
  'very-good': 'Muito boa',
  good: 'Boa',
  acceptable: 'Precisão aceitável',
  inaccuracy: 'Imprecisão',
  mistake: 'Erro',
  blunder: 'Erro grave',
  'decisive-blunder': 'Decisivamente perdedor',
};

export const CLASS_BADGE: Record<MoveClass, string> = {
  best: 'border-moss-500/40 bg-moss-500/15 text-moss-400',
  excellent: 'border-moss-500/30 bg-moss-500/10 text-moss-400',
  'very-good': 'border-ink-600 bg-ink-800 text-sage-200',
  good: 'border-ink-600 bg-ink-800 text-sage-200',
  acceptable: 'border-ink-600 bg-ink-800 text-sand-200',
  inaccuracy: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  mistake: 'border-rust-500/35 bg-rust-500/10 text-rust-400',
  blunder: 'border-rust-500/45 bg-rust-500/15 text-rust-400',
  'decisive-blunder': 'border-rust-500/60 bg-rust-500/25 text-rust-400',
};

export const PHASE_LABELS: Record<'opening' | 'middlegame' | 'endgame', string> = {
  opening: 'Abertura',
  middlegame: 'Meio-jogo',
  endgame: 'Final',
};

export function evalNumber(value: PositionEval | undefined): number {
  if (!value) return 0;
  if (value.terminal === 'white-mate') return 10000;
  if (value.terminal === 'black-mate') return -10000;
  if (value.terminal === 'draw') return 0;
  if (value.mate !== undefined) {
    return value.mate > 0 ? 10000 - value.mate * 10 : -10000 - value.mate * 10;
  }
  return value.cp ?? 0;
}

/** Texto curto na perspectiva das brancas. */
export function evalLabel(value: PositionEval | undefined): string {
  if (!value) return '—';
  if (value.terminal === 'white-mate') return '1-0 (mate)';
  if (value.terminal === 'black-mate') return '0-1 (mate)';
  if (value.terminal === 'draw') return '½-½ (empate)';
  if (value.mate !== undefined) {
    return `${value.mate > 0 ? '+' : '−'}M${Math.abs(value.mate)}`;
  }
  const cp = value.cp ?? 0;
  const sign = cp > 0 ? '+' : cp < 0 ? '−' : '';
  return `${sign}${(Math.abs(cp) / 100).toFixed(2).replace('.', ',')}`;
}

/** Expectativa de vitória das brancas (0–100), mesma curva documentada em docs/ANALYSIS.md. */
export function winPercentEval(value: PositionEval | undefined): number {
  if (!value) return 50;
  if (value.terminal === 'white-mate') return 100;
  if (value.terminal === 'black-mate') return 0;
  if (value.terminal === 'draw') return 50;
  if (value.mate !== undefined) return value.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, value.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const CONFIDENCE_LABELS: Record<'alta' | 'media' | 'baixa', string> = {
  alta: 'Confiança alta',
  media: 'Confiança média',
  baixa: 'Confiança baixa',
};
