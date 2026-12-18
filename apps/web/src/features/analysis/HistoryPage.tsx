import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type Game, type PlayerColor } from '../../lib/api';
import { RESULT_REASON_LABEL } from '../play/labels';
import { formatDateTime } from './labels';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function resultText(game: Game): string {
  if (game.result && game.result !== '*') {
    const reason = game.result_reason
      ? RESULT_REASON_LABEL[game.result_reason] ?? game.result_reason
      : null;
    return reason ? `${game.result} · ${reason}` : game.result;
  }
  return game.mode === 'vs-engine' ? 'Em andamento' : 'Sem resultado';
}

export function HistoryPage() {
  const navigate = useNavigate();
  const [games, setGames] = useState<Game[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pgn, setPgn] = useState('');
  const [playerColor, setPlayerColor] = useState<PlayerColor>('w');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setGames(await api.listGames(50));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const importGame = async (event: FormEvent) => {
    event.preventDefault();
    if (!pgn.trim() || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const data = await api.importPgn(pgn.trim(), playerColor);
      navigate(`/analysis/${data.game.id}`);
    } catch (caught) {
      setImportError(messageOf(caught));
      setImporting(false);
    }
  };

  const removeGame = async (id: string) => {
    setDeleting(id);
    setError(null);
    try {
      await api.deleteGame(id);
      setGames((previous) => (previous ?? []).filter((game) => game.id !== id));
      setConfirmDelete(null);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setDeleting(null);
    }
  };

  const exportGame = async (id: string) => {
    setExportingId(id);
    setError(null);
    try {
      const text = await api.exportPgn(id);
      const blob = new Blob([text], { type: 'application/x-chess-pgn;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `chesscoach-${id.slice(0, 8)}.pgn`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div className="animate-rise">
      <div className="mb-6">
        <p className="eyebrow">Histórico</p>
        <h1 className="display mt-2 text-3xl text-sand-50 sm:text-4xl">Suas partidas</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-sage-300">
          Revise partidas jogadas contra o Stockfish ou importe PGNs para analisar com o motor e o
          treinador local. Partidas importadas ficam somente para leitura.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rust-500/40 bg-rust-500/10 p-4" role="alert">
          <p className="text-sm text-rust-400">{error}</p>
          <button type="button" className="btn btn-ghost mt-2" onClick={() => void load()}>
            Tentar novamente
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <section aria-label="Lista de partidas" className="space-y-4">
          {loading && games === null && (
            <div className="card p-8 text-center">
              <p className="text-sm text-sage-300">Carregando partidas…</p>
            </div>
          )}

          {!loading && games !== null && games.length === 0 && (
            <div className="card p-8 text-center">
              <p className="eyebrow">Nenhuma partida ainda</p>
              <h2 className="display mt-2 text-2xl text-sand-50">Comece jogando ou importe um PGN</h2>
              <p className="mt-2 text-sm text-sage-300">
                As partidas encerradas aparecem aqui para você analisar e pedir explicações ao
                treinador.
              </p>
              <Link to="/" className="btn btn-primary mt-4">
                Jogar agora
              </Link>
            </div>
          )}

          {games?.map((game) => (
            <article key={game.id} className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        game.mode === 'vs-engine'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : 'border-ink-600 bg-ink-800 text-sage-300'
                      }`}
                    >
                      {game.mode === 'vs-engine' ? 'Vs. Stockfish' : 'Importada'}
                    </span>
                    <span className="text-xs text-sage-500">{formatDateTime(game.updated_at)}</span>
                  </div>
                  <h2 className="display mt-1.5 break-words text-xl text-sand-50">
                    {game.white_name} <span className="text-sage-500">vs.</span> {game.black_name}
                  </h2>
                  <p className="mt-1 text-xs text-sage-400">
                    Você joga de {game.player_color === 'w' ? 'brancas' : 'pretas'} ·{' '}
                    {game.move_count} {game.move_count === 1 ? 'lance' : 'lances'} ·{' '}
                    {resultText(game)}
                  </p>
                </div>
                <span className="font-mono text-sm text-sage-300">
                  {game.result && game.result !== '*' ? game.result : '—'}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Link to={`/analysis/${game.id}`} className="btn btn-primary">
                  Analisar
                </Link>
                {game.mode === 'vs-engine' && !game.result && (
                  <Link to={`/play/${game.id}`} className="btn btn-ghost">
                    Continuar
                  </Link>
                )}
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={exportingId === game.id}
                  onClick={() => void exportGame(game.id)}
                >
                  {exportingId === game.id ? 'Exportando…' : 'Exportar PGN'}
                </button>
                {confirmDelete === game.id ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={deleting === game.id}
                      onClick={() => void removeGame(game.id)}
                    >
                      {deleting === game.id ? 'Excluindo…' : 'Confirmar exclusão'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirmDelete(null)}
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setConfirmDelete(game.id)}
                  >
                    Excluir
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>

        <aside className="lg:sticky lg:top-24">
          <div className="card p-5">
            <p className="eyebrow">Importar PGN</p>
            <h2 className="display mt-1 text-xl text-sand-50">Cole a partida</h2>
            <p className="mt-2 text-xs leading-relaxed text-sage-400">
              Traga uma partida de outro app ou torneio. A importação valida todos os lances com as
              regras do xadrez antes de salvar.
            </p>
            <form className="mt-4 space-y-3" onSubmit={(event) => void importGame(event)}>
              <label
                htmlFor="pgn-input"
                className="block text-xs font-semibold uppercase tracking-wider text-sage-400"
              >
                PGN
              </label>
              <textarea
                id="pgn-input"
                className="field min-h-40 resize-y font-mono text-xs leading-relaxed"
                value={pgn}
                onChange={(event) => setPgn(event.target.value)}
                placeholder={'[Event "Partida"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *'}
                spellCheck={false}
              />
              <label className="block text-xs font-semibold uppercase tracking-wider text-sage-400">
                Cor que você jogou
                <select
                  className="field mt-1 font-sans text-sm font-normal"
                  value={playerColor}
                  onChange={(event) => setPlayerColor(event.target.value as PlayerColor)}
                >
                  <option value="w">Brancas</option>
                  <option value="b">Pretas</option>
                </select>
              </label>
              {importError && (
                <p
                  className="rounded-lg border border-rust-500/40 bg-rust-500/10 p-2.5 text-xs leading-relaxed text-rust-400"
                  role="alert"
                >
                  {importError}
                </p>
              )}
              <button
                type="submit"
                className="btn btn-primary w-full"
                disabled={importing || pgn.trim().length === 0}
              >
                {importing ? 'Importando…' : 'Importar e analisar'}
              </button>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
}
