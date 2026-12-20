import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, type GameReport } from '../../lib/api';
import { formatDateTime, MOVE_CLASS_LABELS } from './labels';

interface ReportPanelProps {
  analysisId: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function resultText(report: GameReport): string {
  if (report.facts.resultForPlayer === 'win') return 'Vitória';
  if (report.facts.resultForPlayer === 'loss') return 'Derrota';
  if (report.facts.resultForPlayer === 'draw') return 'Empate';
  return report.facts.result ?? 'Sem resultado';
}

export function ReportPanel({ analysisId }: ReportPanelProps) {
  const [report, setReport] = useState<GameReport | null>(null);
  const [loadingStored, setLoadingStored] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    requestRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setError(null);
    setReport(null);
    setElapsed(0);
    let alive = true;
    setLoadingStored(true);
    api
      .getReport(analysisId)
      .then((response) => {
        if (alive) setReport(response);
      })
      .catch((caught: unknown) => {
        if (alive && !(caught instanceof ApiError && caught.status === 404)) {
          setError(messageOf(caught));
        }
      })
      .finally(() => {
        if (alive) setLoadingStored(false);
      });
    return () => {
      alive = false;
      requestRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [analysisId]);

  useEffect(() => {
    if (!generating) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  const generate = async (force: boolean) => {
    if (generating) return;
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setError(null);
    setElapsed(0);
    try {
      const response = await api.generateReport(analysisId, force, controller.signal);
      if (requestId !== requestRef.current) return;
      setReport(response);
      setGenerating(false);
    } catch (caught) {
      if (requestId !== requestRef.current) return;
      setGenerating(false);
      setError(controller.signal.aborted ? 'Geração cancelada. Você pode tentar novamente.' : messageOf(caught));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancel = () => {
    requestRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setError('Geração cancelada. Você pode tentar novamente.');
  };

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="eyebrow">Relatório pós-partida</p>
          <h2 className="display mt-1 text-lg text-sand-50">O que esta partida ensina</h2>
        </div>
        {report && (
          <span
            className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${
              report.aiStatus === 'generated'
                ? 'border-moss-500/40 bg-moss-500/10 text-moss-400'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            {report.aiStatus === 'generated' ? 'Ollama local' : 'Determinístico (sem IA)'}
          </span>
        )}
      </div>

      {loadingStored && !report && (
        <p className="mt-3 text-xs text-sage-400" role="status">Buscando relatório salvo…</p>
      )}

      {generating && (
        <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3" role="status">
          <p className="flex items-center gap-2 text-sm text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse-soft" aria-hidden="true" />
            Gerando relatório com fatos do Stockfish{elapsed >= 1 ? ` · ${elapsed} s` : ''}…
          </p>
          <p className="mt-1 text-xs leading-relaxed text-sage-400">
            Se o Ollama local não responder, o relatório determinístico é salvo automaticamente.
          </p>
          <button type="button" className="btn btn-ghost mt-2 w-full" onClick={cancel}>Cancelar</button>
        </div>
      )}

      {error && !generating && (
        <div className="mt-3 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3" role="alert">
          <p className="text-xs leading-relaxed text-rust-400">{error}</p>
        </div>
      )}

      {!report && !loadingStored && !generating && (
        <>
          <p className="mt-2 text-xs leading-relaxed text-sage-400">
            Gera um diagnóstico didático com números e lances conferidos pelo Stockfish. O Ollama local
            escreve a interpretação quando disponível; nenhum dado numérico é inventado pelo modelo.
          </p>
          <button type="button" className="btn btn-primary mt-3 w-full" onClick={() => void generate(false)}>
            {error ? 'Tentar gerar relatório' : 'Gerar relatório pós-partida'}
          </button>
        </>
      )}

      {report && !generating && (
        <div className="mt-3 space-y-3">
          {report.aiStatus === 'unavailable' && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3">
              <p className="text-[11px] leading-relaxed text-amber-200">
                Coach indisponível para narrativa, tentando de novo quando você quiser. O relatório abaixo é
                determinístico e usa somente fatos do Stockfish.
                {report.aiError ? ` Motivo: ${report.aiError}` : ''}
              </p>
              <button type="button" className="btn btn-ghost mt-2 w-full" onClick={() => void generate(false)}>
                Tentar narrativa com o Ollama local
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <Fact label="Resultado" value={resultText(report)} />
            <Fact label="Precisão" value={`${report.facts.accuracy.toFixed(1).replace('.', ',')}%`} />
            <Fact label="Lances seus" value={String(report.facts.playerMoves)} />
            <Fact label="Perda média" value={`${report.facts.averageCpLoss.toFixed(1).replace('.', ',')} cp`} />
          </div>

          <ReportBlock title="Resumo geral">{report.narrative.summary}</ReportBlock>

          {report.facts.mainError && (
            <div className="rounded-xl border border-rust-500/30 bg-rust-500/[0.06] p-3 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rust-400">Principal erro</p>
              <p className="mt-1 leading-relaxed text-sand-100">
                {report.facts.mainError.moveNumber}
                {report.facts.playerColor === 'w' ? '.' : '…'} {report.facts.mainError.san} ·{' '}
                {MOVE_CLASS_LABELS[report.facts.mainError.classification]} · perda de {report.facts.mainError.centipawnLoss} cp.
                Melhor lance do Stockfish: <span className="font-mono text-amber-300">{report.facts.mainError.bestSan}</span>.
              </p>
            </div>
          )}

          {report.facts.missedOpportunity && (
            <p className="text-[11px] leading-relaxed text-sage-400">
              Oportunidade desperdiçada: {report.facts.missedOpportunity.moveNumber}.
              {report.facts.missedOpportunity.san} (Stockfish indicava {report.facts.missedOpportunity.bestSan}).
            </p>
          )}

          <ReportBlock title="Diagnóstico">{report.narrative.diagnosis}</ReportBlock>
          <ReportBlock title="O que deveria ter pensado">{report.pedagogy.shouldHaveThought}</ReportBlock>
          <ReportBlock title="Conceito a aplicar">{report.pedagogy.concept}</ReportBlock>
          <ReportBlock title="Como reconhecer situações parecidas">{report.pedagogy.patternRecognition}</ReportBlock>
          <ReportBlock title="Habilidade a desenvolver">{report.pedagogy.skillToDevelop}</ReportBlock>
          <ReportBlock title="Análise pedagógica">{report.narrative.pedagogy}</ReportBlock>
          <ReportBlock title="Plano de ação">{report.narrative.actionPlan}</ReportBlock>
          <ReportBlock title="Conteúdo recomendado">{report.actionPlan.recommendedContent}</ReportBlock>
          <ReportBlock title="Exercícios sugeridos">{report.actionPlan.suggestedExercises}</ReportBlock>
          <ReportBlock title="Meta para as próximas partidas">{report.actionPlan.nextGamesGoal}</ReportBlock>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-700 pt-3">
            <p className="text-[10px] leading-relaxed text-sage-500">
              {report.source === 'stockfish+ollama' ? `Narrativa: ${report.model ?? 'Ollama local'} · ` : ''}
              {formatDateTime(report.generatedAt)} · números e lances do Stockfish/servidor
            </p>
            <button
              type="button"
              className="btn btn-ghost text-[11px]"
              onClick={() => void generate(true)}
            >
              Regerar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-900/60 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wider text-sage-500">{label}</p>
      <p className="mt-0.5 font-mono text-sand-100">{value}</p>
    </div>
  );
}

function ReportBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">{title}</p>
      <p className="mt-0.5 text-xs leading-relaxed text-sand-100">{children}</p>
    </div>
  );
}
