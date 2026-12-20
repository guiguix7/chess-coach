import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type StatsOverview } from '../../lib/api';
import { InsightsPanel } from './InsightsPanel';

const PHASE_LABELS: Record<'opening' | 'middlegame' | 'endgame', string> = {
  opening: 'Abertura',
  middlegame: 'Meio-jogo',
  endgame: 'Final',
};

const RESULT_LABELS: Record<'win' | 'draw' | 'loss', string> = {
  win: 'Vitória',
  draw: 'Empate',
  loss: 'Derrota',
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function pct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

function num(value: number | null, digits = 1): string {
  return value === null ? '—' : value.toFixed(digits);
}

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR');
}

function colorLabel(color: 'w' | 'b'): string {
  return color === 'w' ? 'Brancas' : 'Pretas';
}

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card p-4">
      <p className="eyebrow">{label}</p>
      <p className="display mt-1 text-2xl text-sand-50">{value}</p>
      <p className="mt-1 text-[11px] leading-relaxed text-sage-500">{hint}</p>
    </div>
  );
}

function StatRow({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-ink-700 bg-ink-900/60 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">{label}</p>
      <p className="mt-1 font-mono text-sm text-amber-300">{value}</p>
      <p className="mt-1 text-[11px] text-sage-500">{hint}</p>
    </div>
  );
}

export function StatsPage() {
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStats(await api.statsOverview());
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const maxActivity = stats
    ? Math.max(1, ...stats.activity.map((week) => week.games + week.analyses + week.trainingAttempts))
    : 1;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 animate-rise">
        <div>
          <p className="eyebrow">Fase 5 · Estatísticas</p>
          <h1 className="display mt-1 text-3xl text-sand-50 sm:text-4xl">Seus números reais</h1>
          <p className="mt-2 max-w-2xl text-sm text-sage-300">
            Tudo aqui vem das partidas, análises do Stockfish e treinos salvos neste computador. Sem
            dados suficientes, os campos aparecem vazios em vez de estimados.
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading}>
          {loading ? 'Atualizando…' : 'Atualizar'}
        </button>
      </header>

      {error && (
        <div className="rounded-xl border border-rust-500/40 bg-rust-500/10 p-3 text-sm text-rust-400" role="alert">
          {error}
        </div>
      )}

      {!stats && loading && <p className="text-sm text-sage-400">Carregando estatísticas…</p>}

      <InsightsPanel />

      {stats && (
        <>
          <section aria-label="Resumo de partidas" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 animate-rise">
            <StatCard
              label="Partidas"
              value={String(stats.games.total)}
              hint={`${stats.games.finished} finalizadas · ${stats.games.inProgress} em andamento`}
            />
            <StatCard
              label="Resultados (finalizadas)"
              value={`${stats.games.wins} V · ${stats.games.draws} E · ${stats.games.losses} D`}
              hint="Do ponto de vista de quem jogava pelo seu lado."
            />
            <StatCard
              label="Precisão média"
              value={pct(stats.analysis.averageAccuracy)}
              hint={
                stats.analysis.analyzedGames > 0
                  ? `${stats.analysis.analyzedGames} partida(s) analisada(s) · perda média ${num(stats.analysis.averageCpLoss)} cp/lance`
                  : 'Nenhuma partida analisada ainda.'
              }
            />
            <StatCard
              label="Treino"
              value={pct(stats.training.accuracy)}
              hint={
                stats.training.attempts > 0
                  ? `${stats.training.correct}/${stats.training.attempts} acertos · sequência atual ${stats.training.currentStreakDays} dia(s)`
                  : 'Nenhuma tentativa registrada ainda.'
              }
            />
          </section>

          <section className="grid gap-5 lg:grid-cols-2 animate-rise">
            <div className="card p-4">
              <p className="eyebrow">Partidas por cor</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-sage-500">
                    <tr>
                      <th className="pb-2 font-semibold">Cor</th>
                      <th className="pb-2 text-right font-semibold">Partidas</th>
                      <th className="pb-2 text-right font-semibold">V</th>
                      <th className="pb-2 text-right font-semibold">E</th>
                      <th className="pb-2 text-right font-semibold">D</th>
                    </tr>
                  </thead>
                  <tbody className="text-sand-100">
                    {stats.games.byColor.map((row) => (
                      <tr key={row.color} className="border-t border-ink-800">
                        <td className="py-2">{colorLabel(row.color)}</td>
                        <td className="py-2 text-right font-mono">{row.games}</td>
                        <td className="py-2 text-right font-mono">{row.wins}</td>
                        <td className="py-2 text-right font-mono">{row.draws}</td>
                        <td className="py-2 text-right font-mono">{row.losses}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card p-4">
              <p className="eyebrow">Partidas por nível do adversário</p>
              {stats.games.byLevel.length === 0 ? (
                <p className="mt-2 text-xs text-sage-400">Nenhuma partida registrada ainda.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-sage-500">
                      <tr>
                        <th className="pb-2 font-semibold">Nível</th>
                        <th className="pb-2 text-right font-semibold">Partidas</th>
                        <th className="pb-2 text-right font-semibold">V/E/D</th>
                        <th className="pb-2 text-right font-semibold">Aproveit.</th>
                      </tr>
                    </thead>
                    <tbody className="text-sand-100">
                      {stats.games.byLevel.map((row) => (
                        <tr key={row.elo ?? 'sem-nivel'} className="border-t border-ink-800">
                          <td className="py-2">
                            {row.label}
                            {row.elo !== null && !row.calibrated ? ' (força aproximada)' : ''}
                          </td>
                          <td className="py-2 text-right font-mono">{row.games}</td>
                          <td className="py-2 text-right font-mono">
                            {row.wins}/{row.draws}/{row.losses}
                          </td>
                          <td className="py-2 text-right font-mono">{pct(row.scorePct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-sage-500">
                Aproveitamento = (vitórias + meio empate) ÷ partidas finalizadas daquele nível. Nível
                “aproximado” não foi calibrado em partidas (veja docs/BOT-LEVELS.md).
              </p>
            </div>
          </section>

          <section className="card p-4 animate-rise">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow">Análise do Stockfish</p>
              <Link to="/analysis" className="text-xs font-semibold text-amber-300 hover:text-amber-200">
                Ir para o histórico →
              </Link>
            </div>
            {stats.analysis.analyzedGames === 0 ? (
              <p className="mt-2 text-sm text-sage-400">
                Nenhuma análise concluída ainda. Analise uma partida no Histórico para ver precisão,
                erros e fases.
              </p>
            ) : (
              <>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <StatRow
                    label="Precisão média"
                    value={pct(stats.analysis.averageAccuracy)}
                    hint="Média da precisão ChessCoach por partida analisada (última análise de cada)."
                  />
                  <StatRow
                    label="Lances do jogador"
                    value={String(stats.analysis.playerMoves)}
                    hint={`${stats.analysis.analyzedGames} partida(s) analisada(s).`}
                  />
                  <StatRow
                    label="Perda média"
                    value={`${num(stats.analysis.averageCpLoss)} cp`}
                    hint="Média de centipawns perdidos por lance do jogador."
                  />
                  <StatRow
                    label="Erros do jogador"
                    value={`${stats.analysis.errors.inaccuracy} imp. · ${stats.analysis.errors.mistake} err. · ${stats.analysis.errors.blunder} grav.`}
                    hint={`Erros decisivos: ${stats.analysis.errors.decisiveBlunder}.`}
                  />
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-sage-500">
                      <tr>
                        <th className="pb-2 font-semibold">Fase</th>
                        <th className="pb-2 text-right font-semibold">Lances</th>
                        <th className="pb-2 text-right font-semibold">Precisão</th>
                        <th className="pb-2 text-right font-semibold">Perda média</th>
                      </tr>
                    </thead>
                    <tbody className="text-sand-100">
                      {stats.analysis.byPhase.map((row) => (
                        <tr key={row.phase} className="border-t border-ink-800">
                          <td className="py-2">{PHASE_LABELS[row.phase]}</td>
                          <td className="py-2 text-right font-mono">{row.moves}</td>
                          <td className="py-2 text-right font-mono">{pct(row.accuracy)}</td>
                          <td className="py-2 text-right font-mono">{row.averageCpLoss === null ? '—' : `${num(row.averageCpLoss)} cp`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="card p-4 animate-rise">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow">Treino</p>
              <Link to="/training" className="text-xs font-semibold text-amber-300 hover:text-amber-200">
                Ir para o treino →
              </Link>
            </div>
            {stats.training.attempts === 0 ? (
              <p className="mt-2 text-sm text-sage-400">
                Nenhuma tentativa de exercício registrada ainda. Resolva exercícios em Treinar para
                ver acertos, tempo e temas.
              </p>
            ) : (
              <>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <StatRow
                    label="Tentativas"
                    value={`${stats.training.attempts}`}
                    hint={`${stats.training.correct} acertos · ${stats.training.wrong} erros ou desistências.`}
                  />
                  <StatRow
                    label="Acerto"
                    value={pct(stats.training.accuracy)}
                    hint="Acertos divididos por tentativas registradas."
                  />
                  <StatRow
                    label="Tempo médio"
                    value={
                      stats.training.averageTimeMs === null
                        ? '—'
                        : `${(stats.training.averageTimeMs / 1000).toFixed(1)} s`
                    }
                    hint="Tempo médio até responder (quando informado)."
                  />
                  <StatRow
                    label="Dias ativos"
                    value={`${stats.training.activeDays}`}
                    hint={`Sequência atual: ${stats.training.currentStreakDays} dia(s) seguidos.`}
                  />
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-sage-500">
                      <tr>
                        <th className="pb-2 font-semibold">Tema</th>
                        <th className="pb-2 text-right font-semibold">Tentativas</th>
                        <th className="pb-2 text-right font-semibold">Acertos</th>
                        <th className="pb-2 text-right font-semibold">Acerto</th>
                      </tr>
                    </thead>
                    <tbody className="text-sand-100">
                      {stats.training.byCategory.map((row) => (
                        <tr key={row.category} className="border-t border-ink-800">
                          <td className="py-2">{row.label}</td>
                          <td className="py-2 text-right font-mono">{row.attempts}</td>
                          <td className="py-2 text-right font-mono">{row.correct}</td>
                          <td className="py-2 text-right font-mono">{pct(row.accuracy)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] animate-rise">
            <div className="card p-4">
              <p className="eyebrow">Atividade nas últimas 8 semanas</p>
              <p className="mt-1 text-[11px] text-sage-500">
                Blocos de 7 dias, do mais antigo (esquerda) ao atual (direita).
              </p>
              <div className="mt-3 flex items-end gap-2">
                {stats.activity.map((week) => {
                  const total = week.games + week.analyses + week.trainingAttempts;
                  const height = Math.round((total / maxActivity) * 84);
                  return (
                    <div key={week.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                      <span className="font-mono text-[10px] text-sage-400">{total}</span>
                      <div className="flex h-[84px] w-full items-end justify-center">
                        <div
                          className="w-full max-w-[26px] rounded-t bg-amber-500/70"
                          style={{ height: `${Math.max(total > 0 ? 4 : 0, height)}px` }}
                          title={`Partidas: ${week.games}, análises: ${week.analyses}, treinos: ${week.trainingAttempts}`}
                        />
                      </div>
                      <span className="text-[10px] text-sage-500">
                        {new Date(week.weekStart).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card p-4">
              <p className="eyebrow">Últimas partidas finalizadas</p>
              {stats.timeline.length === 0 ? (
                <p className="mt-2 text-sm text-sage-400">Nenhuma partida finalizada ainda.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {stats.timeline.map((game) => (
                    <li
                      key={game.gameId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-sand-100">{game.title}</p>
                        <p className="text-[10px] text-sage-500">
                          {when(game.playedAt)} · {colorLabel(game.playerColor)} · {game.moveCount} lances
                          {game.hasAnalysis && game.playerAccuracy !== null
                            ? ` · precisão ${game.playerAccuracy.toFixed(1)}`
                            : ' · sem análise'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            game.resultForPlayer === 'win'
                              ? 'border-moss-500/50 bg-moss-500/10 text-moss-300'
                              : game.resultForPlayer === 'loss'
                                ? 'border-rust-500/40 bg-rust-500/10 text-rust-400'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {game.resultForPlayer ? RESULT_LABELS[game.resultForPlayer] : '—'}
                        </span>
                        <Link to={`/analysis/${game.gameId}`} className="text-[11px] font-semibold text-amber-300 hover:text-amber-200">
                          Abrir
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <p className="text-[11px] leading-relaxed text-sage-500">
            Limitações: a precisão usa a análise concluída mais recente de cada partida; a linha do
            tempo mostra só partidas finalizadas; o rating interno herda a calibração parcial dos
            bots e não é Elo oficial; amostras pequenas aparecem com confiança baixa. Conquistas
            ainda não foram implementadas. Gerado em {when(stats.generatedAt)}.
          </p>
        </>
      )}
    </div>
  );
}
