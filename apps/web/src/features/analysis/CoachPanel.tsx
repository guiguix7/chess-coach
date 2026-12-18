import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ApiError,
  api,
  type ExplainResult,
  type MoveAnalysis,
  type OllamaStatus,
} from '../../lib/api';
import {
  CLASS_BADGE,
  CONFIDENCE_LABELS,
  MOVE_CLASS_LABELS,
  PHASE_LABELS,
  evalLabel,
  formatDateTime,
} from './labels';

interface CoachPanelProps {
  analysisId: string | null;
  move: MoveAnalysis | null;
  coachStatus: OllamaStatus | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

export function CoachPanel({ analysisId, move, coachStatus }: CoachPanelProps) {
  const [result, setResult] = useState<ExplainResult | null>(null);
  const [loadingStored, setLoadingStored] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);

  const ply = move?.ply ?? null;
  const plyKey = ply === null ? 'none' : String(ply);
  const analysisKey = analysisId ?? 'none';

  useEffect(() => {
    requestRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setError(null);
    setResult(null);
    setElapsed(0);
    if (!analysisId || ply === null) {
      setLoadingStored(false);
      return;
    }

    let alive = true;
    setLoadingStored(true);
    api
      .getExplanation(analysisId, ply)
      .then((response) => {
        if (alive) setResult(response);
      })
      .catch((caught: unknown) => {
        if (alive && !(caught instanceof ApiError && caught.status === 404)) {
          // Sem explicação salva ou falha pontual: o botão de geração continua disponível.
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
  }, [analysisId, ply, analysisKey, plyKey]);

  useEffect(() => {
    if (!generating) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  if (!move || !analysisId) {
    return (
      <div className="card p-4">
        <p className="eyebrow">Treinador</p>
        <p className="mt-2 text-sm leading-relaxed text-sage-400">
          {analysisId
            ? 'Selecione um lance na lista para ver os fatos do Stockfish e pedir a explicação do treinador local.'
            : 'Conclua uma análise para ver os fatos do Stockfish e a explicação do treinador local de cada lance.'}
        </p>
      </div>
    );
  }

  const generate = async () => {
    if (generating || ply === null || !analysisId) return;
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setError(null);
    setResult(null);
    try {
      const response = await api.explainMove(analysisId, ply, { signal: controller.signal });
      if (requestId !== requestRef.current) return;
      setResult(response);
      setGenerating(false);
    } catch (caught) {
      if (requestId !== requestRef.current) return;
      setGenerating(false);
      if (controller.signal.aborted) {
        setError('Geração cancelada. Você pode tentar novamente quando quiser.');
      } else {
        setError(messageOf(caught));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancel = () => {
    requestRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setResult(null);
    setError('Geração cancelada. Você pode tentar novamente quando quiser.');
  };

  const tags = [
    move.tags.capture ? 'captura' : null,
    move.tags.check ? 'xeque' : null,
    move.tags.castling ? 'roque' : null,
    move.tags.promotion ? 'promoção' : null,
    move.tags.checkmate ? 'xeque-mate' : null,
  ].filter((tag): tag is string => tag !== null);

  const coachLine = !coachStatus
    ? 'Consultando o Ollama local…'
    : coachStatus.available && coachStatus.selectedModel
      ? `Modelo local: ${coachStatus.selectedModel}`
      : coachStatus.error ?? 'Ollama indisponível.';

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="eyebrow">Treinador</p>
          <h2 className="display mt-1 text-lg text-sand-50">
            {move.moveNumber}
            {move.side === 'w' ? '.' : '…'} {move.san}
          </h2>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-semibold leading-tight ${CLASS_BADGE[move.classification]}`}
        >
          {MOVE_CLASS_LABELS[move.classification]}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg border border-ink-700 bg-ink-900/60 px-2.5 py-2">
          <dt className="text-[10px] uppercase tracking-wider text-sage-500">Antes → depois</dt>
          <dd className="mt-0.5 font-mono text-sand-100">
            {evalLabel(move.evalBefore)} → {evalLabel(move.evalAfter)}
          </dd>
        </div>
        <div className="rounded-lg border border-ink-700 bg-ink-900/60 px-2.5 py-2">
          <dt className="text-[10px] uppercase tracking-wider text-sage-500">Perda · precisão</dt>
          <dd className="mt-0.5 font-mono text-sand-100">
            {move.centipawnLoss.toLocaleString('pt-BR')} cp · {move.accuracy.toFixed(1)}
          </dd>
        </div>
        <div className="col-span-2 rounded-lg border border-ink-700 bg-ink-900/60 px-2.5 py-2">
          <dt className="text-[10px] uppercase tracking-wider text-sage-500">
            Melhor lance do Stockfish · {PHASE_LABELS[move.phase]}
          </dt>
          <dd className="mt-0.5 font-mono text-sand-100">
            <span className="font-semibold text-amber-300">{move.bestMove.san}</span>
            {move.bestMove.pvSan.length > 1 ? ` · ${move.bestMove.pvSan.join(' ')}` : ''}
          </dd>
        </div>
      </dl>

      {tags.length > 0 && (
        <p className="mt-2 text-[11px] text-sage-500">Marcadores do lance: {tags.join(', ')}.</p>
      )}

      <p className="mt-2 text-[11px] text-sage-500">
        {coachStatus?.available && coachStatus.selectedModel ? '● ' : '○ '}
        {coachLine}
      </p>

      {loadingStored && !result && (
        <p className="mt-3 text-xs text-sage-400" role="status">
          Buscando explicação salva…
        </p>
      )}

      {result && (
        <div className="mt-4 space-y-3 border-t border-ink-700 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-sage-300">Explicação do treinador</p>
            <span className="rounded-full border border-ink-600 px-2 py-0.5 text-[10px] text-sage-400">
              {CONFIDENCE_LABELS[result.explanation.confianca]}
            </span>
          </div>
          <TextBlock title="Resumo da posição">{result.explanation.resumoPosicao}</TextBlock>
          <TextBlock title="O que aconteceu">{result.explanation.explicacaoLance}</TextBlock>
          <TextBlock title="Melhor alternativa">
            <span className="font-mono font-semibold text-amber-300">
              {result.explanation.melhorAlternativa.lance}
            </span>
            {' — '}
            {result.explanation.melhorAlternativa.justificativa}
          </TextBlock>
          <TextBlock title="Consequências">{result.explanation.consequencias}</TextBlock>
          <TextBlock title="Conceito">{result.explanation.conceito}</TextBlock>
          <TextBlock title="Erro de raciocínio">{result.explanation.erroRaciocinio}</TextBlock>
          <TextBlock title="Pergunta para pensar">{result.explanation.perguntaPedagogica}</TextBlock>
          <TextBlock title="Exercício sugerido">{result.explanation.sugestaoExercicio}</TextBlock>
          <p className="text-[10px] text-sage-500">
            {result.model} · {formatDateTime(result.generatedAt)} · stockfish como autoridade factual
          </p>
        </div>
      )}

      {generating && (
        <div
          className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3"
          role="status"
        >
          <p className="flex items-center gap-2 text-sm text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse-soft" aria-hidden="true" />
            Gerando explicação com o Ollama local…
          </p>
          <p className="mt-1 text-xs leading-relaxed text-sage-400">
            {elapsed} s decorridos. Nesta máquina pode levar até 2 minutos; o Stockfish já está pronto.
          </p>
          <button type="button" className="btn btn-ghost mt-2 w-full" onClick={cancel}>
            Cancelar geração
          </button>
        </div>
      )}

      {error && !generating && (
        <div className="mt-4 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3" role="alert">
          <p className="text-xs leading-relaxed text-rust-400">{error}</p>
        </div>
      )}

      {!result && !generating && (
        <button
          type="button"
          className="btn btn-primary mt-4 w-full"
          disabled={loadingStored}
          onClick={() => void generate()}
        >
          {error ? 'Tentar novamente com o treinador' : 'Explicar com o treinador'}
        </button>
      )}
      {!result && !generating && (
        <p className="mt-2 text-[11px] leading-relaxed text-sage-500">
          Gera uma explicação pedagógica local (Ollama); a avaliação e o melhor lance acima são do
          Stockfish.
        </p>
      )}
    </div>
  );
}

function TextBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">{title}</p>
      <p className="mt-0.5 text-sm leading-relaxed text-sand-100">{children}</p>
    </div>
  );
}
