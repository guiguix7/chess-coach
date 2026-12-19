import { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  api,
  type TrainingMoveResponse,
  type TrainingPuzzle,
} from '../../lib/api';
import { Board } from '../play/Board';
import { getTheme, loadThemeId } from '../play/themes';
import type { PromotionPiece } from '../play/PromotionDialog';

type FinishedOutcome = Extract<TrainingMoveResponse, { status: 'solved' | 'wrong' | 'revealed' }>;
type Phase = 'solving' | 'solved' | 'wrong' | 'revealed';

interface PuzzleTrainerProps {
  puzzle: TrainingPuzzle;
  position: number;
  queueLength: number;
  onFinished: () => void;
  onNext: () => void;
}

const DIFFICULTY_LABEL = ['', 'Muito fácil', 'Fácil', 'Média', 'Difícil', 'Muito difícil'];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function positionAfter(startFen: string, moves: string[]): { fen: string; lastUci: string | null } {
  const chess = new Chess(startFen);
  let lastUci: string | null = null;
  for (const san of moves) {
    try {
      const played = chess.move(san);
      if (!played) break;
      lastUci = `${played.from}${played.to}${played.promotion ?? ''}`;
    } catch {
      break;
    }
  }
  return { fen: chess.fen(), lastUci };
}

function sideLabel(color: 'w' | 'b'): string {
  return color === 'w' ? 'brancas' : 'pretas';
}

export function PuzzleTrainer({ puzzle, position, queueLength, onFinished, onNext }: PuzzleTrainerProps) {
  const [moves, setMoves] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>('solving');
  const [outcome, setOutcome] = useState<FinishedOutcome | null>(null);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const startedAtRef = useRef(Date.now());
  const theme = useMemo(() => getTheme(loadThemeId()), []);

  const current = useMemo(() => positionAfter(puzzle.fen, moves), [puzzle.fen, moves]);
  const isPlayerTurn = moves.length % 2 === 0;
  const interactive = phase === 'solving' && isPlayerTurn && !thinking;

  const elapsedMs = () => Math.min(3_600_000, Math.max(0, Date.now() - startedAtRef.current));

  const handleMove = async (from: string, to: string, promotion?: PromotionPiece) => {
    if (!interactive) return;
    const chess = new Chess(current.fen);
    let san: string;
    try {
      const played = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
      if (!played) return;
      san = played.san;
    } catch {
      return;
    }
    const nextMoves = [...moves, san];
    setThinking(true);
    setError(null);
    try {
      const response = await api.trainingMove(puzzle.id, nextMoves, elapsedMs());
      if (response.status === 'continue') {
        const fullMoves = [...nextMoves, response.reply];
        if (response.final) {
          // A linha termina na resposta do adversário: envia a linha completa para confirmar.
          const finalResponse = await api.trainingMove(puzzle.id, fullMoves, elapsedMs());
          setMoves(fullMoves);
          if (finalResponse.status !== 'continue') {
            setPhase(finalResponse.status);
            setOutcome(finalResponse);
            onFinished();
          }
        } else {
          setMoves(fullMoves);
        }
      } else {
        setPhase(response.status);
        setOutcome(response);
        setMoves(nextMoves);
        onFinished();
      }
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setThinking(false);
    }
  };

  const giveUp = async () => {
    if (thinking || phase !== 'solving') return;
    setThinking(true);
    setError(null);
    try {
      const response = await api.trainingGiveUp(puzzle.id, elapsedMs());
      if (response.status !== 'continue') {
        setPhase('revealed');
        setOutcome(response);
        onFinished();
      }
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setThinking(false);
    }
  };

  const retry = () => {
    setMoves([]);
    setPhase('solving');
    setOutcome(null);
    setError(null);
    setShowHint(false);
    setThinking(false);
    startedAtRef.current = Date.now();
  };

  const solved = phase === 'solved';
  const finished = phase !== 'solving';
  const textButton = solved ? 'Próximo exercício' : phase === 'wrong' || phase === 'revealed' ? 'Próximo' : '';
  const isLastInQueue = position >= queueLength;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className="mx-auto w-full max-w-[min(100%,620px)] animate-rise">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
              {puzzle.categoryLabel}
            </span>
            {puzzle.source === 'own-error' && (
              <span className="rounded-full border border-rust-500/40 bg-rust-500/10 px-2 py-0.5 text-[10px] font-semibold text-rust-400">
                Do seu erro
              </span>
            )}
            <span className="text-xs text-sage-400">
              Nível {puzzle.difficulty}/5 · {DIFFICULTY_LABEL[puzzle.difficulty] ?? 'Média'}
            </span>
          </div>
          <span className="font-mono text-xs text-sage-500">
            Exercício {position} de {queueLength}
          </span>
        </div>

        <Board
          fen={current.fen}
          orientation={puzzle.sideToMove === 'w' ? 'white' : 'black'}
          playerColor={puzzle.sideToMove}
          interactive={interactive}
          onMove={(from, to, promotion) => {
            void handleMove(from, to, promotion);
          }}
          lastMoveUci={current.lastUci}
          theme={theme}
          showCoordinates
        />

        <p className="mt-3 text-center text-xs text-sage-400">
          {finished
            ? solved
              ? 'Exercício resolvido.'
              : 'Veja a solução ao lado e tente de novo quando quiser.'
            : interactive
              ? `Seu lance, ${sideLabel(puzzle.sideToMove)}.`
              : thinking
                ? 'Conferindo o lance…'
                : 'Aguarde a resposta do adversário…'}
        </p>
      </div>

      <aside className="space-y-4 animate-rise">
        <div className="card p-4">
          <p className="eyebrow">Objetivo</p>
          <h2 className="display mt-1 text-xl text-sand-50">{puzzle.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-sage-200">{puzzle.objective}</p>

          {phase === 'solving' && (
            <div className="mt-4 space-y-2">
              {showHint ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-400">Dica</p>
                  <p className="mt-1 text-sm leading-relaxed text-sand-100">{puzzle.hint}</p>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost w-full"
                  onClick={() => setShowHint(true)}
                  disabled={thinking}
                >
                  Ver dica
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost w-full"
                onClick={() => void giveUp()}
                disabled={thinking}
              >
                Ver solução
              </button>
            </div>
          )}

          {error && (
            <div className="mt-3 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3" role="alert">
              <p className="text-xs leading-relaxed text-rust-400">{error}</p>
            </div>
          )}
        </div>

        {finished && outcome && (
          <div
            className={`card p-4 ${
              solved ? 'border-moss-500/50' : 'border-amber-500/40'
            }`}
            role="status"
          >
            <p className="eyebrow">{solved ? 'Resolvido' : phase === 'revealed' ? 'Solução revelada' : 'Não foi dessa vez'}</p>
            <p className="mt-1 text-sm text-sage-200">
              {solved
                ? 'Você encontrou a linha correta.'
                : 'A linha correta aparece abaixo. Estude a ideia e tente novamente.'}
            </p>
            <div className="mt-3 rounded-xl border border-ink-700 bg-ink-900/60 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">Linha correta</p>
              <p className="mt-1 break-words font-mono text-sm text-amber-300">{outcome.solution.join(' ')}</p>
              {outcome.alternatives.length > 0 && (
                <p className="mt-2 text-xs text-sage-300">
                  <span className="font-semibold">Também vale:</span>{' '}
                  <span className="font-mono text-amber-300">{outcome.alternatives.join(', ')}</span>
                </p>
              )}
            </div>
            <p className="mt-3 text-sm leading-relaxed text-sand-100">{outcome.explanation}</p>
            <p className="mt-2 text-xs text-sage-400">
              <span className="font-semibold text-sage-300">Conceito:</span> {outcome.concept}
            </p>
            <p className="mt-3 text-[11px] text-sage-500">
              Próxima revisão em {outcome.progress.intervalDays}{' '}
              {outcome.progress.intervalDays === 1 ? 'dia' : 'dias'} · nível {outcome.progress.level}
            </p>

            <div className="mt-4 flex flex-col gap-2">
              <button type="button" className="btn btn-primary w-full" onClick={onNext}>
                {isLastInQueue ? 'Recarregar exercícios' : textButton || 'Próximo'}
              </button>
              {!solved && (
                <button type="button" className="btn btn-ghost w-full" onClick={retry}>
                  Tentar de novo
                </button>
              )}
            </div>
          </div>
        )}

        {puzzle.source === 'own-error' && puzzle.originGameId && (
          <div className="card p-4">
            <p className="eyebrow">Origem</p>
            <p className="mt-1 text-xs leading-relaxed text-sage-400">
              Este exercício veio de um erro seu em uma partida analisada
              {puzzle.originPly ? ` (lance ${puzzle.originPly})` : ''}.
            </p>
            <a href={`/analysis/${puzzle.originGameId}`} className="btn btn-ghost mt-3 w-full">
              Abrir análise da partida
            </a>
          </div>
        )}
      </aside>
    </div>
  );
}
