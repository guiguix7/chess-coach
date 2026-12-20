import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type EngineLevel } from '../../lib/api';
import { START_FEN } from '../../lib/chess';
import { isSoundEnabled, playSound, setSoundEnabled, soundForSan } from '../../lib/sounds';
import { Board } from './Board';
import { MoveList } from './MoveList';
import {
  OUTCOME_LABEL,
  RESULT_REASON_LABEL,
  colorLabel,
  outcomeFor,
} from './labels';
import { BOARD_THEMES, getTheme, loadThemeId, saveThemeId } from './themes';
import { useGame } from './useGame';

interface GameScreenProps {
  gameId: string;
}

export function GameScreen({ gameId }: GameScreenProps) {
  const { detail, loading, busy, error, playerMove, undo, resign, claimDraw, retry, clearError } =
    useGame(gameId);
  const [levels, setLevels] = useState<EngineLevel[]>([]);
  const [themeId, setThemeId] = useState(loadThemeId);
  const [showCoordinates, setShowCoordinates] = useState(true);
  const [soundEnabled, setSoundEnabledState] = useState(isSoundEnabled);
  const [confirmResign, setConfirmResign] = useState(false);
  const sfxRef = useRef({ ready: false, moveKey: null as string | null, moveCount: 0, outcomeKey: null as string | null });

  useEffect(() => {
    let cancelled = false;
    api
      .health()
      .then((data) => {
        if (!cancelled) setLevels(data.engine.levels);
      })
      .catch(() => {
        // Rótulo do nível usa fallback numérico.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const lastMove = detail?.moves[detail.moves.length - 1] ?? null;
  const fen = lastMove?.fen_after ?? START_FEN;
  const finished = Boolean(detail && (detail.status.over || detail.game.result));
  const game = detail?.game ?? null;
  const status = detail?.status ?? null;

  useEffect(() => {
    if (busy || finished) setConfirmResign(false);
  }, [busy, finished]);

  // Sons: novo lance (jogador ou bot) e fim de jogo; não toca ao abrir uma partida já em andamento.
  useEffect(() => {
    if (!detail) return;
    const state = sfxRef.current;
    const last = detail.moves[detail.moves.length - 1] ?? null;
    const moveKey = last ? `${detail.moves.length}:${last.san}:${last.fen_after}` : null;
    const finalResult = detail.game.result ?? detail.status.result ?? null;
    const outcomeKey = finalResult
      ? `${finalResult}:${detail.game.result_reason ?? detail.status.reason ?? ''}`
      : null;
    if (!state.ready) {
      state.ready = true;
      state.moveKey = moveKey;
      state.moveCount = detail.moves.length;
      state.outcomeKey = outcomeKey;
      return;
    }
    let mateSound = false;
    if (detail.moves.length < state.moveCount) {
      // Desfazer: não toca som de lance.
    } else if (moveKey && moveKey !== state.moveKey && last) {
      const sound = soundForSan(last.san);
      mateSound = sound === 'checkmate';
      playSound(sound);
    }
    state.moveKey = moveKey;
    state.moveCount = detail.moves.length;
    if (outcomeKey && outcomeKey !== state.outcomeKey && !mateSound) {
      const outcome = finalResult ? outcomeFor(detail.game, finalResult) : null;
      playSound(outcome === 'win' ? 'win' : outcome === 'loss' ? 'loss' : 'draw');
    }
    state.outcomeKey = outcomeKey;
  }, [detail]);

  const levelInfo = useMemo(
    () => levels.find((item) => item.elo === game?.engine_level) ?? null,
    [levels, game?.engine_level],
  );

  if (loading && !detail) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center animate-rise">
        <p className="eyebrow">ChessCoach</p>
        <p className="mt-2 text-sm text-sage-300">Carregando partida…</p>
      </div>
    );
  }

  if (!detail || !game || !status) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center animate-rise">
        <p className="eyebrow">Ops</p>
        <h1 className="display mt-2 text-2xl">Não foi possível abrir a partida.</h1>
        <p className="mt-2 text-sm text-sage-300">{error ?? 'Partida não encontrada.'}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => void retry()}>
            Tentar novamente
          </button>
          <Link to="/" className="btn btn-primary">
            Nova partida
          </Link>
        </div>
      </div>
    );
  }

  const playerColor = game.player_color;
  const isPlayerTurn = status.turn === playerColor && !finished;
  const interactive =
    game.mode === 'vs-engine' && isPlayerTurn && busy === null;
  const theme = getTheme(themeId);
  const finalResult = game.result ?? status.result;
  const finalReason = game.result_reason ?? status.reason;
  const outcome = finalResult ? outcomeFor(game, finalResult) : null;
  const canUndo =
    !finished &&
    busy === null &&
    detail.moves.length > 0 &&
    !(detail.moves.length === 1 && lastMove?.by_side === 'engine');
  const canClaim =
    !finished && busy === null && status.canClaimDraw && isPlayerTurn;
  const claimReason = status.claimReasons.includes('threefold')
    ? 'tripla repetição'
    : 'regra dos 50 lances';
  const opponentLabel = levelInfo
    ? `${levelInfo.label} · ${levelInfo.elo}`
    : game.engine_level != null
      ? `Nível ${game.engine_level}`
      : 'Adversário';

  const chooseTheme = (id: string) => {
    setThemeId(id);
    saveThemeId(id);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_330px] lg:items-start">
      <div className="mx-auto w-full max-w-[min(100%,680px,calc(100vh_-_250px))] animate-rise">
        <PlayerStrip
          glyph="♞"
          name={game.mode === 'imported' ? 'Adversário' : 'Stockfish'}
          subtitle={opponentLabel}
          active={!finished && status.turn !== playerColor}
          activeLabel="Vez do motor"
          thinking={busy === 'engine'}
        />
        <div className="my-3">
          <Board
            fen={fen}
            orientation={playerColor === 'w' ? 'white' : 'black'}
            playerColor={playerColor}
            interactive={interactive}
            onMove={(from, to, promotion) => {
              void playerMove(from, to, promotion);
            }}
            lastMoveUci={lastMove?.uci ?? null}
            theme={theme}
            showCoordinates={showCoordinates}
          />
        </div>
        <PlayerStrip
          glyph={playerColor === 'w' ? '♔' : '♚'}
          name="Você"
          subtitle={colorLabel(playerColor)}
          active={isPlayerTurn}
          activeLabel="Sua vez"
        />
      </div>

      <aside className="space-y-4 animate-rise">
        {error && (
          <div className="rounded-xl border border-rust-500/40 bg-rust-500/10 p-4" role="alert">
            <p className="text-sm text-rust-400">{error}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => void retry()}>
                Tentar novamente
              </button>
              <button type="button" className="btn btn-ghost" onClick={clearError}>
                Fechar
              </button>
            </div>
          </div>
        )}

        {finished && (
          <div
            className={`card p-4 ${
              outcome === 'win'
                ? 'border-moss-500/50'
                : outcome === 'loss'
                  ? 'border-rust-500/50'
                  : ''
            }`}
            role="status"
          >
            <p className="eyebrow">{outcome ? OUTCOME_LABEL[outcome] : 'Partida encerrada'}</p>
            <p className="mt-1 font-display text-xl text-sand-50">
              {outcome === 'win'
                ? 'Você venceu'
                : outcome === 'loss'
                  ? 'Você perdeu'
                  : outcome === 'draw'
                    ? 'Empate'
                    : 'Partida encerrada'}
            </p>
            <p className="mt-1 text-sm text-sage-300">
              {finalReason ? (RESULT_REASON_LABEL[finalReason] ?? finalReason) : 'Fim de jogo.'}
            </p>
          </div>
        )}

        <div className="card p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-lg text-sand-50">Lances</h2>
            <span className="text-xs text-sage-500">
              {detail.moves.length} {detail.moves.length === 1 ? 'lance' : 'lances'}
            </span>
          </div>
          <div className="mt-2">
            <MoveList moves={detail.moves} />
          </div>
        </div>

        <div className="card p-4">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-ghost" disabled={!canUndo} onClick={() => void undo()}>
              Desfazer
            </button>
            {confirmResign ? (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmResign(false);
                  void resign();
                }}
              >
                Confirmar
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={finished || busy !== null}
                onClick={() => setConfirmResign(true)}
              >
                Desistir
              </button>
            )}
          </div>
          {confirmResign && (
            <button
              type="button"
              className="btn btn-ghost mt-2 w-full"
              onClick={() => setConfirmResign(false)}
            >
              Cancelar desistência
            </button>
          )}

          {canClaim && (
            <button type="button" className="btn btn-primary mt-2 w-full" onClick={() => void claimDraw()}>
              Reivindicar empate
            </button>
          )}
          {!finished && status.canClaimDraw && isPlayerTurn && (
            <p className="mt-2 text-xs leading-relaxed text-sage-400">
              Empate disponível por {claimReason}.
            </p>
          )}
          {!finished && !canUndo && detail.moves.length === 0 && (
            <p className="mt-2 text-xs text-sage-500">Faça seu primeiro lance para jogar.</p>
          )}

          <Link to="/" className="btn btn-ghost mt-2 w-full">
            Nova partida
          </Link>
        </div>

        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-sage-400">Tabuleiro</p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <div className="flex gap-2">
              {BOARD_THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.name}
                  aria-label={`Tema ${item.name}`}
                  aria-pressed={item.id === themeId}
                  onClick={() => chooseTheme(item.id)}
                  className={`h-7 w-7 rounded-lg border-2 transition ${
                    item.id === themeId ? 'border-amber-400' : 'border-ink-600 hover:border-sage-400'
                  }`}
                  style={{ background: `linear-gradient(135deg, ${item.light} 50%, ${item.dark} 50%)` }}
                />
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-sage-300">
                <input
                  type="checkbox"
                  checked={showCoordinates}
                  onChange={(event) => setShowCoordinates(event.target.checked)}
                  className="accent-amber-500"
                />
                Coordenadas
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-sage-300">
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(event) => {
                    setSoundEnabled(event.target.checked);
                    setSoundEnabledState(event.target.checked);
                  }}
                  className="accent-amber-500"
                />
                Sons
              </label>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

interface PlayerStripProps {
  glyph: string;
  name: string;
  subtitle: string;
  active: boolean;
  activeLabel: string;
  thinking?: boolean;
}

function PlayerStrip({ glyph, name, subtitle, active, activeLabel, thinking = false }: PlayerStripProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${
        active ? 'border-amber-500/50 bg-amber-500/[0.06]' : 'border-ink-700 bg-ink-900/50'
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-ink-600 bg-ink-900 font-display text-xl text-amber-300">
          {glyph}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-sand-50">{name}</p>
          <p className="truncate text-xs text-sage-400">{subtitle}</p>
        </div>
      </div>
      {thinking ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-amber-300" role="status">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse-soft" />
          pensando…
        </span>
      ) : active ? (
        <span className="shrink-0 text-xs font-semibold text-amber-300">{activeLabel}</span>
      ) : null}
    </div>
  );
}
