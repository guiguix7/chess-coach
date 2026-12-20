import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  type PlanActivityStatus,
  type RadarEntry,
  type StatsInsights,
  type TrainingCategory,
  type WeeklyPlan,
} from '../../lib/api';

type Preset = '7d' | '30d' | '90d' | '180d' | '365d' | 'all' | 'custom';

interface PeriodState {
  preset: Preset;
  from: string;
  to: string;
}

const PRESETS: { id: Preset; label: string; days: number | null }[] = [
  { id: '7d', label: '7 dias', days: 7 },
  { id: '30d', label: '30 dias', days: 30 },
  { id: '90d', label: '90 dias', days: 90 },
  { id: '180d', label: '6 meses', days: 180 },
  { id: '365d', label: '1 ano', days: 365 },
  { id: 'all', label: 'Todo o histórico', days: null },
];

const ALL_TIME_FROM = '1970-01-01T00:00:00.000Z';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function periodForPreset(preset: Preset): PeriodState {
  const now = new Date();
  if (preset === 'all') return { preset, from: ALL_TIME_FROM, to: now.toISOString() };
  if (preset === 'custom') return { preset, from: '', to: '' };
  const days = PRESETS.find((item) => item.id === preset)?.days ?? 90;
  return {
    preset,
    from: new Date(now.getTime() - days * 86_400_000).toISOString(),
    to: now.toISOString(),
  };
}

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${value.toFixed(1).replace('.', ',')}%`;
}

function roundLabel(value: number): string {
  return Math.round(value).toString();
}

function formatDate(value: string): string {
  // Datas YYYY-MM-DD são civis (sem fuso): interpretar ao meio-dia evita voltar um dia em UTC-3.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(date);
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR');
}

function confidenceLabel(confidence: 'alta' | 'media' | 'baixa'): string {
  return confidence === 'alta' ? 'confiança alta' : confidence === 'media' ? 'confiança média' : 'confiança baixa';
}

function confidenceClass(confidence: 'alta' | 'media' | 'baixa'): string {
  return confidence === 'alta'
    ? 'border-moss-500/40 bg-moss-500/10 text-moss-400'
    : confidence === 'media'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
      : 'border-rust-500/40 bg-rust-500/10 text-rust-400';
}

const ACTIVITY_LABELS: Record<WeeklyPlan['activities'][number]['kind'], string> = {
  puzzles: 'Exercícios',
  lesson: 'Estudo',
  review: 'Revisão',
  game: 'Partida',
};

const CATEGORY_NAMES: Record<TrainingCategory, string> = {
  'mate-em-1': 'Mate em 1',
  'mate-em-2': 'Mate em 2',
  garfo: 'Garfo',
  cravada: 'Cravada',
  espeto: 'Espeto',
  'ataque-descoberto': 'Ataque descoberto',
  desvio: 'Desvio',
  sacrificio: 'Sacrifício',
  atracao: 'Atração',
  sobrecarga: 'Sobrecarga',
  'eliminacao-defesa': 'Eliminação da defesa',
  defensivas: 'Táticas defensivas',
  'redes-mate': 'Redes de mate',
  'xeques-descobertos': 'Xeques descobertos',
  final: 'Final',
  'erro-proprio': 'Erro próprio',
};

function Empty({ children }: { children: string }) {
  return (
    <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-ink-600 bg-ink-900/40 p-4 text-center text-xs leading-relaxed text-sage-400">
      {children}
    </div>
  );
}

function RatingChart({ insights }: { insights: StatsInsights }) {
  const points = insights.trends.ratingHistory;
  if (points.length === 0) return <Empty>Sem partidas finalizadas neste período para traçar a evolução do rating.</Empty>;
  const width = 560;
  const height = 170;
  const padX = 34;
  const padY = 18;
  const ratings = points.map((point) => point.rating);
  const min = Math.min(...ratings, insights.rating.current?.rating ?? ratings[0]!) - 25;
  const max = Math.max(...ratings, insights.rating.current?.rating ?? ratings[0]!) + 25;
  const xFor = (index: number) => padX + (points.length === 1 ? (width - 2 * padX) / 2 : (index / (points.length - 1)) * (width - 2 * padX));
  const yFor = (rating: number) => padY + (1 - (rating - min) / Math.max(1, max - min)) * (height - 2 * padY);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xFor(index).toFixed(1)} ${yFor(point.rating).toFixed(1)}`).join(' ');
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const area = `${line} L ${xFor(points.length - 1).toFixed(1)} ${height - padY} L ${xFor(0).toFixed(1)} ${height - padY} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Evolução do rating interno ChessCoach ao longo do período. Pontos têm tooltip com data e resultado.">
      <title>Rating interno ChessCoach (Glicko-2), não é Elo oficial</title>
      {[0, 0.5, 1].map((ratio) => {
        const y = padY + ratio * (height - 2 * padY);
        const value = max - ratio * (max - min);
        return (
          <g key={ratio}>
            <line x1={padX} x2={width - padX} y1={y} y2={y} stroke="rgb(48 58 50 / 0.55)" strokeDasharray="3 5" />
            <text x={padX - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{Math.round(value)}</text>
          </g>
        );
      })}
      <path d={area} fill="rgb(214 164 86 / 0.12)" />
      <path d={line} fill="none" stroke="var(--color-amber-400)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => (
        <g key={`${point.gameId}-${index}`} className="transition-opacity hover:opacity-80">
          <circle cx={xFor(index)} cy={yFor(point.rating)} r="4" fill="var(--color-sand-50)" stroke="var(--color-amber-500)" strokeWidth="2">
            <title>{`${formatDateTime(point.playedAt)} · ${point.resultForPlayer === 'win' ? 'vitória' : point.resultForPlayer === 'loss' ? 'derrota' : 'empate'} vs. ${point.opponentLabel} · rating ${point.rating} (RD ${point.rd}, Δ ${point.delta >= 0 ? '+' : ''}${point.delta})`}</title>
          </circle>
        </g>
      ))}
      <text x={xFor(0)} y={height - 4} textAnchor="start" fontSize="9" fill="var(--color-sage-500)">{formatDate(first.playedAt)}</text>
      <text x={xFor(points.length - 1)} y={height - 4} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{formatDate(last.playedAt)}</text>
    </svg>
  );
}

function TrainingRatingChart({ insights }: { insights: StatsInsights }) {
  const points = insights.trainingRating.history;
  if (points.length === 0) return <Empty>Sem tentativas de treino neste período para traçar a evolução do rating de treino.</Empty>;
  const width = 560;
  const height = 170;
  const padX = 36;
  const padY = 18;
  const ratings = points.map((point) => point.rating);
  const rawMin = Math.min(...ratings);
  const rawMax = Math.max(...ratings);
  const padding = Math.max(25, Math.round((rawMax - rawMin) * 0.15));
  const min = rawMin - padding;
  const max = rawMax + padding;
  const xFor = (index: number) => padX + (points.length === 1 ? (width - 2 * padX) / 2 : (index / (points.length - 1)) * (width - 2 * padX));
  const yFor = (rating: number) => padY + (1 - (rating - min) / Math.max(1, max - min)) * (height - 2 * padY);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xFor(index).toFixed(1)} ${yFor(point.rating).toFixed(1)}`).join(' ');
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const area = `${line} L ${xFor(points.length - 1).toFixed(1)} ${height - padY} L ${xFor(0).toFixed(1)} ${height - padY} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Evolução do rating interno de treinamento ao longo do período. Pontos têm tooltip com data, categoria e acerto.">
      <title>Rating interno de treinamento (Glicko-2), separado do rating de partidas</title>
      {[0, 0.5, 1].map((ratio) => {
        const y = padY + ratio * (height - 2 * padY);
        const value = max - ratio * (max - min);
        return (
          <g key={ratio}>
            <line x1={padX} x2={width - padX} y1={y} y2={y} stroke="rgb(48 58 50 / 0.55)" strokeDasharray="3 5" />
            <text x={padX - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{Math.round(value)}</text>
          </g>
        );
      })}
      <path d={area} fill="rgb(103 145 106 / 0.12)" />
      <path d={line} fill="none" stroke="var(--color-moss-400)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => (
        <circle
          key={`${point.at}-${index}`}
          cx={xFor(index)}
          cy={yFor(point.rating)}
          r="4"
          fill="var(--color-sand-50)"
          stroke={point.correct ? 'var(--color-moss-400)' : 'var(--color-rust-400)'}
          strokeWidth="2"
        >
          <title>{`${formatDateTime(point.at)} · ${CATEGORY_NAMES[point.category]} (dificuldade ${point.difficulty}) · ${point.correct ? 'acerto' : 'erro'} · rating ${point.rating} (RD ${point.rd}, Δ ${point.delta >= 0 ? '+' : ''}${point.delta})`}</title>
        </circle>
      ))}
      <text x={xFor(0)} y={height - 4} textAnchor="start" fontSize="9" fill="var(--color-sage-500)">{formatDate(first.at)}</text>
      <text x={xFor(points.length - 1)} y={height - 4} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{formatDate(last.at)}</text>
    </svg>
  );
}

function ResultsChart({ insights }: { insights: StatsInsights }) {
  const games = insights.trends.ratingHistory;
  if (games.length === 0) return <Empty>Sem partidas finalizadas neste período para mostrar a evolução de vitórias, empates e derrotas.</Empty>;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  const series = games.map((game) => {
    if (game.resultForPlayer === 'win') wins += 1;
    else if (game.resultForPlayer === 'draw') draws += 1;
    else losses += 1;
    return { wins, draws, losses };
  });
  const width = 560;
  const height = 150;
  const padX = 30;
  const padTop = 12;
  const padBottom = 26;
  const plotHeight = height - padTop - padBottom;
  const max = Math.max(1, wins + draws + losses);
  const xFor = (index: number) => padX + (games.length === 1 ? (width - 2 * padX) / 2 : (index / (games.length - 1)) * (width - 2 * padX));
  const yFor = (value: number) => padTop + (1 - value / max) * plotHeight;
  const pathFor = (key: 'wins' | 'draws' | 'losses') =>
    series.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xFor(index).toFixed(1)} ${yFor(point[key]).toFixed(1)}`).join(' ');
  const lines: { key: 'wins' | 'draws' | 'losses'; color: string; label: string }[] = [
    { key: 'wins', color: 'var(--color-moss-400)', label: 'Vitórias' },
    { key: 'draws', color: 'var(--color-amber-400)', label: 'Empates' },
    { key: 'losses', color: 'var(--color-rust-400)', label: 'Derrotas' },
  ];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" role="img" aria-label="Evolução acumulada de vitórias, empates e derrotas ao longo das partidas finalizadas no período.">
      {[0, 0.5, 1].map((ratio) => {
        const y = padTop + ratio * plotHeight;
        return (
          <g key={ratio}>
            <line x1={padX} x2={width - padX} y1={y} y2={y} stroke="rgb(48 58 50 / 0.55)" strokeDasharray="3 5" />
            <text x={padX - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{Math.round(max * (1 - ratio))}</text>
          </g>
        );
      })}
      {lines.map((line) => (
        <path key={line.key} d={pathFor(line.key)} fill="none" stroke={line.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      ))}
      {games.map((game, index) => {
        const point = series[index]!;
        const resultLabel = game.resultForPlayer === 'win' ? 'vitória' : game.resultForPlayer === 'draw' ? 'empate' : 'derrota';
        const tooltip = `${formatDateTime(game.playedAt)} · ${resultLabel} vs. ${game.opponentLabel} · acumulado: ${point.wins} V, ${point.draws} E, ${point.losses} D`;
        return (
          <g key={`${game.gameId}-${index}`}>
            {lines.map((line) => (
              <circle key={line.key} cx={xFor(index)} cy={yFor(point[line.key])} r="3" fill={line.color}>
                <title>{`${line.label} · ${tooltip}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
      <text x={xFor(0)} y={height - 4} textAnchor="start" fontSize="9" fill="var(--color-sage-500)">{formatDate(games[0]!.playedAt)}</text>
      <text x={xFor(games.length - 1)} y={height - 4} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{formatDate(games[games.length - 1]!.playedAt)}</text>
    </svg>
  );
}

function AccuracyChart({ insights }: { insights: StatsInsights }) {
  const games = insights.trends.accuracyByGame;
  if (games.length === 0) return <Empty>Sem partidas analisadas neste período.</Empty>;
  const width = 560;
  const height = 150;
  const padX = 30;
  const padTop = 12;
  const padBottom = 28;
  const plotHeight = height - padTop - padBottom;
  const slot = (width - 2 * padX) / games.length;
  const barWidth = Math.max(6, Math.min(34, slot * 0.6));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" role="img" aria-label="Precisão por partida no período. Barras mostram o valor e tooltip com resultado.">
      {[0, 50, 100].map((value) => {
        const y = padTop + (1 - value / 100) * plotHeight;
        return (
          <g key={value}>
            <line x1={padX} x2={width - padX} y1={y} y2={y} stroke="rgb(48 58 50 / 0.55)" strokeDasharray="3 5" />
            <text x={padX - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{value}%</text>
          </g>
        );
      })}
      {games.map((game, index) => {
        const x = padX + index * slot + (slot - barWidth) / 2;
        const h = (Math.max(0, Math.min(100, game.accuracy)) / 100) * plotHeight;
        const y = padTop + plotHeight - h;
        return (
          <g key={game.gameId} className="transition-opacity hover:opacity-80">
            <rect x={x} y={y} width={barWidth} height={h} rx="3" fill={game.resultForPlayer === 'win' ? 'var(--color-moss-400)' : game.resultForPlayer === 'loss' ? 'var(--color-rust-400)' : 'var(--color-amber-400)'}>
              <title>{`${formatDateTime(game.playedAt)} · ${game.title} · ${game.resultForPlayer === 'win' ? 'vitória' : game.resultForPlayer === 'loss' ? 'derrota' : 'empate'} · precisão ${pct(game.accuracy)}`}</title>
            </rect>
            <text x={x + barWidth / 2} y={y - 3} textAnchor="middle" fontSize="8" fill="var(--color-sage-300)">{roundLabel(game.accuracy)}</text>
          </g>
        );
      })}
      <text x={padX} y={height - 4} fontSize="9" fill="var(--color-sage-500)">{formatDate(games[0]!.playedAt)}</text>
      <text x={width - padX} y={height - 4} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{formatDate(games[games.length - 1]!.playedAt)}</text>
    </svg>
  );
}

function RadarChart({ entries }: { entries: RadarEntry[] }) {
  const size = 280;
  const center = size / 2;
  const radius = 96;
  const angleFor = (index: number) => (Math.PI * 2 * index) / entries.length - Math.PI / 2;
  const pointFor = (index: number, value: number) => ({
    x: center + Math.cos(angleFor(index)) * radius * (value / 100),
    y: center + Math.sin(angleFor(index)) * radius * (value / 100),
  });
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto h-72 w-full max-w-sm" role="img" aria-label={`Radar de habilidades em ${entries.length} dimensões. Valores ausentes aparecem no centro e estão listados como amostra insuficiente.`}>
      {[0.25, 0.5, 0.75, 1].map((ratio) => {
        const pts = entries
          .map((_, index) => {
            const x = center + Math.cos(angleFor(index)) * radius * ratio;
            const y = center + Math.sin(angleFor(index)) * radius * ratio;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ');
        return <polygon key={ratio} points={pts} fill="none" stroke="rgb(48 58 50 / 0.65)" strokeWidth="1" />;
      })}
      {entries.map((entry, index) => {
        const outer = pointFor(index, 100);
        return <line key={entry.dimension} x1={center} y1={center} x2={outer.x} y2={outer.y} stroke="rgb(48 58 50 / 0.55)" />;
      })}
      {(() => {
        const available = entries.filter((entry) => entry.value !== null).length;
        if (available < 3) return null;
        const pts = entries.map((entry, index) => {
          const p = pointFor(index, entry.value ?? 0);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        });
        return <polygon points={pts.join(' ')} fill="rgb(214 164 86 / 0.18)" stroke="var(--color-amber-400)" strokeWidth="2" />;
      })()}
      {entries.map((entry, index) => {
        const p = pointFor(index, entry.value ?? 0);
        const labelPos = pointFor(index, 122);
        const anchor = Math.abs(labelPos.x - center) < 14 ? 'middle' : labelPos.x > center ? 'start' : 'end';
        return (
          <g key={entry.dimension}>
            <circle cx={p.x} cy={p.y} r={entry.value === null ? 3 : 4} fill={entry.value === null ? 'var(--color-ink-700)' : 'var(--color-sand-50)'} stroke="var(--color-amber-500)" strokeWidth="1.5">
              <title>{`${entry.label}: ${pct(entry.value)} · ${entry.observations} observações · ${confidenceLabel(entry.confidence)}. ${entry.weakness}`}</title>
            </circle>
            <text x={labelPos.x} y={labelPos.y + 3} textAnchor={anchor} fontSize="9" fontWeight="600" fill="var(--color-sand-200)">
              {entry.label} {entry.value === null ? '—' : Math.round(entry.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function PhaseErrorsChart({ insights }: { insights: StatsInsights }) {
  const rows = insights.trends.errorsByPhase;
  const max = Math.max(1, ...rows.map((row) => row.inaccuracy + row.mistake + row.blunder + row.decisiveBlunder));
  const labels: Record<string, string> = { opening: 'Abertura', middlegame: 'Meio-jogo', endgame: 'Final' };
  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const total = row.inaccuracy + row.mistake + row.blunder + row.decisiveBlunder;
        const width = (value: number) => `${(value / max) * 100}%`;
        return (
          <div key={row.phase}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-sand-100">{labels[row.phase]}</span>
              <span className="text-sage-400">{row.moves} lances · precisão {pct(row.accuracy)}</span>
            </div>
            <div className="mt-1 flex h-3 overflow-hidden rounded-full bg-ink-800" title={`${labels[row.phase]}: ${row.inaccuracy} imprecisões, ${row.mistake} erros, ${row.blunder} erros graves, ${row.decisiveBlunder} decisivamente perdedores`}>
              {row.inaccuracy > 0 && <span style={{ width: width(row.inaccuracy) }} className="bg-amber-400" />}
              {row.mistake > 0 && <span style={{ width: width(row.mistake) }} className="bg-rust-400" />}
              {row.blunder > 0 && <span style={{ width: width(row.blunder) }} className="bg-rust-500" />}
              {row.decisiveBlunder > 0 && <span style={{ width: width(row.decisiveBlunder) }} className="bg-ink-600" />}
            </div>
            <p className="mt-1 text-[10px] text-sage-500">
              {total === 0 ? 'Nenhum erro relevante nesta fase.' : `${row.inaccuracy} imprecisões · ${row.mistake} erros · ${row.blunder} erros graves · ${row.decisiveBlunder} decisivamente perdedores`}
            </p>
          </div>
        );
      })}
      <p className="text-[10px] text-sage-500">Legenda: dourado = imprecisão; terracota = erro; terracota forte = erro grave; escuro = decisivamente perdedor.</p>
    </div>
  );
}

function TrainingChart({ insights }: { insights: StatsInsights }) {
  const weeks = insights.trends.trainingByWeek;
  if (weeks.length === 0) return <Empty>Sem tentativas de treino neste período.</Empty>;
  const width = 560;
  const height = 150;
  const padX = 30;
  const padTop = 14;
  const padBottom = 26;
  const plotHeight = height - padTop - padBottom;
  const max = Math.max(1, ...weeks.map((week) => week.attempts));
  const slot = (width - 2 * padX) / weeks.length;
  const barWidth = Math.max(8, Math.min(30, slot * 0.55));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" role="img" aria-label="Tentativas de treino por semana no período.">
      {[0, 0.5, 1].map((ratio) => {
        const y = padTop + ratio * plotHeight;
        return <line key={ratio} x1={padX} x2={width - padX} y1={y} y2={y} stroke="rgb(48 58 50 / 0.55)" strokeDasharray="3 5" />;
      })}
      {weeks.map((week, index) => {
        const x = padX + index * slot + (slot - barWidth) / 2;
        const correctHeight = (week.correct / max) * plotHeight;
        const totalHeight = (week.attempts / max) * plotHeight;
        const yBase = padTop + plotHeight;
        return (
          <g key={week.weekStart}>
            <rect x={x} y={yBase - totalHeight} width={barWidth} height={totalHeight} rx="2" fill="var(--color-ink-600)">
              <title>{`Semana de ${formatDate(week.weekStart)}: ${week.attempts} tentativas, ${week.correct} acertos (${pct(week.accuracy)}), ${(week.timeMs / 1000).toFixed(0)} s de treino`}</title>
            </rect>
            <rect x={x} y={yBase - correctHeight} width={barWidth} height={correctHeight} rx="2" fill="var(--color-moss-400)" />
            <text x={x + barWidth / 2} y={yBase - totalHeight - 3} textAnchor="middle" fontSize="8" fill="var(--color-sage-300)">{week.attempts}</text>
          </g>
        );
      })}
      <text x={padX} y={height - 4} fontSize="9" fill="var(--color-sage-500)">{formatDate(weeks[0]!.weekStart)}</text>
      <text x={width - padX} y={height - 4} textAnchor="end" fontSize="9" fill="var(--color-sage-500)">{formatDate(weeks[weeks.length - 1]!.weekStart)}</text>
    </svg>
  );
}

export function InsightsPanel() {
  const [period, setPeriod] = useState<PeriodState>(() => periodForPreset('90d'));
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [insights, setInsights] = useState<StatsInsights | null>(null);
  const [plan, setPlan] = useState<WeeklyPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [planLoading, setPlanLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [updatingActivity, setUpdatingActivity] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  const loadInsights = useCallback(async (current: PeriodState) => {
    setLoading(true);
    setError(null);
    try {
      const params =
        current.preset === 'custom'
          ? { from: current.from || ALL_TIME_FROM, to: current.to || new Date().toISOString() }
          : { from: current.from, to: current.to };
      setInsights(await api.statsInsights(params));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPlan = useCallback(async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      setPlan(await api.statsPlan());
    } catch (caught) {
      setPlanError(messageOf(caught));
    } finally {
      setPlanLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInsights(period);
  }, [period, loadInsights]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  const choosePreset = (preset: Preset) => {
    if (preset === 'custom') {
      setPeriod((current) => ({ preset: 'custom', from: current.from, to: current.to }));
      return;
    }
    setPeriod(periodForPreset(preset));
  };

  const applyCustom = () => {
    if (!customStart || !customEnd) {
      setError('Escolha as duas datas do intervalo personalizado.');
      return;
    }
    const from = new Date(`${customStart}T00:00:00`).toISOString();
    const to = new Date(`${customEnd}T23:59:59.999`).toISOString();
    if (new Date(from).getTime() > new Date(to).getTime()) {
      setError('A data inicial deve ser anterior à data final.');
      return;
    }
    setPeriod({ preset: 'custom', from, to });
  };

  const updateActivity = async (activityId: string, status: PlanActivityStatus) => {
    setUpdatingActivity(activityId);
    setPlanError(null);
    try {
      setPlan(await api.updatePlanActivity(activityId, status));
    } catch (caught) {
      setPlanError(messageOf(caught));
    } finally {
      setUpdatingActivity(null);
    }
  };

  const regeneratePlan = async () => {
    setRegenerating(true);
    setPlanError(null);
    try {
      setPlan(await api.regenerateStatsPlan());
    } catch (caught) {
      setPlanError(messageOf(caught));
    } finally {
      setRegenerating(false);
    }
  };

  const rating = insights?.rating.current ?? null;
  const trainingRating = insights?.trainingRating.current ?? null;
  const styleTraits = insights?.style.traits ?? [];
  const hasMoves = (insights?.sample.playerMoves ?? 0) > 0;
  const doneActivities = useMemo(
    () => (plan?.activities ?? []).filter((activity) => activity.status === 'done').length,
    [plan],
  );

  return (
    <section aria-label="Inteligência de evolução (Fase 5)" className="space-y-6">
      <div className="card p-4 sm:p-5 animate-rise">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Fase 5 · Inteligência de evolução</p>
            <h2 className="display mt-1 text-2xl text-sand-50">Rating, habilidades e plano de estudo</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-sage-400">
              Indicadores calculados a partir de partidas, análises do Stockfish e tentativas de treino.
              Ratings são internos do ChessCoach (Glicko-2), não Elo oficial; amostras pequenas aparecem com confiança baixa.
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => void loadInsights(period)} disabled={loading}>
            {loading ? 'Atualizando…' : 'Atualizar painel'}
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filtro de período">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={period.preset === preset.id}
              onClick={() => choosePreset(preset.id)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                period.preset === preset.id
                  ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                  : 'border-ink-600 bg-ink-800 text-sage-300 hover:border-sage-500'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={period.preset === 'custom'}
            onClick={() => choosePreset('custom')}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              period.preset === 'custom'
                ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                : 'border-ink-600 bg-ink-800 text-sage-300 hover:border-sage-500'
            }`}
          >
            Personalizado
          </button>
        </div>
        {period.preset === 'custom' && (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-[11px] font-semibold text-sage-400">
              De
              <input type="date" className="field mt-1 font-sans text-xs" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
            </label>
            <label className="text-[11px] font-semibold text-sage-400">
              Até
              <input type="date" className="field mt-1 font-sans text-xs" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
            </label>
            <button type="button" className="btn btn-primary" onClick={applyCustom}>Aplicar intervalo</button>
          </div>
        )}
        {insights && (
          <p className="mt-3 text-[11px] text-sage-500">
            Período efetivo: {formatDateTime(insights.period.from)} até {formatDateTime(insights.period.to)} · {insights.sample.games} partidas · {insights.sample.analyzedGames} analisadas · {insights.sample.playerMoves} lances seus · {insights.sample.puzzleAttempts} tentativas de treino.
          </p>
        )}
        {error && (
          <p className="mt-3 rounded-lg border border-rust-500/40 bg-rust-500/10 p-2.5 text-xs text-rust-400" role="alert">
            {error}
          </p>
        )}
      </div>

      {loading && !insights && <p className="text-sm text-sage-400">Calculando indicadores reais…</p>}

      {insights && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <article className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="eyebrow">Rating interno · partidas</p>
                  <p className="display mt-1 text-3xl text-sand-50">
                    {rating ? Math.round(rating.rating) : '—'}
                  </p>
                </div>
                {rating && (
                  <span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${confidenceClass(rating.confidence)}`}>
                    {confidenceLabel(rating.confidence)}
                  </span>
                )}
              </div>
              {rating ? (
                <>
                  <p className="mt-1 text-xs text-sage-300">
                    RD {rating.rd.toFixed(1)} · intervalo 95% {Math.round(rating.interval.low)}–{Math.round(rating.interval.high)} · {rating.games} {rating.games === 1 ? 'partida finalizada' : 'partidas finalizadas'}
                  </p>
                  {rating.provisional && (
                    <p className="mt-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] leading-relaxed text-amber-300">
                      Rating provisório: ainda são poucas partidas ou a incerteza é alta. Considere o intervalo, não só o número.
                    </p>
                  )}
                </>
              ) : (
                <Empty>Jogue e finalize partidas contra o Stockfish para estimar seu rating interno.</Empty>
              )}
              <div className="mt-3">
                <RatingChart insights={insights} />
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-sage-500">{insights.rating.disclaimer}</p>
            </article>

            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Rating interno · treinamento</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <p className="display text-3xl text-sand-50">{trainingRating ? Math.round(trainingRating.rating) : '—'}</p>
                {trainingRating && (
                  <span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${confidenceClass(trainingRating.confidence)}`}>
                    {confidenceLabel(trainingRating.confidence)}
                  </span>
                )}
              </div>
              {trainingRating ? (
                <p className="mt-1 text-xs text-sage-300">
                  RD {trainingRating.rd.toFixed(1)} · {trainingRating.attempts} tentativas · intervalo 95% {Math.round(trainingRating.interval.low)}–{Math.round(trainingRating.interval.high)}
                  {trainingRating.provisional ? ' · provisório' : ''}
                </p>
              ) : (
                <Empty>Resolva exercícios de treino para estimar o rating interno de treinamento.</Empty>
              )}
              <div className="mt-3">
                <TrainingRatingChart insights={insights} />
              </div>
              <p className="mt-3 text-[10px] leading-relaxed text-sage-500">{insights.trainingRating.disclaimer}</p>
              <div className="mt-4 rounded-xl border border-ink-700 bg-ink-900/50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-sage-500">Como ler</p>
                <p className="mt-1 text-xs leading-relaxed text-sage-400">
                  O rating de partidas usa os resultados contra os níveis dos bots como adversários; o de treinamento usa a dificuldade dos exercícios.
                  Ambos são estimativas com incerteza (RD), não classificações oficiais.
                </p>
              </div>
            </article>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Radar de habilidades</p>
              <h3 className="display mt-1 text-xl text-sand-50">Precisão por dimensão</h3>
              <RadarChart entries={insights.radar} />
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {insights.radar.map((entry) => (
                  <div key={entry.dimension} className="rounded-xl border border-ink-700 bg-ink-900/50 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-sand-100">{entry.label}</p>
                      <span className="font-mono text-xs text-amber-300">{pct(entry.value)}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-sage-500">
                      {entry.observations} obs. · {confidenceLabel(entry.confidence)}
                      {entry.delta !== null ? ` · ${entry.delta >= 0 ? '+' : ''}${entry.delta.toFixed(1)} vs. período anterior` : ''}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-sage-400">{entry.weakness}</p>
                    <p className="mt-1 text-[10px] leading-relaxed text-sage-500">{entry.method}</p>
                  </div>
                ))}
              </div>
            </article>

            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Diagnóstico de estilo</p>
              <h3 className="display mt-1 text-xl text-sand-50">Tendências observadas</h3>
              {!hasMoves && <div className="mt-3"><Empty>Ainda não há lances analisados no período para descrever tendências.</Empty></div>}
              <div className="mt-3 space-y-3">
                {styleTraits.map((trait) => (
                  <div key={trait.id}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-sand-100">{trait.label}</span>
                      <span className="font-mono text-amber-300">{trait.value === null ? '—' : trait.unit === 'accuracy' ? pct(trait.value) : pct(trait.value)}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink-800">
                      <div className="h-full rounded-full bg-amber-500/80" style={{ width: `${Math.max(0, Math.min(100, trait.value ?? 0))}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-sage-300">{trait.interpretation}</p>
                    <p className="text-[10px] text-sage-500">{trait.evidence} · {confidenceLabel(trait.confidence)}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[10px] leading-relaxed text-sage-500">{insights.style.disclaimer}</p>
            </article>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Evolução da precisão</p>
              <h3 className="display mt-1 text-xl text-sand-50">Precisão por partida</h3>
              <AccuracyChart insights={insights} />
              <p className="mt-1 text-[10px] text-sage-500">Cada barra é a precisão do jogador na última análise concluída da partida. Verde = vitória, terracota = derrota, dourado = empate.</p>
            </article>
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Evolução dos resultados</p>
              <h3 className="display mt-1 text-xl text-sand-50">Vitórias, empates e derrotas</h3>
              <ResultsChart insights={insights} />
              <p className="mt-1 flex flex-wrap gap-3 text-[10px] text-sage-400">
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-moss-400" />Vitórias</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />Empates</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-rust-400" />Derrotas</span>
                <span className="text-sage-500">Acumulado por partida finalizada; passe o mouse nos pontos para ver o acumulado.</span>
              </p>
            </article>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Erros por fase</p>
              <h3 className="display mt-1 text-xl text-sand-50">Onde os erros aparecem</h3>
              <PhaseErrorsChart insights={insights} />
            </article>
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Treinamento por semana</p>
              <h3 className="display mt-1 text-xl text-sand-50">Tentativas e acertos</h3>
              <TrainingChart insights={insights} />
              <p className="mt-1 text-[10px] text-sage-500">Barra escura = tentativas; verde = acertos. Passe o mouse para ver tempo e taxa.</p>
            </article>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Treinamento por categoria</p>
              <h3 className="display mt-1 text-xl text-sand-50">Acertos por tipo de exercício</h3>
              {insights.trends.trainingByCategory.length === 0 ? (
                <div className="mt-3"><Empty>Nenhuma tentativa de treino registrada neste período.</Empty></div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[10px] uppercase tracking-wider text-sage-500">
                      <tr>
                        <th className="pb-2">Categoria</th>
                        <th className="pb-2 text-right">Tentativas</th>
                        <th className="pb-2 text-right">Acertos</th>
                        <th className="pb-2 text-right">Precisão</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-700">
                      {insights.trends.trainingByCategory.map((category) => (
                        <tr key={category.category}>
                          <td className="py-1.5 text-sand-100">{category.label}</td>
                          <td className="py-1.5 text-right font-mono text-sage-300">{category.attempts}</td>
                          <td className="py-1.5 text-right font-mono text-moss-400">{category.correct}</td>
                          <td className="py-1.5 text-right font-mono text-amber-300">{pct(category.accuracy)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
            <article className="card p-4 sm:p-5">
              <p className="eyebrow">Conquistas</p>
              <h3 className="display mt-1 text-xl text-sand-50">
                {insights.achievements.unlocked} de {insights.achievements.total} marcos alcançados
              </h3>
              <p className="mt-1 text-[11px] leading-relaxed text-sage-400">{insights.achievements.disclaimer}</p>
              {insights.achievements.unlocked === 0 && (
                <p className="mt-2 text-[11px] text-sage-500">Nenhum marco ainda: jogue, analise ou treine para começar. Não há progresso perdido por inatividade.</p>
              )}
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {insights.achievements.items.map((item) => {
                  const current = Math.min(item.progress, item.target);
                  return (
                    <div key={item.id} className={`rounded-xl border p-2.5 ${item.unlocked ? 'border-moss-500/40 bg-moss-500/[0.07]' : 'border-ink-700 bg-ink-900/50'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold leading-snug text-sand-100">{item.title}</p>
                        <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${item.unlocked ? 'border-moss-500/40 text-moss-400' : 'border-ink-600 text-sage-500'}`}>
                          {item.unlocked ? 'Alcançado' : `${current}/${item.target}`}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-sage-400">{item.description}</p>
                      <div
                        className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800"
                        role="progressbar"
                        aria-label={`${item.title}: ${current} de ${item.target}`}
                        aria-valuemin={0}
                        aria-valuemax={item.target}
                        aria-valuenow={current}
                      >
                        <div className={`h-full rounded-full ${item.unlocked ? 'bg-moss-400' : 'bg-amber-500/80'}`} style={{ width: `${(current / item.target) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          </div>

          <article className="card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Metas saudáveis da semana</p>
                <h3 className="display mt-1 text-xl text-sand-50">
                  Semana de {formatDate(insights.healthyGoals.weekStart)} a {formatDate(insights.healthyGoals.weekEnd)}
                </h3>
                <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-sage-400">{insights.healthyGoals.disclaimer}</p>
              </div>
              <span className="rounded-full border border-ink-600 px-2.5 py-1 text-[11px] text-sage-300">
                {insights.healthyGoals.items.filter((item) => item.done).length} de {insights.healthyGoals.items.length} metas atingidas
              </span>
            </div>
            {insights.healthyGoals.items.every((item) => item.progress === 0) && (
              <p className="mt-2 text-[11px] text-sage-500">Ainda sem dados nesta semana; as metas aparecem zeradas, sem cobrança ou penalidade.</p>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {insights.healthyGoals.items.map((goal) => {
                const current = Math.min(goal.progress, goal.target);
                return (
                  <div key={goal.id} className={`rounded-xl border p-3 ${goal.done ? 'border-moss-500/40 bg-moss-500/[0.07]' : 'border-ink-700 bg-ink-900/50'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold leading-snug text-sand-100">{goal.title}</p>
                      <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${goal.done ? 'border-moss-500/40 text-moss-400' : 'border-ink-600 text-sage-500'}`}>
                        {goal.done ? 'Atingida' : `${current}/${goal.target}`}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-sage-400">{goal.description}</p>
                    <div
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800"
                      role="progressbar"
                      aria-label={`${goal.title}: ${current} de ${goal.target}`}
                      aria-valuemin={0}
                      aria-valuemax={goal.target}
                      aria-valuenow={current}
                    >
                      <div className={`h-full rounded-full ${goal.done ? 'bg-moss-400' : 'bg-amber-500/80'}`} style={{ width: `${(current / goal.target) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </article>
        </>
      )}

      <article className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Plano de treinamento semanal</p>
            <h3 className="display mt-1 text-xl text-sand-50">
              {plan ? `Semana de ${formatDate(plan.weekStart)} a ${formatDate(plan.weekEnd)}` : 'Carregando plano…'}
            </h3>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-sage-400">
              Sugestões determinísticas baseadas nas habilidades mais fracas, erros por fase e acertos do treino. Marque o que concluiu ou pule o que não fizer sentido.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {plan && (
              <span className="rounded-full border border-ink-600 px-2.5 py-1 text-[11px] text-sage-300">
                {doneActivities} de {plan.activities.length} concluídas
              </span>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => void regeneratePlan()} disabled={regenerating || planLoading}>
              {regenerating ? 'Reorganizando…' : 'Reorganizar plano'}
            </button>
          </div>
        </div>
        {planError && (
          <p className="mt-3 rounded-lg border border-rust-500/40 bg-rust-500/10 p-2.5 text-xs text-rust-400" role="alert">{planError}</p>
        )}
        {planLoading && !plan && <p className="mt-3 text-sm text-sage-400">Carregando plano…</p>}
        {plan && (
          <>
            {plan.basis.weakestSkills.length > 0 && (
              <p className="mt-2 text-[11px] leading-relaxed text-sage-500">
                Base: {plan.basis.weakestSkills.map((skill) => `${skill.label} (${pct(skill.value)}, ${skill.observations} obs.)`).join(' · ')}
                {plan.basis.trainingCategoryNote ? ` · ${plan.basis.trainingCategoryNote}` : ''}
              </p>
            )}
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {plan.activities.map((activity) => (
                <div
                  key={activity.id}
                  className={`rounded-xl border p-3 ${
                    activity.status === 'done'
                      ? 'border-moss-500/40 bg-moss-500/[0.07]'
                      : activity.status === 'skipped'
                        ? 'border-ink-700 bg-ink-900/30 opacity-70'
                        : 'border-ink-700 bg-ink-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-sage-500">
                    <span>{activity.dayLabel} · {formatDate(activity.date)}</span>
                    <span className="rounded-full border border-ink-600 px-1.5 py-0.5 text-[9px] text-sage-300">{ACTIVITY_LABELS[activity.kind]}</span>
                  </div>
                  <h4 className="mt-1.5 text-sm font-semibold leading-snug text-sand-50">{activity.title}</h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-sage-400">{activity.description}</p>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-sage-500">{activity.durationMin} min · {activity.reason}</p>
                  {activity.category && (
                    <p className="mt-1 text-[10px] text-amber-300/80">Categoria sugerida: {activity.category}</p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                        activity.status === 'done'
                          ? 'border-moss-500/50 bg-moss-500/15 text-moss-400'
                          : 'border-ink-600 text-sage-300 hover:border-moss-500/50'
                      }`}
                      disabled={updatingActivity === activity.id}
                      onClick={() => void updateActivity(activity.id, activity.status === 'done' ? 'todo' : 'done')}
                    >
                      {activity.status === 'done' ? 'Concluída' : 'Concluir'}
                    </button>
                    <button
                      type="button"
                      className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                        activity.status === 'skipped'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : 'border-ink-600 text-sage-400 hover:border-amber-500/40'
                      }`}
                      disabled={updatingActivity === activity.id}
                      onClick={() => void updateActivity(activity.id, activity.status === 'skipped' ? 'todo' : 'skipped')}
                    >
                      {activity.status === 'skipped' ? 'Pulada' : 'Pular'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-sage-500">Plano gerado em {formatDateTime(plan.generatedAt)} · sem pontuação ou metas artificiais: o objetivo é constância e compreensão.</p>
          </>
        )}
      </article>
    </section>
  );
}
