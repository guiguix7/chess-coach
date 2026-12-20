import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api,
  type AnalysisDetail,
  type AnalysisMeta,
  type GameDetail,
  type OllamaStatus,
} from '../../lib/api';
import { START_FEN } from '../../lib/chess';
import { usePlyKeys } from '../../lib/usePlyKeys';
import { Board } from '../play/Board';
import { colorLabel, RESULT_REASON_LABEL } from '../play/labels';
import { getTheme, loadThemeId } from '../play/themes';
import { AnalysisMoveList } from './AnalysisMoveList';
import { BatchExplanationsPanel } from './BatchExplanationsPanel';
import { CoachPanel } from './CoachPanel';
import { ReportPanel } from './ReportPanel';
import { EvalGraph } from './EvalGraph';
import {
  CLASS_BADGE,
  MOVE_CLASS_LABELS,
  evalLabel,
  formatDateTime,
} from './labels';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function formatDecimal(value: number, digits = 1): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function resultLabel(detail: GameDetail): string {
  const result = detail.game.result ?? detail.status.result;
  if (!result || result === '*') return 'Partida sem resultado';
  const reason = detail.game.result_reason ?? detail.status.reason;
  return reason ? `${result} · ${RESULT_REASON_LABEL[reason] ?? reason}` : result;
}

export function AnalysisPage() {
  const { gameId = '' } = useParams<{ gameId: string }>();
  const [detail, setDetail] = useState<GameDetail | null>(null);
  const [analyses, setAnalyses] = useState<AnalysisMeta[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisDetail | null>(null);
  const [coachStatus, setCoachStatus] = useState<OllamaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [selectedPly, setSelectedPly] = useState(0);
  const theme = useMemo(() => getTheme(loadThemeId()), []);
  const navRef = useRef<{ prev: () => void; next: () => void }>({
    prev: () => undefined,
    next: () => undefined,
  });

  usePlyKeys(
    () => navRef.current.prev(),
    () => navRef.current.next(),
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    try {
      const [gameData, list] = await Promise.all([
        api.getGame(gameId),
        api.listGameAnalyses(gameId),
      ]);
      setDetail(gameData);
      setAnalyses(list);
      if (list[0]) {
        setAnalysis(await api.getAnalysis(list[0].id));
      } else {
        setAnalysis(null);
      }
      setSelectedPly(0);
    } catch (error) {
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    api
      .coachStatus()
      .then((status) => {
        if (alive) setCoachStatus(status);
      })
      .catch(() => {
        if (alive) setCoachStatus(null);
      });
    return () => {
      alive = false;
    };
  }, [gameId]);

  const analysisId = analysis?.id ?? null;
  const analysisStatus = analysis?.status ?? null;

  useEffect(() => {
    if (!analysisId || (analysisStatus !== 'queued' && analysisStatus !== 'running')) return;
    let cancelled = false;
    let timer: number | undefined;

    const tick = async () => {
      try {
        const data = await api.getAnalysis(analysisId);
        if (cancelled) return;
        setAnalysis(data);
        if (data.status === 'queued' || data.status === 'running') {
          timer = window.setTimeout(() => void tick(), 600);
        }
      } catch (error) {
        if (cancelled) return;
        setActionError(messageOf(error));
        timer = window.setTimeout(() => void tick(), 1500);
      }
    };

    timer = window.setTimeout(() => void tick(), 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [analysisId, analysisStatus]);

  const startAnalysis = async (force: boolean) => {
    if (starting) return;
    setStarting(true);
    setActionError(null);
    try {
      const meta = await api.analyzeGame(gameId, force ? { force: true } : {});
      const full = await api.getAnalysis(meta.id);
      setAnalysis(full);
      setAnalyses((previous) => [meta, ...previous.filter((item) => item.id !== meta.id)]);
      setSelectedPly(0);
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setStarting(false);
    }
  };

  const cancelAnalysis = async () => {
    if (!analysis || cancelling) return;
    setCancelling(true);
    setActionError(null);
    try {
      await api.cancelAnalysis(analysis.id);
      setAnalysis(await api.getAnalysis(analysis.id));
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setCancelling(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center animate-rise">
        <p className="eyebrow">Análise</p>
        <p className="mt-2 text-sm text-sage-300">Carregando partida…</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center animate-rise">
        <p className="eyebrow">Ops</p>
        <h1 className="display mt-2 text-2xl text-sand-50">Não foi possível abrir a análise.</h1>
        <p className="mt-2 text-sm text-sage-300">{loadError ?? 'Partida não encontrada.'}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            Tentar novamente
          </button>
          <Link to="/analysis" className="btn btn-primary">
            Histórico
          </Link>
        </div>
      </div>
    );
  }

  const report = analysis?.status === 'done' ? analysis.result ?? null : null;
  const totalPlies = report ? report.moves.length : detail.moves.length;
  const currentMove = report
    ? selectedPly > 0
      ? report.moves.find((move) => move.ply === selectedPly) ?? null
      : null
    : null;
  const currentGameMove =
    !report && selectedPly > 0
      ? detail.moves.find((move) => move.ply === selectedPly) ?? null
      : null;
  const evalEntry = report?.evaluations.find((entry) => entry.ply === selectedPly) ?? null;
  const fen = report
    ? evalEntry?.fen ?? currentMove?.fenAfter ?? START_FEN
    : currentGameMove?.fen_after ?? START_FEN;
  const lastMoveUci = report ? currentMove?.uci ?? null : currentGameMove?.uci ?? null;
  const selectedEval = evalEntry?.evalWhite ?? null;
  const pending = analysis?.status === 'queued' || analysis?.status === 'running';
  const game = detail.game;
  const orientation = game.player_color === 'w' ? 'white' : 'black';
  const criticalPlies = report?.summary.criticalMoments.map((moment) => moment.ply) ?? [];

  const goTo = (ply: number) => {
    setSelectedPly(Math.max(0, Math.min(totalPlies, ply)));
  };

  navRef.current = {
    prev: () => {
      if (selectedPly > 0) goTo(selectedPly - 1);
    },
    next: () => {
      if (selectedPly < totalPlies) goTo(selectedPly + 1);
    },
  };

  return (
    <div className="animate-rise">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            to="/analysis"
            className="text-xs font-semibold text-sage-400 transition hover:text-sand-100"
          >
            ← Histórico
          </Link>
          <p className="eyebrow mt-2">Análise de partida</p>
          <h1 className="display mt-1 text-2xl text-sand-50 sm:text-3xl">
            {game.white_name} <span className="text-sage-500">vs.</span> {game.black_name}
          </h1>
          <p className="mt-1 text-xs text-sage-400">
            Você joga de {colorLabel(game.player_color)} · {game.move_count}{' '}
            {game.move_count === 1 ? 'lance' : 'lances'} · {resultLabel(detail)}
          </p>
        </div>
        <Link to={`/play/${game.id}`} className="btn btn-ghost">
          {game.mode === 'vs-engine' && !game.result && !detail.status.over
            ? 'Continuar partida'
            : 'Ver partida'}
        </Link>
      </div>

      {actionError && (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3"
          role="alert"
        >
          <p className="text-sm text-rust-400">{actionError}</p>
          <button type="button" className="btn btn-ghost" onClick={() => setActionError(null)}>
            Fechar
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="space-y-4">
          <div className="mx-auto w-full max-w-[min(100%,620px)]">
            <Board
              fen={fen}
              orientation={orientation}
              playerColor={game.player_color}
              interactive={false}
              onMove={() => undefined}
              lastMoveUci={lastMoveUci}
              theme={theme}
              showCoordinates
            />
          </div>

          <div className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">Avaliação</p>
                <p className="mt-1 font-mono text-lg text-sand-50">
                  {selectedEval ? evalLabel(selectedEval) : '—'}
                  <span className="ml-2 text-xs font-sans text-sage-500">pelas brancas</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <NavButton label="Início" disabled={totalPlies === 0 || selectedPly === 0} onClick={() => goTo(0)}>
                  «
                </NavButton>
                <NavButton
                  label="Lance anterior"
                  disabled={totalPlies === 0 || selectedPly === 0}
                  onClick={() => goTo(selectedPly - 1)}
                >
                  ‹
                </NavButton>
                <span className="min-w-[4.5rem] text-center font-mono text-xs text-sage-300">
                  {selectedPly} / {totalPlies}
                </span>
                <NavButton
                  label="Próximo lance"
                  disabled={selectedPly >= totalPlies}
                  onClick={() => goTo(selectedPly + 1)}
                >
                  ›
                </NavButton>
                <NavButton
                  label="Fim"
                  disabled={selectedPly >= totalPlies}
                  onClick={() => goTo(totalPlies)}
                >
                  »
                </NavButton>
              </div>
            </div>
            {report ? (
              <div className="mt-3">
                <EvalGraph
                  evaluations={report.evaluations}
                  selectedPly={selectedPly}
                  criticalPlies={criticalPlies}
                  onSelect={goTo}
                />
                <p className="mt-1 text-[11px] text-sage-500">
                  Altura = expectativa de vitória das brancas. Pontos vermelhos = momentos críticos.
                  Clique no gráfico para navegar. Setas ← → do teclado também funcionam.
                </p>
              </div>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-sage-400">
                O gráfico aparece depois que o Stockfish analisar a partida.
              </p>
            )}
            <p className="mt-2 text-[11px] text-sage-500">
              Botão direito do mouse no tabuleiro: segure e arraste entre duas casas para desenhar
              uma seta. Arraste de novo para apagar.
            </p>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Stockfish local</p>
                <h2 className="display mt-1 text-lg text-sand-50">
                  {pending
                    ? 'Analisando…'
                    : analysis?.status === 'done'
                      ? 'Análise concluída'
                      : analysis?.status === 'error'
                        ? 'A análise falhou'
                        : analysis?.status === 'cancelled'
                          ? 'Análise cancelada'
                          : 'Pronto para analisar'}
                </h2>
              </div>
              {analysis?.status === 'done' && (
                <span className="rounded-full border border-moss-500/40 bg-moss-500/10 px-2 py-0.5 text-[10px] font-semibold text-moss-400">
                  v{report?.version ?? 1}
                </span>
              )}
            </div>

            {pending && analysis && (
              <div className="mt-3" role="status">
                <div className="flex justify-between text-xs text-sage-400">
                  <span>Progresso</span>
                  <span className="font-mono">
                    {analysis.progress} / {Math.max(analysis.total, analysis.progress)} lances
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-700">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{
                      width: `${analysis.total > 0 ? Math.min(100, Math.round((analysis.progress / analysis.total) * 100)) : 5}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-sage-500">
                  Profundidade {analysis.params.depth} · {analysis.params.movetimeMs} ms por lance ·{' '}
                  {analysis.params.multipv} variantes
                </p>
              </div>
            )}

            {analysis?.status === 'error' && (
              <p className="mt-2 text-sm leading-relaxed text-rust-400" role="alert">
                {analysis.error ?? 'Erro ao analisar a partida.'}
              </p>
            )}

            {analysis?.status === 'done' && report && (
              <p className="mt-2 text-[11px] leading-relaxed text-sage-500">
                {report.engine} · profundidade {report.params.depth} · {report.params.movetimeMs} ms
                · {report.params.multipv} variantes · {formatDateTime(report.generatedAt)}
              </p>
            )}

            {!pending ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={starting || detail.moves.length === 0}
                  onClick={() => void startAnalysis(Boolean(analysis && analysis.status === 'done'))}
                >
                  {starting
                    ? 'Iniciando…'
                    : analysis?.status === 'done'
                      ? 'Reanalisar'
                      : analysis?.status === 'error'
                        ? 'Tentar novamente'
                        : 'Analisar partida'}
                </button>
                {analysis?.status !== 'done' && analyses.length > 0 && (
                  <span className="self-center text-[11px] text-sage-500">
                    {analyses.length} {analyses.length === 1 ? 'análise salva' : 'análises salvas'}
                  </span>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-ghost mt-3 w-full"
                disabled={cancelling}
                onClick={() => void cancelAnalysis()}
              >
                {cancelling ? 'Cancelando…' : 'Cancelar análise'}
              </button>
            )}

            {detail.moves.length === 0 && (
              <p className="mt-2 text-xs text-sage-500">A partida ainda não tem lances.</p>
            )}
          </div>

          {report && (
            <div className="card p-4">
              <p className="eyebrow">Resumo objetivo</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {([report.summary.white, report.summary.black] as const).map((side) => (
                  <div
                    key={side.side}
                    className="rounded-xl border border-ink-700 bg-ink-900/60 p-3"
                  >
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-sand-100">
                      <span aria-hidden="true">{side.side === 'w' ? '♔' : '♚'}</span>
                      {side.side === 'w' ? 'Brancas' : 'Pretas'}
                      {game.player_color === side.side && (
                        <span className="text-[10px] font-normal text-amber-300">(você)</span>
                      )}
                    </p>
                    <p className="mt-2 font-mono text-2xl leading-none text-sand-50">
                      {formatDecimal(side.accuracy)}%
                    </p>
                    <p className="text-[10px] uppercase tracking-wider text-sage-500">precisão</p>
                    <p className="mt-2 text-[11px] leading-relaxed text-sage-400">
                      {side.moves} lances · perda média {formatDecimal(side.averageCpLoss, 0)} cp
                      <br />
                      {side.bestMoves} {side.bestMoves === 1 ? 'melhor lance' : 'melhores lances'}
                    </p>
                  </div>
                ))}
              </div>
              {report.summary.criticalMoments.length > 0 && (
                <div className="mt-4">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">
                    Momentos críticos
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {report.summary.criticalMoments.map((moment) => (
                      <li key={moment.ply}>
                        <button
                          type="button"
                          onClick={() => goTo(moment.ply)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition hover:border-amber-500/50 ${
                            selectedPly === moment.ply
                              ? 'border-amber-400/70 bg-amber-500/10'
                              : 'border-ink-700 bg-ink-900/50'
                          }`}
                        >
                          <span className="font-mono text-sand-100">
                            {moment.moveNumber}
                            {moment.side === 'w' ? '.' : '…'} {moment.san}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${CLASS_BADGE[moment.classification]}`}
                          >
                            {MOVE_CLASS_LABELS[moment.classification]}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="card p-4">
            <div className="flex items-baseline justify-between">
              <h2 className="display text-lg text-sand-50">Lances</h2>
              <span className="text-xs text-sage-500">
                {totalPlies} {totalPlies === 1 ? 'lance' : 'lances'}
              </span>
            </div>
            {!report && (
              <p className="mt-1 text-[11px] leading-relaxed text-sage-500">
                Classificações aparecem após a análise; você já pode navegar pelos lances.
              </p>
            )}
            <div className="mt-2">
              <AnalysisMoveList
                moves={detail.moves}
                report={report}
                selectedPly={selectedPly}
                onSelect={goTo}
              />
            </div>
          </div>

          {report && analysis?.id && <ReportPanel analysisId={analysis.id} />}

          {report && analysis?.id && <BatchExplanationsPanel analysisId={analysis.id} />}

          <CoachPanel analysisId={report ? analysis?.id ?? null : null} move={currentMove} coachStatus={coachStatus} />
        </aside>
      </div>
    </div>
  );
}

interface NavButtonProps {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: string;
}

function NavButton({ label, disabled, onClick, children }: NavButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-lg border border-ink-600 bg-ink-900 text-lg leading-none text-sand-100 transition hover:border-amber-500/60 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-35"
    >
      {children}
    </button>
  );
}
