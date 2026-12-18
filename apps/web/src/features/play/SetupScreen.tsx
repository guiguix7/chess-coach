import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, type GameDetail, type Health, type PlayerColor } from '../../lib/api';
import { colorLabel } from './labels';

export const LAST_GAME_KEY = 'chesscoach:lastGame';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function forgetLastGame(): void {
  try {
    localStorage.removeItem(LAST_GAME_KEY);
  } catch {
    // Armazenamento indisponível.
  }
}

function readLastGameId(): string | null {
  try {
    return localStorage.getItem(LAST_GAME_KEY);
  } catch {
    return null;
  }
}

export function SetupScreen() {
  const navigate = useNavigate();
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [color, setColor] = useState<PlayerColor>('w');
  const [level, setLevel] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [resume, setResume] = useState<GameDetail | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.health();
      setHealth(data);
      setLevel((current) => {
        if (current != null && data.engine.levels.some((item) => item.elo === current)) return current;
        return data.engine.levels.find((item) => item.elo === 800)?.elo ?? data.engine.levels[0]?.elo ?? null;
      });
    } catch (error) {
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    const lastId = readLastGameId();
    if (!lastId) return;
    let cancelled = false;
    api
      .getGame(lastId)
      .then((detail) => {
        if (cancelled) return;
        if (detail.game.mode === 'vs-engine' && !detail.game.result && !detail.status.over) {
          setResume(detail);
        } else {
          forgetLastGame();
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 404) forgetLastGame();
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedLevel = health?.engine.levels.find((item) => item.elo === level) ?? null;
  const engineReady = Boolean(health?.engine.available);
  const canStart = engineReady && level != null && !creating;

  const startGame = async () => {
    if (!canStart || level == null) return;
    setCreating(true);
    setCreateError(null);
    try {
      const game = await api.createGame({ playerColor: color, engineLevel: level });
      try {
        localStorage.setItem(LAST_GAME_KEY, game.id);
      } catch {
        // Sem persistência local: a partida continua acessível pela URL.
      }
      navigate(`/play/${game.id}`);
    } catch (error) {
      setCreateError(messageOf(error));
      setCreating(false);
    }
  };

  return (
    <section className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
      <div className="animate-rise">
        <p className="eyebrow">ChessCoach</p>
        <h1 className="display mt-4 text-4xl sm:text-6xl">
          Jogue com propósito.
          <br />
          <span className="text-amber-400">Entenda cada lance.</span>
        </h1>
        <p className="mt-6 max-w-xl text-base leading-relaxed text-sage-300">
          Enfrente o Stockfish em diferentes níveis e use o tabuleiro como sala de aula. Cada partida fica
          registrada para alimentar suas análises e o seu treinamento.
        </p>
        <ul className="mt-8 grid gap-3 sm:grid-cols-3">
          {[
            ['Regras completas', 'Roque, en passant, promoção e empates.'],
            ['Motor local', 'Stockfish no seu computador, sem nuvem.'],
            ['Dados reais', 'Lances e resultados salvos no seu histórico.'],
          ].map(([title, text]) => (
            <li key={title} className="rounded-xl border border-ink-700 bg-ink-900/50 p-4">
              <p className="text-sm font-semibold text-sand-100">{title}</p>
              <p className="mt-1 text-xs leading-relaxed text-sage-400">{text}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="card animate-rise p-6 sm:p-8">
        {resume && (
          <div className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] p-4">
            <div>
              <p className="eyebrow">Partida em andamento</p>
              <p className="mt-1 text-sm text-sand-100">
                Você joga de {colorLabel(resume.game.player_color)} · {resume.moves.length}{' '}
                {resume.moves.length === 1 ? 'lance' : 'lances'}
              </p>
            </div>
            <button type="button" className="btn btn-primary shrink-0" onClick={() => navigate(`/play/${resume.game.id}`)}>
              Continuar
            </button>
          </div>
        )}

        <h2 className="display text-2xl text-sand-50">Nova partida</h2>
        <p className="mt-1 text-sm text-sage-400">Escolha seu lado e o nível do adversário.</p>

        {loading ? (
          <p className="mt-8 text-sm text-sage-300">Verificando o motor local…</p>
        ) : loadError ? (
          <div className="mt-6 rounded-xl border border-rust-500/40 bg-rust-500/10 p-4">
            <p className="text-sm text-rust-400">{loadError}</p>
            <button type="button" className="btn btn-ghost mt-3" onClick={() => void loadHealth()}>
              Tentar novamente
            </button>
          </div>
        ) : (
          <>
            <fieldset className="mt-6">
              <legend className="text-xs font-semibold uppercase tracking-wider text-sage-400">Seu lado</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(['w', 'b'] as const).map((side) => {
                  const active = color === side;
                  return (
                    <button
                      key={side}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setColor(side)}
                      className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition ${
                        active
                          ? 'border-amber-500 bg-amber-500/10 text-sand-50'
                          : 'border-ink-600 bg-ink-900/50 text-sage-300 hover:border-sage-500'
                      }`}
                    >
                      <span className="font-display text-3xl leading-none" aria-hidden="true">
                        {side === 'w' ? '♔' : '♚'}
                      </span>
                      <span>
                        <span className="block text-sm font-semibold">{colorLabel(side)}</span>
                        <span className="block text-xs text-sage-400">
                          {side === 'w' ? 'Você começa' : 'O motor começa'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="mt-5">
              <label htmlFor="engine-level" className="text-xs font-semibold uppercase tracking-wider text-sage-400">
                Nível do adversário
              </label>
              <select
                id="engine-level"
                className="field mt-2"
                value={level ?? ''}
                onChange={(event) => setLevel(Number(event.target.value))}
                disabled={!engineReady}
              >
                {(health?.engine.levels ?? []).map((item) => (
                  <option key={item.elo} value={item.elo}>
                    {item.elo} · {item.label}
                  </option>
                ))}
              </select>
              {selectedLevel && (
                <div className="mt-3 rounded-xl border border-ink-700 bg-ink-900/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-sand-100">{selectedLevel.label}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        selectedLevel.calibrated
                          ? 'bg-moss-500/15 text-moss-400'
                          : 'bg-sage-500/15 text-sage-300'
                      }`}
                    >
                      {selectedLevel.calibrated ? 'Força calibrada' : 'Força aproximada'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-sage-400">{selectedLevel.description}</p>
                </div>
              )}
            </div>

            {!engineReady && (
              <p className="mt-4 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3 text-sm text-rust-400">
                Stockfish não encontrado. Coloque o binário em engines/stockfish ou defina STOCKFISH_PATH.
              </p>
            )}

            {createError && (
              <p className="mt-4 rounded-xl border border-rust-500/40 bg-rust-500/10 p-3 text-sm text-rust-400">
                {createError}
              </p>
            )}

            <button type="button" className="btn btn-primary mt-6 w-full py-3" disabled={!canStart} onClick={() => void startGame()}>
              {creating ? 'Preparando o tabuleiro…' : 'Começar partida'}
            </button>
            <p className="mt-3 text-center text-xs text-sage-500">
              {engineReady ? 'Stockfish local disponível' : 'Motor indisponível'}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
