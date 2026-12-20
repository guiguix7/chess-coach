import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type BatchExplanationJob } from '../../lib/api';
import { CLASS_BADGE, MOVE_CLASS_LABELS } from './labels';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function itemLabel(ply: number, san: string): string {
  const moveNumber = Math.ceil(ply / 2);
  return `${moveNumber}${ply % 2 === 1 ? '.' : '…'} ${san}`;
}

export function BatchExplanationsPanel({ analysisId }: { analysisId: string }) {
  const [job, setJob] = useState<BatchExplanationJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;
    setJob(null);
    setError(null);
    setLoading(true);
    setStarting(false);
    setCancelling(false);
    api
      .getLatestExplanationsBatch(analysisId)
      .then((latest) => {
        if (seqRef.current === seq) setJob(latest);
      })
      .catch((caught) => {
        if (seqRef.current !== seq) return;
        setError(messageOf(caught));
      })
      .finally(() => {
        if (seqRef.current === seq) setLoading(false);
      });
    return () => {
      seqRef.current += 1;
    };
  }, [analysisId]);

  const refreshLatest = useCallback(async () => {
    const seq = seqRef.current;
    try {
      const latest = await api.getLatestExplanationsBatch(analysisId);
      if (seqRef.current !== seq) return;
      setJob(latest);
      setError(null);
    } catch (caught) {
      if (seqRef.current !== seq) return;
      setError(messageOf(caught));
    }
  }, [analysisId]);

  useEffect(() => {
    if (job?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void refreshLatest();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [job?.status, refreshLatest]);

  const start = async (force: boolean) => {
    if (starting || job?.status === 'running') return;
    const seq = seqRef.current;
    setStarting(true);
    setError(null);
    try {
      const created = await api.startExplanationsBatch(
        analysisId,
        force ? { force: true } : {},
      );
      if (seqRef.current === seq) setJob(created);
    } catch (caught) {
      if (seqRef.current !== seq) return;
      setError(messageOf(caught));
      void refreshLatest();
    } finally {
      if (seqRef.current === seq) setStarting(false);
    }
  };

  const cancel = async () => {
    if (!job || cancelling || job.status !== 'running') return;
    const seq = seqRef.current;
    setCancelling(true);
    setError(null);
    try {
      const updated = await api.cancelExplanationsBatch(job.id);
      if (seqRef.current === seq) setJob(updated);
    } catch (caught) {
      if (seqRef.current !== seq) return;
      setError(messageOf(caught));
      void refreshLatest();
    } finally {
      if (seqRef.current === seq) setCancelling(false);
    }
  };

  const running = job?.status === 'running';
  const total = job?.total ?? 0;
  const processed = job?.processed ?? 0;
  const progress = total > 0 ? Math.round((processed / total) * 100) : 0;
  const current =
    job && job.currentPly !== null
      ? job.items.find((item) => item.ply === job.currentPly) ?? null
      : null;
  const failedItem = job?.items.find((item) => item.status === 'failed') ?? null;
  const startLabel =
    job?.status === 'done'
      ? 'Gerar de novo (refazer)'
      : job?.status === 'failed' || job?.status === 'cancelled'
        ? 'Continuar de onde parou'
        : 'Gerar explicações em lote';

  return (
    <div className="card p-4">
      <p className="eyebrow">Explicações em lote</p>
      <h2 className="display mt-1 text-lg text-sand-50">Todos os lances de uma vez</h2>
      <p className="mt-2 text-xs leading-relaxed text-sage-400">
        Gera as explicações do treinador para todos os lances da análise, priorizando erros e
        imprecisões. Usa o Ollama local e pode levar minutos por lance; os lances já explicados
        ficam salvos no cache local e são reaproveitados.
      </p>

      {loading && (
        <p className="mt-3 text-xs text-sage-400" role="status">
          Carregando geração em lote…
        </p>
      )}

      {!loading && (
        <div className="mt-3 space-y-3">
          {job && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-sage-400">
                <span>
                  {processed} de {total} lances
                </span>
                <span>
                  Geradas: {job.generated} · Em cache: {job.cached} · Falhas: {job.failed}
                </span>
              </div>
              <div
                className="h-2.5 overflow-hidden rounded-full border border-ink-700 bg-ink-900"
                role="progressbar"
                aria-label="Progresso da geração em lote"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={processed}
              >
                <div
                  className={`h-full rounded-full transition-all ${
                    job.status === 'failed'
                      ? 'bg-rust-500'
                      : job.status === 'cancelled'
                        ? 'bg-amber-500'
                        : 'bg-amber-400'
                  }`}
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-[11px] text-sage-400">{progress}% concluído</p>

              {running && (
                <div className="rounded-lg border border-ink-700 bg-ink-900/60 p-2.5 text-xs text-sage-200" role="status">
                  {current ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span>
                        Gerando {itemLabel(current.ply, current.san)}…
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CLASS_BADGE[current.classification]}`}
                      >
                        {MOVE_CLASS_LABELS[current.classification]}
                      </span>
                    </span>
                  ) : (
                    'Preparando a geração…'
                  )}
                  <span className="mt-1 block text-[11px] text-sage-400">
                    A geração continua no servidor se você navegar pelo tabuleiro.
                  </span>
                </div>
              )}

              {job.status === 'done' && (
                <p
                  className="rounded-lg border border-moss-500/40 bg-moss-500/10 p-2.5 text-xs leading-relaxed text-moss-300"
                  role="status"
                >
                  Explicações prontas: {job.generated}{' '}
                  {job.generated === 1 ? 'nova' : 'novas'} e {job.cached} já{' '}
                  {job.cached === 1 ? 'estava' : 'estavam'} em cache.
                </p>
              )}

              {job.status === 'cancelled' && (
                <p
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs leading-relaxed text-amber-200"
                  role="status"
                >
                  Geração em lote cancelada. As explicações já geradas ficaram salvas; use
                  “Continuar de onde parou” para retomar.
                </p>
              )}

              {job.status === 'failed' && (
                <p
                  className="rounded-lg border border-rust-500/40 bg-rust-500/10 p-2.5 text-xs leading-relaxed text-rust-400"
                  role="alert"
                >
                  A geração em lote parou
                  {failedItem
                    ? ` no lance ${itemLabel(failedItem.ply, failedItem.san)}`
                    : ''}
                  : {job.error ?? 'erro inesperado.'} As explicações já prontas continuam salvas
                  no cache.
                </p>
              )}
            </div>
          )}

          {!job && (
            <p className="text-xs leading-relaxed text-sage-400">
              Nenhuma geração em lote foi iniciada nesta análise ainda.
            </p>
          )}

          {error && (
            <p
              className="rounded-lg border border-rust-500/40 bg-rust-500/10 p-2.5 text-xs leading-relaxed text-rust-400"
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className="btn btn-primary w-full disabled:opacity-50"
              disabled={starting || running}
              onClick={() => void start(job?.status === 'done')}
            >
              {starting ? 'Iniciando…' : startLabel}
            </button>
            {running && (
              <button
                type="button"
                className="btn btn-ghost w-full disabled:opacity-50"
                disabled={cancelling}
                onClick={() => void cancel()}
              >
                {cancelling ? 'Cancelando…' : 'Cancelar geração em lote'}
              </button>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-sage-500">
            O progresso do lote fica na memória do servidor local: se ele for reiniciado, retome
            pelo botão e o cache evita refazer o que já terminou.
          </p>
        </div>
      )}
    </div>
  );
}
