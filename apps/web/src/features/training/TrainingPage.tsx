import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  api,
  type AdaptiveTraining,
  type TrainingCategory,
  type TrainingLibrary,
  type TrainingOverview,
  type TrainingPuzzle,
} from '../../lib/api';
import { LessonsTab } from './LessonsTab';
import { OpeningsTab } from './OpeningsTab';
import { OpeningTrainer } from './OpeningTrainer';
import { PuzzleTrainer } from './PuzzleTrainer';

type Tab = 'praticar' | 'aberturas' | 'fundamentos';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function percent(value: number | null): string {
  if (value === null) return '—';
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

export function TrainingPage() {
  const [tab, setTab] = useState<Tab>('praticar');
  const [openingMode, setOpeningMode] = useState<'estudar' | 'treinar'>('estudar');
  const [overview, setOverview] = useState<TrainingOverview | null>(null);
  const [library, setLibrary] = useState<TrainingLibrary | null>(null);
  const [queue, setQueue] = useState<TrainingPuzzle[] | null>(null);
  const [index, setIndex] = useState(0);
  const [dueOnly, setDueOnly] = useState(true);
  const [category, setCategory] = useState<TrainingCategory | ''>('');
  const [adaptive, setAdaptive] = useState<AdaptiveTraining | null>(null);
  const [adaptiveMode, setAdaptiveMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [queueLoading, setQueueLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await api.trainingOverview());
    } catch (caught) {
      setError(messageOf(caught));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const [overviewData, libraryData, adaptiveData] = await Promise.all([
          api.trainingOverview(),
          api.trainingLibrary(),
          api.adaptiveTraining().catch(() => null),
        ]);
        if (!alive) return;
        setOverview(overviewData);
        setLibrary(libraryData);
        setAdaptive(adaptiveData);
      } catch (caught) {
        if (alive) setError(messageOf(caught));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      setQueueLoading(true);
      try {
        if (adaptiveMode) {
          const recommendation = await api.adaptiveTraining();
          if (!alive) return;
          setAdaptive(recommendation);
          setQueue(recommendation.puzzles);
          setIndex(0);
          return;
        }
        const list = await api.trainingPuzzles({
          due: dueOnly || undefined,
          category: category || undefined,
          limit: 60,
        });
        if (!alive) return;
        setQueue(list);
        setIndex(0);
      } catch (caught) {
        if (alive) setError(messageOf(caught));
      } finally {
        if (alive) setQueueLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [dueOnly, category, reloadTick, adaptiveMode]);

  const current = queue && queue.length > 0 ? queue[Math.min(index, queue.length - 1)] ?? null : null;

  const chooseManualFilter = () => {
    setAdaptiveMode(false);
  };

  const startAdaptive = () => {
    if (adaptiveMode) setReloadTick((value) => value + 1);
    else setAdaptiveMode(true);
  };

  const handleNext = () => {
    if (queue && index + 1 < queue.length) {
      setIndex(index + 1);
    } else {
      setReloadTick((value) => value + 1);
    }
  };

  const selectTab = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    // Ao voltar para a prática, recarrega a fila para refletir exercícios já resolvidos.
    if (next === 'praticar') setReloadTick((value) => value + 1);
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'praticar', label: 'Praticar' },
    { id: 'aberturas', label: 'Aberturas' },
    { id: 'fundamentos', label: 'Fundamentos' },
  ];

  return (
    <div className="animate-rise">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Treino</p>
          <h1 className="display mt-2 text-3xl text-sand-50 sm:text-4xl">Treinar com propósito</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-sage-300">
            Exercícios dos seus próprios erros, táticas e finais com repetição espaçada, além de
            aberturas e fundamentos explicados. O que você erra volta na hora certa.
          </p>
        </div>
        <Link to="/" className="btn btn-ghost">
          Jogar uma partida
        </Link>
      </div>

      <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-ink-700 bg-ink-900/60 p-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => selectTab(item.id)}
            aria-pressed={tab === item.id}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === item.id
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-sage-300 hover:text-sand-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3"
          role="alert"
        >
          <p className="text-sm text-rust-400">{error}</p>
          <button type="button" className="btn btn-ghost" onClick={() => setError(null)}>
            Fechar
          </button>
        </div>
      )}

      {loading && !overview && (
        <div className="card p-8 text-center">
          <p className="text-sm text-sage-300">Carregando treino…</p>
        </div>
      )}

      {tab === 'praticar' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Pendentes agora" value={String(overview.totals.dueNow)} hint="revisões devidas" highlight />
            <StatCard label="Exercícios" value={String(overview.totals.puzzles)} hint="no seu treino" />
            <StatCard
              label="Dos seus erros"
              value={String(overview.totals.ownErrors)}
              hint={overview.totals.ownErrors === 1 ? 'exercício gerado' : 'exercícios gerados'}
            />
            <StatCard
              label="Acertos"
              value={percent(overview.attempts.accuracy)}
              hint={
                overview.attempts.total === 0
                  ? 'nenhuma tentativa ainda'
                  : `${overview.attempts.correct} de ${overview.attempts.total} tentativas`
              }
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por categoria">
              <FilterChip active={adaptiveMode} onClick={startAdaptive}>
                Adaptativo
              </FilterChip>
              <FilterChip
                active={!adaptiveMode && category === ''}
                onClick={() => {
                  chooseManualFilter();
                  setCategory('');
                }}
              >
                Todas
              </FilterChip>
              {overview.categories.map((item) => (
                <FilterChip
                  key={item.category}
                  active={!adaptiveMode && category === item.category}
                  onClick={() => {
                    chooseManualFilter();
                    setCategory(item.category);
                  }}
                >
                  {item.label} <span className="ml-1 text-[10px] opacity-75">{item.due}</span>
                </FilterChip>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-sage-300">
              <input
                type="checkbox"
                checked={dueOnly}
                onChange={(event) => {
                  chooseManualFilter();
                  setDueOnly(event.target.checked);
                }}
                className="accent-amber-500"
              />
              Só pendentes
            </label>
          </div>

          {adaptive && (
            <div className="card border-amber-500/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="eyebrow">Treino adaptativo</p>
                  <p className="mt-1 text-sm leading-relaxed text-sand-100">{adaptive.reason}</p>
                  {adaptive.evidence.weakestSkills.length > 0 && (
                    <p className="mt-1 text-[11px] text-sage-400">
                      Evidências: {adaptive.evidence.weakestSkills.map((skill) => `${skill.label} ${percent(skill.value)} (${skill.observations} obs.)`).join(' · ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-primary shrink-0"
                  onClick={startAdaptive}
                  disabled={queueLoading}
                >
                  {adaptiveMode ? 'Recarregar recomendados' : 'Praticar recomendados'}
                </button>
              </div>
            </div>
          )}

          {queueLoading && queue === null && (
            <div className="card p-8 text-center">
              <p className="text-sm text-sage-300">Carregando exercícios…</p>
            </div>
          )}

          {queue !== null && !queueLoading && current && (
            <PuzzleTrainer
              key={current.id}
              puzzle={current}
              position={index + 1}
              queueLength={queue.length}
              onFinished={() => void loadOverview()}
              onNext={handleNext}
            />
          )}

          {queue !== null && queue.length === 0 && (
            <div className="card p-8 text-center">
              <p className="eyebrow">{dueOnly ? 'Tudo em dia' : 'Nenhum exercício'}</p>
              <h2 className="display mt-2 text-2xl text-sand-50">
                {dueOnly ? 'Nenhuma revisão pendente agora' : 'Nada nesta categoria'}
              </h2>
              <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-sage-300">
                {dueOnly
                  ? 'Os exercícios revisados voltam nos próximos dias (1, 3, 7, 14 e 30 dias). Você pode praticar todos agora ou analisar uma partida para gerar exercícios dos seus erros.'
                  : 'Jogue e analise uma partida para criar exercícios dos seus erros, ou escolha outra categoria.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {dueOnly && (
                  <button type="button" className="btn btn-primary" onClick={() => setDueOnly(false)}>
                    Praticar todos
                  </button>
                )}
                {category !== '' && (
                  <button type="button" className="btn btn-ghost" onClick={() => setCategory('')}>
                    Ver todas as categorias
                  </button>
                )}
                <Link to="/analysis" className="btn btn-ghost">
                  Ir para o histórico
                </Link>
              </div>
            </div>
          )}

          {overview.recent.length > 0 && (
            <div className="card p-4">
              <p className="eyebrow">Tentativas recentes</p>
              <ul className="mt-2 divide-y divide-ink-700/70">
                {overview.recent.map((item, itemIndex) => (
                  <li
                    key={`${item.puzzleId}-${item.createdAt}-${itemIndex}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <span className="min-w-0 truncate text-sage-200">{item.title}</span>
                    <span className={item.correct ? 'text-moss-400' : 'text-rust-400'}>
                      {item.correct ? 'Acertou' : 'Errou'}
                      {item.timeMs !== null ? ` · ${(item.timeMs / 1000).toFixed(0)} s` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === 'aberturas' && library && (
        <div className="space-y-5">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Modo de aberturas"
          >
            <FilterChip
              active={openingMode === 'estudar'}
              onClick={() => setOpeningMode('estudar')}
            >
              Estudar
            </FilterChip>
            <FilterChip
              active={openingMode === 'treinar'}
              onClick={() => setOpeningMode('treinar')}
            >
              Praticar repertório
            </FilterChip>
          </div>
          {openingMode === 'estudar' ? (
            <OpeningsTab openings={library.openings} />
          ) : (
            <OpeningTrainer openings={library.openings} />
          )}
        </div>
      )}
      {tab === 'fundamentos' && library && <LessonsTab lessons={library.lessons} />}
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  highlight = false,
}: {
  label: string;
  value: string;
  hint: string;
  highlight?: boolean;
}) {
  return (
    <div className={`card p-4 ${highlight ? 'border-amber-500/35' : ''}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">{label}</p>
      <p className="display mt-1 text-3xl text-sand-50">{value}</p>
      <p className="mt-1 text-[11px] text-sage-400">{hint}</p>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
        active
          ? 'border-amber-400/70 bg-amber-500/15 text-amber-300'
          : 'border-ink-600 bg-ink-900/50 text-sage-300 hover:border-sage-500 hover:text-sand-100'
      }`}
    >
      {children}
    </button>
  );
}
