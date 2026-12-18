import type { PlayerColor } from '../../lib/api';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

const OPTIONS: readonly { piece: PromotionPiece; name: string; glyph: string }[] = [
  { piece: 'q', name: 'Dama', glyph: '♕' },
  { piece: 'r', name: 'Torre', glyph: '♖' },
  { piece: 'b', name: 'Bispo', glyph: '♗' },
  { piece: 'n', name: 'Cavalo', glyph: '♘' },
];

interface PromotionDialogProps {
  color: PlayerColor;
  onSelect: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

export function PromotionDialog({ color, onSelect, onCancel }: PromotionDialogProps) {
  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-ink-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Escolher peça de promoção"
    >
      <div className="card w-full max-w-xs p-4">
        <p className="eyebrow">Promoção</p>
        <p className="mt-1 text-sm text-sage-300">Escolha a nova peça do peão.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {OPTIONS.map((option) => (
            <button
              key={option.piece}
              type="button"
              onClick={() => onSelect(option.piece)}
              className="group flex flex-col items-center gap-1 rounded-xl border border-ink-600 bg-ink-900/70 px-3 py-3 text-sand-100 transition hover:border-amber-500 hover:bg-amber-500/10"
            >
              <span
                className="font-display text-4xl leading-none"
                style={{ color: color === 'w' ? '#f4efe4' : '#141915', WebkitTextStroke: color === 'w' ? undefined : '1px #c7b99d' }}
                aria-hidden="true"
              >
                {option.glyph}
              </span>
              <span className="text-xs font-semibold tracking-wide text-sage-300 group-hover:text-amber-300">
                {option.name}
              </span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost mt-4 w-full" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
