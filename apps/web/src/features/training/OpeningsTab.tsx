import { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { TrainingOpening } from '../../lib/api';
import { Board } from '../play/Board';
import { usePlyKeys } from '../../lib/usePlyKeys';
import { getTheme, loadThemeId } from '../play/themes';

export const FAMILY_LABELS: Record<TrainingOpening['family'], string> = {
  aberta: 'Abertura aberta',
  semiaberta: 'Semiaberta',
  fechada: 'Fechada',
};

export function fenAfter(moves: string[], plies: number): string {
  const chess = new Chess();
  for (const san of moves.slice(0, plies)) {
    try {
      if (!chess.move(san)) break;
    } catch {
      break;
    }
  }
  return chess.fen();
}

interface OpeningsTabProps {
  openings: TrainingOpening[];
}

export function OpeningsTab({ openings }: OpeningsTabProps) {
  const [selectedId, setSelectedId] = useState(openings[0]?.id ?? '');
  const [line, setLine] = useState<'main' | 'trap'>('main');
  const [ply, setPly] = useState(0);
  const theme = useMemo(() => getTheme(loadThemeId()), []);
  const navRef = useRef<{ prev: () => void; next: () => void }>({
    prev: () => undefined,
    next: () => undefined,
  });

  usePlyKeys(
    () => navRef.current.prev(),
    () => navRef.current.next(),
  );

  const opening = openings.find((item) => item.id === selectedId) ?? openings[0] ?? null;
  if (!opening) {
    return (
      <div className="card p-8 text-center text-sm text-sage-300">
        Nenhuma abertura disponível.
      </div>
    );
  }

  const hasTrap = Boolean(opening.trap);
  const activeLine = line === 'trap' && opening.trap ? opening.trap.moves : opening.moves;
  const safePly = Math.min(ply, activeLine.length);

  navRef.current = {
    prev: () => setPly(Math.max(0, safePly - 1)),
    next: () => setPly(Math.min(activeLine.length, safePly + 1)),
  };

  const selectOpening = (id: string) => {
    setSelectedId(id);
    setLine('main');
    setPly(0);
  };

  const selectLine = (next: 'main' | 'trap') => {
    setLine(next);
    setPly(0);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
      <nav aria-label="Aberturas" className="card p-3">
        <p className="eyebrow px-2 pb-2 pt-1">Aberturas</p>
        <ul className="space-y-1">
          {openings.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => selectOpening(item.id)}
                aria-current={item.id === opening.id ? 'true' : undefined}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm transition ${
                  item.id === opening.id
                    ? 'bg-amber-500/15 font-semibold text-amber-300'
                    : 'text-sage-300 hover:bg-ink-800 hover:text-sand-100'
                }`}
              >
                {item.name}
                <span className="mt-0.5 block text-[10px] font-normal uppercase tracking-wider text-sage-500">
                  {FAMILY_LABELS[item.family]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)] xl:items-start">
        <div className="space-y-3">
          <div className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">{FAMILY_LABELS[opening.family]}</p>
                <h2 className="display mt-1 text-2xl text-sand-50">{opening.name}</h2>
              </div>
              {hasTrap && (
                <div className="flex gap-1 rounded-lg border border-ink-600 p-0.5">
                  <button
                    type="button"
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      line === 'main' ? 'bg-amber-500/15 text-amber-300' : 'text-sage-400 hover:text-sand-100'
                    }`}
                    onClick={() => selectLine('main')}
                  >
                    Linha principal
                  </button>
                  <button
                    type="button"
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      line === 'trap' ? 'bg-amber-500/15 text-amber-300' : 'text-sage-400 hover:text-sand-100'
                    }`}
                    onClick={() => selectLine('trap')}
                  >
                    Armadilha
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3">
              <Board
                fen={fenAfter(activeLine, safePly)}
                orientation="white"
                playerColor="w"
                interactive={false}
                onMove={() => undefined}
                theme={theme}
                showCoordinates
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={safePly === 0}
                onClick={() => setPly((value) => Math.max(0, value - 1))}
              >
                ‹ Anterior
              </button>
              <span className="font-mono text-xs text-sage-400">
                {safePly} / {activeLine.length}
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={safePly >= activeLine.length}
                onClick={() => setPly((value) => Math.min(activeLine.length, value + 1))}
              >
                Próximo ›
              </button>
            </div>
            <p className="mt-1.5 text-center text-[11px] text-sage-500">
              Setas ← → do teclado também navegam pelos lances.
            </p>

            <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Lances da linha">
              {activeLine.map((san, index) => (
                <li key={`${index}-${san}`}>
                  <button
                    type="button"
                    onClick={() => setPly(index + 1)}
                    className={`rounded-md border px-2 py-1 font-mono text-xs transition ${
                      safePly === index + 1
                        ? 'border-amber-400/70 bg-amber-500/10 text-amber-300'
                        : 'border-ink-700 bg-ink-900/50 text-sage-200 hover:border-amber-500/40'
                    }`}
                  >
                    {index % 2 === 0 ? `${Math.floor(index / 2) + 1}. ` : ''}
                    {san}
                  </button>
                </li>
              ))}
            </ol>
          </div>

          {line === 'trap' && opening.trap && (
            <div className="rounded-xl border border-rust-500/35 bg-rust-500/10 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rust-400">Armadilha</p>
              <p className="mt-1 text-sm leading-relaxed text-sand-100">{opening.trap.note}</p>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <section className="card p-4">
            <p className="eyebrow">Ideias</p>
            <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-sage-200">
              {opening.ideas.map((idea) => (
                <li key={idea} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
                  <span>{idea}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="card p-4">
            <p className="eyebrow">Planos típicos</p>
            <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-sage-200">
              {opening.plans.map((plan) => (
                <li key={plan} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-moss-400" aria-hidden="true" />
                  <span>{plan}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="card p-4">
            <p className="eyebrow">Erros frequentes</p>
            <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-sage-200">
              {opening.commonMistakes.map((mistake) => (
                <li key={mistake} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-rust-400" aria-hidden="true" />
                  <span>{mistake}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
