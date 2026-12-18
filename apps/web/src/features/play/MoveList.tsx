import { useEffect, useRef } from 'react';
import type { Move } from '../../lib/api';

interface MoveListProps {
  moves: Move[];
}

interface MoveRow {
  number: number;
  white?: Move;
  black?: Move;
}

export function MoveList({ moves }: MoveListProps) {
  const rows: MoveRow[] = [];
  for (const move of moves) {
    const number = Math.ceil(move.ply / 2);
    let row = rows[number - 1];
    if (!row) {
      row = { number };
      rows[number - 1] = row;
    }
    if (move.ply % 2 === 1) row.white = move;
    else row.black = move;
  }

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [moves.length]);

  const lastPly = moves.length;

  return (
    <div ref={listRef} className="max-h-56 overflow-y-auto pr-1 lg:max-h-80" aria-label="Histórico de lances">
      {rows.length === 0 ? (
        <p className="py-4 text-sm text-sage-400">Os lances aparecerão aqui.</p>
      ) : (
        <ol className="space-y-0.5 font-mono text-sm">
          {rows.map((row) => (
            <li
              key={row.number}
              className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1 rounded-lg px-2 py-1"
            >
              <span className="text-xs text-sage-500">{row.number}.</span>
              <MoveCell move={row.white} highlight={row.white?.ply === lastPly} />
              <MoveCell move={row.black} highlight={row.black?.ply === lastPly} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function MoveCell({ move, highlight }: { move?: Move; highlight: boolean }) {
  if (!move) return <span className="text-sage-500/50">—</span>;
  return (
    <span
      className={
        highlight
          ? 'rounded-md bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-300'
          : 'px-1.5 py-0.5 text-sand-100'
      }
    >
      {move.san}
    </span>
  );
}
