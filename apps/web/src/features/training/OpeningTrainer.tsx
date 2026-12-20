import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  api,
  type OpeningColor,
  type OpeningQuizPrompt,
  type OpeningRepertoireItem,
  type OpeningRepertoireOverview,
  type OpeningStats,
  type TrainingOpening,
} from '../../lib/api';
import { Board } from '../play/Board';
import type { PromotionPiece } from '../play/PromotionDialog';
import { getTheme, loadThemeId } from '../play/themes';

interface Drill {
  openingId: string;
  name: string;
  color: OpeningColor;
}

interface Session {
  drills: Drill[];
  index: number;
  prompt: OpeningQuizPrompt | null;
  completed: boolean;
}

interface Feedback {
  kind: 'correct' | 'wrong';
  text: string;
}

const FAMILY_LABELS: Record<TrainingOpening['family'], string> = {
  aberta: 'Abertura aberta',
  semiaberta: 'Semiaberta',
  fechada: 'Fechada',
};

function sideLabel(color: OpeningColor): string {
  return color === 'w' ? 'brancas' : 'pretas';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function accuracyOf(correct: number, attempts: number): number | null {
  return attempts === 0 ? null : Math.round((correct / attempts) * 1000) / 10;
}

function percent(value: number | null): string {
  if (value === null) return '—';
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function withStats(
  overview: OpeningRepertoireOverview,
  openingId: string,
  color: OpeningColor,
  stats: OpeningStats,
): OpeningRepertoireOverview {
  const items = overview.items.map((item) =>
    item.openingId === openingId && item.color === color ? { ...item, ...stats } : item,
  );
  const attempts = items.reduce((sum, item) => sum + item.attempts, 0);
  const correct = items.reduce((sum, item) => sum + item.correct, 0);
  return {
    items,
    totals: {
      selected: overview.totals.selected,
      attempts,
      correct,
      accuracy: accuracyOf(correct, attempts),
    },
  };
}

function finalPosition(opening: TrainingOpening): { fen: string; lastMoveUci: string | null } {
  const chess = new Chess();
  for (const san of opening.moves) chess.move(san);
  const history = chess.history({ verbose: true });
  const last = history[history.length - 1];
  return {
    fen: chess.fen(),
    lastMoveUci: last ? `${last.from}${last.to}${last.promotion ?? ''}` : null,
  };
}

export function OpeningTrainer({ openings }: { openings: TrainingOpening[] }) {
  const [overview, setOverview] = useState<OpeningRepertoireOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [thinking, setThinking] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [boardKey, setBoardKey] = useState(0);
  const [sessionStats, setSessionStats] = useState({ attempts: 0, correct: 0 });
  const seqRef = useRef(0);
  const theme = useMemo(() => getTheme(loadThemeId()), []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setOverview(await api.openingRepertoire());
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    return () => {
      seqRef.current += 1;
    };
  }, [loadOverview]);

  const toggleRepertoire = async (item: OpeningRepertoireItem) => {
    if (savingKey) return;
    setSavingKey(`${item.openingId}:${item.color}`);
    setError(null);
    try {
      setOverview(await api.setOpeningRepertoire(item.openingId, item.color, !item.selected));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setSavingKey(null);
    }
  };

  const startDrill = async (drills: Drill[], index: number) => {
    const target = drills[index];
    if (!target) return;
    const seq = ++seqRef.current;
    setFeedback(null);
    setError(null);
    setThinking(true);
    setBoardKey((value) => value + 1);
    if (index === 0) setSessionStats({ attempts: 0, correct: 0 });
    setSession({ drills, index, prompt: null, completed: false });
    try {
      const prompt = await api.openingQuizStart(target.openingId, target.color);
      if (seq !== seqRef.current) return;
      setSession({ drills, index, prompt, completed: false });
    } catch (caught) {
      if (seq !== seqRef.current) return;
      setError(messageOf(caught));
      setSession(null);
    } finally {
      if (seq === seqRef.current) setThinking(false);
    }
  };

  const leaveSession = () => {
    seqRef.current += 1;
    setSession(null);
    setThinking(false);
    setFeedback(null);
    setError(null);
  };

  const handleMove = async (from: string, to: string, promotion?: PromotionPiece) => {
    const current = session?.prompt;
    if (!current || !session || session.completed || thinking) return;
    let san: string;
    try {
      const played = new Chess(current.fen).move({
        from,
        to,
        ...(promotion ? { promotion } : {}),
      });
      if (!played) return;
      san = played.san;
    } catch {
      return;
    }
    const seq = seqRef.current;
    setThinking(true);
    setError(null);
    try {
      const response = await api.openingQuizMove(
        current.openingId,
        current.color,
        current.ply,
        san,
      );
      if (seq !== seqRef.current) return;
      setSessionStats((previous) => ({
        attempts: previous.attempts + 1,
        correct: previous.correct + (response.correct ? 1 : 0),
      }));
      setOverview((previous) =>
        previous ? withStats(previous, current.openingId, current.color, response.stats) : previous,
      );
      setBoardKey((value) => value + 1);
      if (!response.correct) {
        setFeedback({
          kind: 'wrong',
          text: `Não é esse: ${response.played}. Na linha, o lance é ${response.expected}. Tente de novo.`,
        });
        return;
      }
      if (response.completed || !response.next) {
        const opening = openings.find((item) => item.id === current.openingId);
        const done = opening
          ? { ...current, fen: finalPosition(opening).fen, lastMoveUci: finalPosition(opening).lastMoveUci }
          : current;
        setSession((previous) =>
          previous ? { ...previous, prompt: done, completed: true } : previous,
        );
        setFeedback({ kind: 'correct', text: `Correto: ${response.played}. Linha concluída.` });
      } else {
        setSession((previous) =>
          previous ? { ...previous, prompt: response.next, completed: false } : previous,
        );
        setFeedback({
          kind: 'correct',
          text: `Correto: ${response.played}. A linha avançou para o próximo lance.`,
        });
      }
    } catch (caught) {
      if (seq !== seqRef.current) return;
      setError(messageOf(caught));
    } finally {
      if (seq === seqRef.current) setThinking(false);
    }
  };

  const selectedDrills: Drill[] =
    overview?.items
      .filter((item) => item.selected)
      .map((item) => ({ openingId: item.openingId, name: item.name, color: item.color })) ?? [];
  const activePrompt = session?.prompt ?? null;
  const drill = session ? session.drills[session.index] : null;
  const saving = savingKey !== null;
  const totals = overview?.totals;

  return (
    <div className="space-y-5 animate-rise">
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow">Aberturas</p>
            <h2 className="display mt-1 text-2xl text-sand-50">Qual é o próximo lance?</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-sage-300">
              Monte seu repertório e pratique a linha das brancas ou das pretas lance a lance. O
              adversário joga a resposta da linha e você tenta lembrar o próximo lance; cada
              tentativa fica salva apenas no banco local deste computador.
            </p>
          </div>
          {!session && (
            <button
              type="button"
              className="btn btn-primary shrink-0"
              disabled={!overview || selectedDrills.length === 0 || thinking}
              onClick={() => void startDrill(selectedDrills, 0)}
            >
              Praticar repertório ({selectedDrills.length})
            </button>
          )}
        </div>
        {totals && (
          <p className="mt-3 text-xs leading-relaxed text-sage-400">
            Repertório: {totals.selected}{' '}
            {totals.selected === 1 ? 'lado escolhido' : 'lados escolhidos'} entre {openings.length}{' '}
            aberturas · {totals.attempts}{' '}
            {totals.attempts === 1 ? 'tentativa registrada' : 'tentativas registradas'} ·{' '}
            {totals.attempts === 0
              ? 'sem acertos ainda'
              : `${totals.correct} ${totals.correct === 1 ? 'acerto' : 'acertos'} (${percent(totals.accuracy)})`}
            . Inclui apenas tentativas de memorização, não avaliação do Stockfish.
          </p>
        )}
      </section>

      {error && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3"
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
          <p className="text-sm text-sage-300">Carregando repertório…</p>
        </div>
      )}

      {!loading && !overview && (
        <div className="card p-4 text-center">
          <button type="button" className="btn btn-ghost" onClick={() => void loadOverview()}>
            Tentar carregar de novo
          </button>
        </div>
      )}

      {overview && !session && (
        <div className="grid gap-3 md:grid-cols-2">
          {openings.map((opening) => {
            const rows = overview.items.filter((item) => item.openingId === opening.id);
            return (
              <article key={opening.id} className="card p-4">
                <h3 className="display text-lg text-sand-50">{opening.name}</h3>
                <p className="text-[11px] uppercase tracking-wider text-sage-500">
                  {FAMILY_LABELS[opening.family]}
                </p>
                <div className="mt-3 space-y-2">
                  {rows.map((item) => {
                    const key = `${item.openingId}:${item.color}`;
                    return (
                      <div
                        key={key}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-700 bg-ink-900/50 p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-sand-100">
                            {item.color === 'w' ? 'Brancas' : 'Pretas'}
                          </p>
                          <p className="mt-0.5 text-xs text-sage-400">
                            {item.steps} {item.steps === 1 ? 'lance' : 'lances'} da linha ·{' '}
                            {item.attempts === 0
                              ? 'sem tentativas'
                              : `${item.correct}/${item.attempts} acertos (${percent(item.accuracy)})`}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            aria-pressed={item.selected}
                            aria-label={`${item.selected ? 'Remover' : 'Adicionar'} ${item.name} como ${sideLabel(item.color)}`}
                            disabled={saving}
                            onClick={() => void toggleRepertoire(item)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                              item.selected
                                ? 'border-amber-400/60 bg-amber-500/10 text-amber-300'
                                : 'border-ink-600 text-sage-300 hover:border-amber-500/40 hover:text-sand-100'
                            }`}
                          >
                            {savingKey === key
                              ? 'Salvando…'
                              : item.selected
                                ? 'No repertório'
                                : 'Adicionar'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Treinar ${item.name} como ${sideLabel(item.color)}`}
                            disabled={saving || thinking}
                            className="btn btn-ghost px-2.5 py-1.5 text-xs"
                            onClick={() =>
                              void startDrill(
                                [{ openingId: item.openingId, name: item.name, color: item.color }],
                                0,
                              )
                            }
                          >
                            Treinar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {session && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sage-400">
            <span>
              Abertura {session.index + 1} de {session.drills.length} do repertório
            </span>
            <span className="flex items-center gap-2">
              <span>
                Nesta sessão: {sessionStats.correct}/{sessionStats.attempts} acertos
              </span>
              <button type="button" className="btn btn-ghost px-2.5 py-1 text-xs" onClick={leaveSession}>
                Sair do treino
              </button>
            </span>
          </div>

          {!activePrompt && (
            <div className="card p-8 text-center">
              <p className="text-sm text-sage-300">Carregando posição…</p>
            </div>
          )}

          {activePrompt && drill && (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
              <div className="mx-auto w-full max-w-[min(100%,620px)]">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      {drill.name}
                    </span>
                    <span className="rounded-full border border-ink-600 bg-ink-900/60 px-2 py-0.5 text-[10px] font-semibold text-sage-300">
                      {drill.color === 'w' ? 'Brancas' : 'Pretas'}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-sage-500">
                    Lance {activePrompt.step} de {activePrompt.totalSteps}
                  </span>
                </div>

                <Board
                  key={`${activePrompt.openingId}:${activePrompt.color}:${activePrompt.ply}:${boardKey}`}
                  fen={activePrompt.fen}
                  orientation={activePrompt.color === 'w' ? 'white' : 'black'}
                  playerColor={activePrompt.color}
                  interactive={!thinking && !session.completed}
                  onMove={(from, to, promotion) => {
                    void handleMove(from, to, promotion);
                  }}
                  lastMoveUci={activePrompt.lastMoveUci}
                  theme={theme}
                  showCoordinates
                />

                <p className="mt-3 text-center text-xs text-sage-400">
                  {session.completed
                    ? 'Linha concluída.'
                    : thinking
                      ? 'Conferindo o lance…'
                      : `Seu lance, ${sideLabel(activePrompt.color)}.`}
                </p>
              </div>

              <aside className="space-y-4">
                <div className="card p-4">
                  <p className="eyebrow">Qual é o próximo lance?</p>
                  <h2 className="display mt-1 text-xl text-sand-50">{drill.name}</h2>
                  {!session.completed && (
                    <p className="mt-2 text-sm leading-relaxed text-sage-200">{activePrompt.prompt}</p>
                  )}

                  {feedback && (
                    <div
                      role={feedback.kind === 'wrong' ? 'alert' : 'status'}
                      className={`mt-3 rounded-xl border p-3 text-sm leading-relaxed ${
                        feedback.kind === 'correct'
                          ? 'border-moss-500/50 bg-moss-500/10 text-moss-300'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                      }`}
                    >
                      {feedback.text}
                    </div>
                  )}

                  {!session.completed && (
                    <p className="mt-3 text-xs leading-relaxed text-sage-400">
                      As respostas do adversário são aplicadas automaticamente. Um erro não encerra
                      o exercício: a tentativa fica registrada e você tenta o mesmo lance de novo.
                    </p>
                  )}

                  {session.completed && (
                    <div className="mt-4 rounded-xl border border-moss-500/40 bg-moss-500/10 p-3">
                      <p className="eyebrow text-moss-300">Linha concluída</p>
                      <p className="mt-1 text-sm leading-relaxed text-sage-200">
                        Você percorreu os {activePrompt.totalSteps}{' '}
                        {activePrompt.totalSteps === 1 ? 'lance' : 'lances'} das{' '}
                        {sideLabel(activePrompt.color)} em {drill.name}.
                      </p>
                      <p className="mt-1 text-xs text-sage-400">
                        Nesta sessão de treino: {sessionStats.correct} de {sessionStats.attempts}{' '}
                        tentativas corretas ({percent(accuracyOf(sessionStats.correct, sessionStats.attempts))}).
                      </p>
                      <div className="mt-3 flex flex-col gap-2">
                        {session.index + 1 < session.drills.length ? (
                          <button
                            type="button"
                            className="btn btn-primary w-full"
                            onClick={() => void startDrill(session.drills, session.index + 1)}
                          >
                            Próxima abertura
                          </button>
                        ) : (
                          <button type="button" className="btn btn-primary w-full" onClick={leaveSession}>
                            Voltar ao repertório
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost w-full"
                          onClick={() => void startDrill(session.drills, session.index)}
                        >
                          Repetir esta abertura
                        </button>
                        {session.index + 1 < session.drills.length && (
                          <button type="button" className="btn btn-ghost w-full" onClick={leaveSession}>
                            Voltar ao repertório
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <p className="mt-3 text-[11px] leading-relaxed text-sage-500">
                    Treino de memorização com lances validados por chess.js; o repertório não é
                    avaliado pelo Stockfish.
                  </p>
                </div>
              </aside>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
