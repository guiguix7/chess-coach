import { useEffect, useRef } from 'react';
import type { AnalysisReport, Move, MoveClass } from '../../lib/api';
import { CLASS_BADGE, MOVE_CLASS_LABELS } from './labels';

interface AnalysisMoveListProps {
  moves: Move[];
  report: AnalysisReport | null;
  selectedPly: number;
  onSelect: (ply: number) => void;
}

interface Entry {
  ply: number;
  san: string;
  classification?: MoveClass;
}

interface Row {
  number: number;
  white?: Entry;
  black?: Entry;
}

export function AnalysisMoveList({ moves, report, selectedPly, onSelect }: AnalysisMoveListProps) {
  const entries: Entry[] = report
    ? report.moves.map((move) => ({
        ply: move.ply,
        san: move.san,
        classification: move.classification,
      }))
    : moves.map((move) => ({ ply: move.ply, san: move.san }));

  const rows: Row[] = [];
  for (const entry of entries) {
    const number = Math.ceil(entry.ply / 2);
    let row = rows[number - 1];
    if (!row) {
      row = { number };
      rows[number - 1] = row;
    }
    if (entry.ply % 2 === 1) row.white = entry;
    else row.black = entry;
  }

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const current = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
    current?.scrollIntoView({ block: 'nearest' });
  }, [selectedPly, entries.length]);

  return (
    <div ref={listRef} className="max-h-64 overflow-y-auto pr-1" aria-label="Lances da partida analisada">
      {rows.length === 0 ? (
        <p className="py-3 text-sm text-sage-400">Sem lances.</p>
      ) : (
        <ol className="space-y-0.5 font-mono text-sm">
          {rows.map((row) => (
            <li key={row.number} className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1">
              <span className="text-xs text-sage-500">{row.number}.</span>
              <MoveCell entry={row.white} selected={selectedPly === row.white?.ply} onSelect={onSelect} />
              <MoveCell entry={row.black} selected={selectedPly === row.black?.ply} onSelect={onSelect} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

interface MoveCellProps {
  entry?: Entry;
  selected: boolean;
  onSelect: (ply: number) => void;
}

function MoveCell({ entry, selected, onSelect }: MoveCellProps) {
  if (!entry) return <span className="px-1.5 text-sage-500/50">—</span>;
  const badge = entry.classification ? CLASS_BADGE[entry.classification] : '';
  const label = entry.classification ? MOVE_CLASS_LABELS[entry.classification] : 'Lance';
  return (
    <button
      type="button"
      onClick={() => onSelect(entry.ply)}
      aria-current={selected ? 'true' : undefined}
      title={entry.classification ? `${entry.san} · ${label}` : entry.san}
      className={`flex items-center justify-between gap-1 rounded-lg border px-1.5 py-1 text-left transition ${
        selected
          ? 'border-amber-400 bg-amber-500/20 text-sand-50'
          : badge || 'border-transparent text-sand-100 hover:border-ink-600 hover:bg-ink-800'
      }`}
    >
      <span className="font-semibold">{entry.san}</span>
      {entry.classification && (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            entry.classification === 'inaccuracy'
              ? 'bg-amber-400'
              : entry.classification === 'mistake' ||
                  entry.classification === 'blunder' ||
                  entry.classification === 'decisive-blunder'
                ? 'bg-rust-400'
                : entry.classification === 'best'
                  ? 'bg-moss-400'
                  : 'bg-sage-400'
          }`}
          aria-hidden="true"
        />
      )}
    </button>
  );
}
