import { AppError } from '../errors.js';
import type { AnalysisReport, MoveAnalysis } from './analysis.js';
import type { MoveClass, Side } from '../analysis/metrics.js';
import { evalNumberFor } from '../analysis/metrics.js';
import type { Db } from '../db.js';
import { ENGINE_LEVELS } from '../engine/stockfish.js';
import {
  confidenceForRd,
  glickoInterval,
  initialGlicko,
  updateGlicko2,
  type GlickoState,
} from '../analytics/glicko2.js';
import { buildHealthyGamification, type HealthyGamification } from './achievements.js';
import { CATEGORY_LABELS, type TrainingCategory } from '../training/puzzles.js';
import { listPuzzles, type PuzzleMeta } from './training.js';

export type Confidence = 'alta' | 'media' | 'baixa';
export type PeriodLabel = '7d' | '30d' | '90d' | '180d' | '365d' | 'all' | 'custom';

export interface InsightsQuery {
  from?: string;
  to?: string;
}

export interface PeriodRange {
  from: string;
  to: string;
  days: number;
}

export interface RatingPoint {
  gameId: string;
  playedAt: string;
  rating: number;
  rd: number;
  delta: number;
  interval: { low: number; high: number };
  resultForPlayer: 'win' | 'draw' | 'loss';
  opponentLabel: string;
  opponentRating: number;
  opponentCalibrated: boolean;
}

export interface InternalRating {
  scale: 'glicko2-internal';
  disclaimer: string;
  current: {
    rating: number;
    rd: number;
    interval: { low: number; high: number };
    games: number;
    confidence: Confidence;
    provisional: boolean;
  } | null;
  history: RatingPoint[];
}

export interface TrainingRatingPoint {
  at: string;
  rating: number;
  rd: number;
  delta: number;
  correct: boolean;
  category: TrainingCategory;
  difficulty: number;
}

export interface TrainingRating {
  scale: 'glicko2-internal';
  disclaimer: string;
  current: {
    rating: number;
    rd: number;
    interval: { low: number; high: number };
    attempts: number;
    confidence: Confidence;
    provisional: boolean;
  } | null;
  history: TrainingRatingPoint[];
}

export type RadarDimension =
  | 'tatica'
  | 'calculo'
  | 'abertura'
  | 'meioJogo'
  | 'final'
  | 'defesa'
  | 'ataque'
  | 'conversao'
  | 'gestaoTempo';

export interface RadarEntry {
  dimension: RadarDimension;
  label: string;
  period: { from: string; to: string };
  value: number | null;
  previous: number | null;
  delta: number | null;
  observations: number;
  games: number;
  confidence: Confidence;
  weakness: string;
  method: string;
}

export interface StyleTrait {
  id:
    | 'agressividade'
    | 'iniciativa'
    | 'defesa'
    | 'conversao'
    | 'ataquesPrematuros'
    | 'consistencia';
  label: string;
  value: number | null;
  unit: 'percent' | 'accuracy';
  observations: number;
  confidence: Confidence;
  interpretation: string;
  evidence: string;
}

export interface StyleDiagnosis {
  disclaimer: string;
  traits: StyleTrait[];
}

export interface PeriodErrorPhase {
  phase: 'opening' | 'middlegame' | 'endgame';
  moves: number;
  accuracy: number | null;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  decisiveBlunder: number;
}

export interface AccuracyByGamePoint {
  gameId: string;
  title: string;
  playedAt: string;
  resultForPlayer: 'win' | 'draw' | 'loss';
  accuracy: number;
  color: Side;
}

export interface TrainingWeekPoint {
  weekStart: string;
  attempts: number;
  correct: number;
  accuracy: number;
  timeMs: number;
}

export interface TrainingCategoryPoint {
  category: TrainingCategory;
  label: string;
  attempts: number;
  correct: number;
  accuracy: number;
  timeMs: number;
}

export interface Insights extends HealthyGamification {
  generatedAt: string;
  period: PeriodRange & { label: PeriodLabel };
  rating: InternalRating;
  trainingRating: TrainingRating;
  radar: RadarEntry[];
  style: StyleDiagnosis;
  trends: {
    ratingHistory: RatingPoint[];
    accuracyByGame: AccuracyByGamePoint[];
    errorsByPhase: PeriodErrorPhase[];
    trainingByWeek: TrainingWeekPoint[];
    trainingByCategory: TrainingCategoryPoint[];
  };
  sample: {
    games: number;
    analyzedGames: number;
    playerMoves: number;
    puzzleAttempts: number;
  };
}

export type PlanActivityStatus = 'todo' | 'done' | 'skipped';
export type PlanActivityKind = 'puzzles' | 'lesson' | 'review' | 'game';

export interface PlanActivity {
  id: string;
  dayIndex: number;
  dayLabel: string;
  date: string;
  kind: PlanActivityKind;
  title: string;
  description: string;
  category: TrainingCategory | null;
  durationMin: number;
  reason: string;
  status: PlanActivityStatus;
}

export interface WeeklyPlan {
  id: string;
  weekStart: string;
  weekEnd: string;
  generatedAt: string;
  basis: {
    gamesAnalyzed: number;
    weakestSkills: { dimension: RadarDimension; label: string; value: number | null; observations: number }[];
    worstPhase: string | null;
    trainingCategoryNote: string | null;
  };
  activities: PlanActivity[];
}

interface GameRow {
  id: string;
  created_at: string;
  updated_at: string;
  mode: string;
  player_color: Side;
  engine_level: number | null;
  white_name: string;
  black_name: string;
  result: string | null;
  move_count: number;
}

interface AnalyzedGame {
  game: GameRow;
  report: AnalysisReport;
}

interface MoveContext {
  gameId: string;
  playedAt: string;
  move: MoveAnalysis;
  evalBeforeMover: number;
  evalAfterMover: number;
}

interface WindowData {
  moves: MoveContext[];
  analyzedGames: AnalyzedGame[];
}

const DAY_MS = 86_400_000;
const ALL_TIME_FROM = '1970-01-01T00:00:00.000Z';
const PHASES: readonly ('opening' | 'middlegame' | 'endgame')[] = [
  'opening',
  'middlegame',
  'endgame',
];
const PHASE_LABELS: Record<'opening' | 'middlegame' | 'endgame', string> = {
  opening: 'Abertura',
  middlegame: 'Meio-jogo',
  endgame: 'Final',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function confidenceForSamples(count: number): Confidence {
  if (count >= 20) return 'alta';
  if (count >= 8) return 'media';
  return 'baixa';
}

function resultFor(game: GameRow): 'win' | 'draw' | 'loss' | null {
  if (!game.result || game.result === '*') return null;
  if (game.result === '1/2-1/2') return 'draw';
  return (game.result === '1-0' && game.player_color === 'w') ||
    (game.result === '0-1' && game.player_color === 'b')
    ? 'win'
    : 'loss';
}

function scoreNumber(result: 'win' | 'draw' | 'loss'): 0 | 0.5 | 1 {
  return result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
}

function isCalibrated(level: number | null): boolean {
  if (level === null) return false;
  return ENGINE_LEVELS.find((entry) => entry.elo === level)?.calibrated ?? false;
}

function opponentLabel(game: GameRow): string {
  if (game.mode !== 'vs-engine' || game.engine_level === null) return 'Adversário';
  return `Stockfish ${game.engine_level}`;
}

function gameTitle(game: GameRow): string {
  return `${game.white_name} vs. ${game.black_name}`;
}

function playerAccuracy(report: AnalysisReport, color: Side): number {
  return color === 'w' ? report.summary.white.accuracy : report.summary.black.accuracy;
}

function parsePeriodDate(value: string, field: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, `Parâmetro ${field} inválido: use uma data ISO válida.`);
  }
  return date;
}

/** Normaliza o período pedido; o padrão é os últimos 90 dias. */
export function resolvePeriod(query: InsightsQuery, now: Date = new Date()): PeriodRange & { label: PeriodLabel } {
  const to = query.to ? parsePeriodDate(query.to, 'to') : now;
  let from: Date;
  let label: PeriodLabel = 'custom';
  if (query.from) {
    from = parsePeriodDate(query.from, 'from');
  } else {
    from = new Date(to.getTime() - 90 * DAY_MS);
    label = '90d';
  }
  if (from.getTime() > to.getTime()) {
    throw new AppError(400, 'O início do período deve ser anterior ao fim.');
  }
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY_MS));
  if (from.toISOString() === ALL_TIME_FROM) label = 'all';
  else if (query.from && query.to) {
    if (days === 7) label = '7d';
    else if (days === 30) label = '30d';
    else if (days === 90) label = '90d';
    else if (days === 180) label = '180d';
    else if (days === 365) label = '365d';
  }
  return { from: from.toISOString(), to: to.toISOString(), days, label };
}

function loadGames(db: Db): GameRow[] {
  return db
    .prepare(
      `SELECT id, created_at, updated_at, mode, player_color, engine_level, white_name, black_name, result, move_count
       FROM games ORDER BY created_at ASC, rowid ASC`,
    )
    .all() as unknown as GameRow[];
}

function loadReportsByGame(db: Db): Map<string, AnalysisReport> {
  const rows = db
    .prepare(
      `SELECT game_id, result_json FROM analyses
       WHERE status = 'done' AND result_json IS NOT NULL
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all() as unknown as { game_id: string; result_json: string }[];
  const map = new Map<string, AnalysisReport>();
  for (const row of rows) {
    if (map.has(row.game_id)) continue;
    try {
      map.set(row.game_id, JSON.parse(row.result_json) as AnalysisReport);
    } catch {
      // análise corrompida é ignorada em vez de derrubar o painel
    }
  }
  return map;
}

function inRange(iso: string, fromMs: number, toMs: number): boolean {
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
}

function collectWindow(
  games: GameRow[],
  reports: Map<string, AnalysisReport>,
  fromMs: number,
  toMs: number,
): WindowData {
  const moves: MoveContext[] = [];
  const analyzedGames: AnalyzedGame[] = [];
  for (const game of games) {
    if (!inRange(game.created_at, fromMs, toMs)) continue;
    const report = reports.get(game.id);
    if (!report) continue;
    analyzedGames.push({ game, report });
    for (const move of report.moves) {
      if (move.side !== game.player_color) continue;
      moves.push({
        gameId: game.id,
        playedAt: game.created_at,
        move,
        evalBeforeMover: evalNumberFor(move.evalBefore, move.side),
        evalAfterMover: evalNumberFor(move.evalAfter, move.side),
      });
    }
  }
  return { moves, analyzedGames };
}

function buildGameRating(games: GameRow[], fromMs: number, toMs: number): InternalRating {
  let state: GlickoState = initialGlicko();
  let played = 0;
  const allHistory: RatingPoint[] = [];
  for (const game of games) {
    // O estado "current" reflete o fim do período consultado, não partidas futuras a ele.
    if (new Date(game.created_at).getTime() > toMs) break;
    const result = resultFor(game);
    if (!result) continue;
    const opponentRating = game.engine_level ?? 1200;
    const calibrated = isCalibrated(game.engine_level);
    const opponentRd = calibrated ? 80 : 350;
    const update = updateGlicko2(
      state,
      { rating: opponentRating, rd: opponentRd },
      scoreNumber(result),
    );
    state = update.state;
    played += 1;
    allHistory.push({
      gameId: game.id,
      playedAt: game.created_at,
      rating: round1(state.rating),
      rd: round1(state.rd),
      delta: round1(update.delta),
      interval: glickoInterval(state),
      resultForPlayer: result,
      opponentLabel: opponentLabel(game),
      opponentRating,
      opponentCalibrated: calibrated,
    });
  }
  return {
    scale: 'glicko2-internal',
    disclaimer:
      'Rating interno estimado por Glicko-2 a partir dos resultados contra os níveis do ChessCoach. Não é Elo oficial e herda a calibração parcial dos bots.',
    current:
      played === 0
        ? null
        : {
            rating: round1(state.rating),
            rd: round1(state.rd),
            interval: glickoInterval(state),
            games: played,
            confidence: confidenceForRd(state.rd),
            provisional: played < 10 || state.rd > 150,
          },
    history: allHistory.filter((point) => inRange(point.playedAt, fromMs, toMs)),
  };
}

interface AttemptRow {
  correct: number;
  created_at: string;
  time_ms: number | null;
  difficulty: number;
  category: TrainingCategory;
}

function loadAttempts(db: Db, fromMs: number, toMs: number): AttemptRow[] {
  const rows = db
    .prepare(
      `SELECT a.correct, a.created_at, a.time_ms, p.difficulty, p.category
       FROM puzzle_attempts a JOIN puzzles p ON p.id = a.puzzle_id
       ORDER BY a.created_at ASC, a.id ASC`,
    )
    .all() as unknown as AttemptRow[];
  return rows.filter((row) => inRange(row.created_at, fromMs, toMs));
}

function buildTrainingRating(
  db: Db,
  fromMs: number,
  toMs: number,
): { rating: TrainingRating; attempts: AttemptRow[] } {
  const attempts = loadAttempts(db, ALL_TIME_FROM_MS, toMs);
  let state = initialGlicko();
  const history: TrainingRatingPoint[] = [];
  for (const attempt of attempts) {
    const update = updateGlicko2(
      state,
      { rating: 800 + 300 * (attempt.difficulty - 1), rd: 100 },
      attempt.correct === 1 ? 1 : 0,
    );
    state = update.state;
    history.push({
      at: attempt.created_at,
      rating: round1(state.rating),
      rd: round1(state.rd),
      delta: round1(update.delta),
      correct: attempt.correct === 1,
      category: attempt.category,
      difficulty: attempt.difficulty,
    });
  }
  const filtered = attempts.filter((attempt) => inRange(attempt.created_at, fromMs, toMs));
  return {
    rating: {
      scale: 'glicko2-internal',
      disclaimer:
        'Rating interno de treinamento (Glicko-2) baseado nos exercícios do ChessCoach; não é rating oficial de federação.',
      current:
        attempts.length === 0
          ? null
          : {
              rating: round1(state.rating),
              rd: round1(state.rd),
              interval: glickoInterval(state),
              attempts: attempts.length,
              confidence: confidenceForRd(state.rd),
              provisional: attempts.length < 15 || state.rd > 150,
            },
      history: history.filter((point) => inRange(point.at, fromMs, toMs)),
    },
    attempts: filtered,
  };
}

const ALL_TIME_FROM_MS = new Date(ALL_TIME_FROM).getTime();

type RadarWindow = 'current' | 'previous';

interface RadarRule {
  dimension: RadarDimension;
  label: string;
  method: string;
  match: (item: MoveContext) => boolean;
  weakness: (entry: { value: number; observations: number }) => string;
}

function radarEntry(
  rule: RadarRule,
  moveList: MoveContext[],
  puzzleAttempts: AttemptRow[] | null,
  entryPeriod: { from: string; to: string },
): RadarEntry {
  if (rule.dimension === 'gestaoTempo') {
    const timed = moveList.filter((item) => typeof item.move.timeSpentMs === 'number');
    const value =
      timed.length === 0
        ? null
        : round1(
            (timed.filter(
              (item) => (item.move.timeSpentMs ?? 0) >= 500 && (item.move.timeSpentMs ?? 0) <= 60000,
            ).length /
              timed.length) *
              100,
          );
    return {
      dimension: rule.dimension,
      label: rule.label,
      period: { from: entryPeriod.from, to: entryPeriod.to },
      value,
      previous: null,
      delta: null,
      observations: timed.length,
      games: new Set(timed.map((item) => item.gameId)).size,
      confidence: confidenceForSamples(timed.length),
      weakness:
        value === null
          ? 'Amostra insuficiente: nenhum lance com tempo registrado pelo relógio neste período.'
          : value < 60
            ? 'Prioridade alta: muitos lances fora do ritmo controlado (0,5–60 s).'
            : 'Ponto de atenção: ritmo de decisão irregular em parte dos lances.',
      method:
        'Proporção de lances com tempo registrado entre 0,5 e 60 s (proxy de ritmo; não avalia apuros de relógio).',
    };
  }
  if (rule.dimension === 'tatica' && puzzleAttempts !== null) {
    const value =
      puzzleAttempts.length === 0
        ? null
        : round1(average(puzzleAttempts.map((attempt) => (attempt.correct === 1 ? 100 : 0))) ?? 0);
    return {
      dimension: rule.dimension,
      label: rule.label,
      period: { from: entryPeriod.from, to: entryPeriod.to },
      value,
      previous: null,
      delta: null,
      observations: puzzleAttempts.length,
      games: 0,
      confidence: confidenceForSamples(puzzleAttempts.length),
      weakness:
        value === null
          ? 'Amostra insuficiente: nenhuma tentativa de treino nesta janela.'
          : value < 60
            ? 'Prioridade alta: taxa de acerto baixa nos exercícios táticos.'
            : value < 80
              ? 'Ponto de atenção: ainda há erros táticos recorrentes.'
              : 'Ponto forte: boa consistência nos exercícios táticos.',
      method:
        'Taxa de acerto nos exercícios de treinamento (usada nas duas janelas sempre que há tentativas no período ou na anterior).',
    };
  }
  const matched = moveList.filter(rule.match);
  const value = matched.length === 0 ? null : round1(average(matched.map((item) => item.move.accuracy)) ?? 0);
  return {
    dimension: rule.dimension,
    label: rule.label,
    period: { from: entryPeriod.from, to: entryPeriod.to },
    value,
    previous: null,
    delta: null,
    observations: matched.length,
    games: new Set(matched.map((item) => item.gameId)).size,
    confidence: confidenceForSamples(matched.length),
    weakness:
      value === null
        ? 'Amostra insuficiente: ainda não há lances analisados para avaliar esta dimensão.'
        : rule.weakness({ value, observations: matched.length }),
    method: rule.method,
  };
}

function buildRadar(
  current: WindowData,
  previous: WindowData,
  currentAttempts: AttemptRow[],
  previousAttempts: AttemptRow[],
  entryPeriod: { from: string; to: string },
): RadarEntry[] {
  const rules: RadarRule[] = [
    {
      dimension: 'tatica',
      label: 'Tática',
      method:
        'Precisão em lances com captura, xeque, promoção ou mate (quando não há exercícios no período nem na janela anterior).',
      match: (item) =>
        item.move.tags.capture || item.move.tags.check || item.move.tags.promotion || item.move.tags.checkmate,
      weakness: ({ value }) =>
        value < 60
          ? 'Prioridade alta: erros em lances táticos (capturas, xeques, promoções).'
          : 'Ponto de atenção: precisão tática abaixo do ideal.',
    },
    {
      dimension: 'calculo',
      label: 'Cálculo',
      method: 'Precisão em lances cuja linha principal verificada do Stockfish tem 4 ou mais lances.',
      match: (item) => item.move.bestMove.pvSan.length >= 4,
      weakness: ({ value }) =>
        value < 60
          ? 'Prioridade alta: a precisão cai em posições de cálculo mais longo.'
          : 'Ponto de atenção: cálculo de variantes ainda oscila.',
    },
    {
      dimension: 'abertura',
      label: 'Abertura',
      method: 'Precisão nos lances classificados na fase de abertura.',
      match: (item) => item.move.phase === 'opening',
      weakness: ({ value }) =>
        value < 65 ? 'Prioridade alta: erros na fase de abertura.' : 'Ponto de atenção: precisão de abertura.',
    },
    {
      dimension: 'meioJogo',
      label: 'Estratégia',
      method: 'Precisão nos lances classificados no meio-jogo (estratégia e planos).',
      match: (item) => item.move.phase === 'middlegame',
      weakness: ({ value }) =>
        value < 65 ? 'Prioridade alta: erros no meio-jogo.' : 'Ponto de atenção: precisão no meio-jogo.',
    },
    {
      dimension: 'final',
      label: 'Finais',
      method: 'Precisão nos lances classificados no final.',
      match: (item) => item.move.phase === 'endgame',
      weakness: ({ value }) =>
        value < 65 ? 'Prioridade alta: erros em finais.' : 'Ponto de atenção: precisão nos finais.',
    },
    {
      dimension: 'defesa',
      label: 'Defesa',
      method: 'Precisão quando a avaliação antes do lance favorecia o adversário em pelo menos 100 cp.',
      match: (item) => item.evalBeforeMover <= -100,
      weakness: ({ value }) =>
        value < 60
          ? 'Prioridade alta: dificuldade de defender posições desfavoráveis.'
          : 'Ponto de atenção: defesa em posições inferiores.',
    },
    {
      dimension: 'ataque',
      label: 'Ataque',
      method: 'Precisão quando a avaliação antes do lance favorecia quem jogou em pelo menos 100 cp.',
      match: (item) => item.evalBeforeMover >= 100,
      weakness: ({ value }) =>
        value < 70
          ? 'Prioridade alta: erros ao converter posições favoráveis em ataque.'
          : 'Ponto de atenção: precisão em posições de ataque.',
    },
    {
      dimension: 'conversao',
      label: 'Conversão',
      method: 'Precisão quando a avaliação antes do lance era vantajosa em pelo menos 200 cp.',
      match: (item) => item.evalBeforeMover >= 200,
      weakness: ({ value }) =>
        value < 70
          ? 'Prioridade alta: dificuldade de converter vantagens claras.'
          : 'Ponto de atenção: conversão de vantagens.',
    },
    {
      dimension: 'gestaoTempo',
      label: 'Gestão de tempo',
      method: 'Proporção de lances com tempo registrado entre 0,5 e 60 s.',
      match: () => false,
      weakness: ({ value }) =>
        value < 60
          ? 'Prioridade alta: ritmo de decisão fora da janela de 0,5–60 s em muitos lances.'
          : 'Ponto de atenção: ritmo de decisão irregular.',
    },
  ];

  // Fonte única para comparar as duas janelas: se houve treino em qualquer uma delas,
  // tática usa taxa de acerto dos exercícios nas duas (janela sem tentativas = amostra insuficiente).
  const tacticalUsesPuzzles = currentAttempts.length > 0 || previousAttempts.length > 0;
  const result: RadarEntry[] = [];
  for (const rule of rules) {
    const entry = radarEntry(
      rule,
      current.moves,
      tacticalUsesPuzzles ? currentAttempts : null,
      entryPeriod,
    );
    const previousEntry = radarEntry(
      rule,
      previous.moves,
      tacticalUsesPuzzles ? previousAttempts : null,
      entryPeriod,
    );
    entry.previous = previousEntry.value;
    entry.delta =
      entry.value !== null && previousEntry.value !== null ? round1(entry.value - previousEntry.value) : null;
    result.push(entry);
  }
  return result;
}

function buildStyle(moves: MoveContext[]): StyleDiagnosis {
  const total = moves.length;
  const tactical = moves.filter(
    (item) => item.move.tags.capture || item.move.tags.check || item.move.tags.promotion,
  );
  const percent = (count: number, base: number): number | null =>
    base === 0 ? null : round1((count / base) * 100);
  const accuracyOf = (list: MoveContext[]): number | null =>
    list.length === 0 ? null : round1(average(list.map((item) => item.move.accuracy)) ?? 0);
  const confidence = confidenceForSamples(total);

  const aggressiveCount = tactical.length;
  const initiativeCount = moves.filter((item) => item.evalBeforeMover >= 100).length;
  const defensive = moves.filter((item) => item.evalBeforeMover <= -100);
  const winning = moves.filter((item) => item.evalBeforeMover >= 200);
  const premature = tactical.filter((item) => item.move.centipawnLoss >= 100);
  const consistent = moves.filter(
    (item) => !['mistake', 'blunder', 'decisive-blunder'].includes(item.move.classification),
  );

  const trait = (
    id: StyleTrait['id'],
    label: string,
    value: number | null,
    unit: StyleTrait['unit'],
    observations: number,
    interpretation: string,
    evidence: string,
  ): StyleTrait => ({
    id,
    label,
    value,
    unit,
    observations,
    confidence: confidenceForSamples(observations),
    interpretation,
    evidence,
  });

  const aggressionValue = percent(aggressiveCount, total);
  const initiativeValue = percent(initiativeCount, total);
  const prematureValue = percent(premature.length, tactical.length);
  const consistencyValue = percent(consistent.length, total);

  return {
    disclaimer:
      'Tendências observadas nas partidas analisadas, não traços de personalidade. Amostras pequenas têm baixa confiança.',
    traits: [
      trait(
        'agressividade',
        'Agressividade',
        aggressionValue,
        'percent',
        total,
        aggressionValue === null
          ? 'Sem lances analisados.'
          : aggressionValue >= 45
            ? 'Tendência a escolher lances com captura, xeque ou promoção.'
            : 'Tendência a preferir lances menos forçados.',
        `${aggressiveCount} de ${total} lances com captura, xeque ou promoção.`,
      ),
      trait(
        'iniciativa',
        'Iniciativa',
        initiativeValue,
        'percent',
        total,
        initiativeValue === null
          ? 'Sem lances analisados.'
          : initiativeValue >= 30
            ? 'Costuma jogar com avaliação favorável antes do lance.'
            : 'Poucos lances analisados em posições favoráveis.',
        `${initiativeCount} de ${total} lances em posições com +100 cp ou mais para quem jogou.`,
      ),
      trait(
        'defesa',
        'Defesa',
        accuracyOf(defensive),
        'accuracy',
        defensive.length,
        'Precisão quando a posição já estava desfavorável (≤ −100 cp).',
        `${defensive.length} lances em posições desfavoráveis.`,
      ),
      trait(
        'conversao',
        'Conversão',
        accuracyOf(winning),
        'accuracy',
        winning.length,
        'Precisão ao jogar com vantagem de pelo menos +200 cp.',
        `${winning.length} lances em posições claramente favoráveis.`,
      ),
      trait(
        'ataquesPrematuros',
        'Ataques prematuros',
        prematureValue,
        'percent',
        tactical.length,
        prematureValue === null
          ? 'Sem lances táticos suficientes.'
          : prematureValue >= 35
            ? 'Parte relevante dos lances táticos perdeu 100 cp ou mais.'
            : 'Os lances táticos costumam ser justificados pelo cálculo.',
        `${premature.length} de ${tactical.length} lances táticos com perda de 100 cp ou mais.`,
      ),
      trait(
        'consistencia',
        'Consistência',
        consistencyValue,
        'percent',
        total,
        consistencyValue === null
          ? 'Sem lances analisados.'
          : consistencyValue >= 85
            ? 'Alta proporção de lances sem erro relevante.'
            : 'Erros relevantes aparecem com frequência.',
        `${consistent.length} de ${total} lances sem erro, erro grave ou lance decisivamente perdedor.`,
      ),
    ],
  };
}

function buildTrainingTrends(
  attempts: AttemptRow[],
): { byWeek: TrainingWeekPoint[]; byCategory: TrainingCategoryPoint[] } {
  const weekMap = new Map<string, { attempts: number; correct: number; timeMs: number }>();
  const categoryMap = new Map<TrainingCategory, { attempts: number; correct: number; timeMs: number }>();
  for (const attempt of attempts) {
    const date = new Date(attempt.created_at);
    const day = date.getUTCDay();
    const diff = (day + 6) % 7;
    const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - diff));
    const weekStart = monday.toISOString().slice(0, 10);
    const week = weekMap.get(weekStart) ?? { attempts: 0, correct: 0, timeMs: 0 };
    week.attempts += 1;
    week.correct += attempt.correct === 1 ? 1 : 0;
    week.timeMs += attempt.time_ms ?? 0;
    weekMap.set(weekStart, week);
    const category = categoryMap.get(attempt.category) ?? { attempts: 0, correct: 0, timeMs: 0 };
    category.attempts += 1;
    category.correct += attempt.correct === 1 ? 1 : 0;
    category.timeMs += attempt.time_ms ?? 0;
    categoryMap.set(attempt.category, category);
  }
  const byWeek = [...weekMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, values]) => ({
      weekStart,
      attempts: values.attempts,
      correct: values.correct,
      accuracy: round1((values.correct / values.attempts) * 100),
      timeMs: values.timeMs,
    }));
  const byCategory = [...categoryMap.entries()]
    .sort(([, a], [, b]) => b.attempts - a.attempts)
    .map(([category, values]) => ({
      category,
      label: CATEGORY_LABELS[category],
      attempts: values.attempts,
      correct: values.correct,
      accuracy: round1((values.correct / values.attempts) * 100),
      timeMs: values.timeMs,
    }));
  return { byWeek, byCategory };
}

function errorsByPhase(moves: MoveContext[]): PeriodErrorPhase[] {
  return PHASES.map((phase) => {
    const list = moves.filter((item) => item.move.phase === phase);
    const count = (classification: MoveClass): number =>
      list.filter((item) => item.move.classification === classification).length;
    return {
      phase,
      moves: list.length,
      accuracy: list.length === 0 ? null : round1(average(list.map((item) => item.move.accuracy)) ?? 0),
      inaccuracy: count('inaccuracy'),
      mistake: count('mistake'),
      blunder: count('blunder'),
      decisiveBlunder: count('decisive-blunder'),
    };
  });
}

export function getInsights(db: Db, query: InsightsQuery = {}, now: Date = new Date()): Insights {
  const period = resolvePeriod(query, now);
  const fromMs = new Date(period.from).getTime();
  const toMs = new Date(period.to).getTime();
  const games = loadGames(db);
  const reports = loadReportsByGame(db);
  const current = collectWindow(games, reports, fromMs, toMs);

  const duration = toMs - fromMs;
  const previous = collectWindow(games, reports, fromMs - duration, fromMs - 1);
  const training = buildTrainingRating(db, fromMs, toMs);
  const currentAttempts = training.attempts;
  const previousAttempts = loadAttempts(db, fromMs - duration, fromMs - 1);

  const accuracyByGame: AccuracyByGamePoint[] = current.analyzedGames
    .filter(({ game }) => resultFor(game) !== null)
    .map(({ game, report }) => ({
      gameId: game.id,
      title: gameTitle(game),
      playedAt: game.created_at,
      resultForPlayer: resultFor(game) ?? 'draw',
      accuracy: round1(playerAccuracy(report, game.player_color)),
      color: game.player_color,
    }))
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt));

  const gameRating = buildGameRating(games, fromMs, toMs);
  const trainingTrends = buildTrainingTrends(currentAttempts);

  return {
    generatedAt: now.toISOString(),
    period,
    rating: gameRating,
    trainingRating: training.rating,
    radar: buildRadar(current, previous, currentAttempts, previousAttempts, period),
    style: buildStyle(current.moves),
    trends: {
      ratingHistory: gameRating.history,
      accuracyByGame,
      errorsByPhase: errorsByPhase(current.moves),
      trainingByWeek: trainingTrends.byWeek,
      trainingByCategory: trainingTrends.byCategory,
    },
    sample: {
      games: games.filter((game) => inRange(game.created_at, fromMs, toMs)).length,
      analyzedGames: current.analyzedGames.length,
      playerMoves: current.moves.length,
      puzzleAttempts: currentAttempts.length,
    },
    ...buildHealthyGamification(db, now),
  };
}

function mondayOf(date: Date): Date {
  const day = date.getUTCDay();
  const diff = (day + 6) % 7;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - diff));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

interface StoredPlan {
  activities: PlanActivity[];
  basis: WeeklyPlan['basis'];
}

function categoryForWeakness(dimension: RadarDimension): TrainingCategory {
  switch (dimension) {
    case 'tatica':
      return 'garfo';
    case 'calculo':
      return 'mate-em-2';
    case 'abertura':
      return 'desvio';
    case 'meioJogo':
      return 'cravada';
    case 'final':
    case 'conversao':
      return 'final';
    case 'defesa':
      return 'espeto';
    case 'ataque':
      return 'sacrificio';
    case 'gestaoTempo':
      return 'mate-em-1';
  }
}

function lessonTitleForWeakness(dimension: RadarDimension): string {
  switch (dimension) {
    case 'tatica':
      return 'Tática — reconhecer garfos, cravadas e ataques descobertos';
    case 'calculo':
      return 'Cálculo — variantes forçadas e redes de mate';
    case 'abertura':
      return 'Abertura — desenvolvimento e segurança do rei';
    case 'meioJogo':
      return 'Meio-jogo — planos e estruturas de peões';
    case 'final':
    case 'conversao':
      return 'Finais — técnica de conversão e peões';
    case 'defesa':
      return 'Defesa — recursos em posições inferiores';
    case 'ataque':
      return 'Ataque — iniciativa e coordenação de peças';
    case 'gestaoTempo':
      return 'Gestão de tempo — reconhecimento rápido de ameaças e lances forçados';
  }
}

function buildPlanData(
  insights: Insights,
  weekStart: Date,
): StoredPlan {
  const allTimeAttempts = insights.trends.trainingByCategory;
  const ranked = insights.radar
    .filter((entry) => entry.value !== null)
    .sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
  const weakest = ranked[0] ?? null;
  const second = ranked[1] ?? ranked[0] ?? null;
  const worstPhase =
    insights.trends.errorsByPhase
      .filter((phase) => phase.moves > 0)
      .sort(
        (a, b) =>
          b.blunder + b.decisiveBlunder * 2 + b.mistake - (a.blunder + a.decisiveBlunder * 2 + a.mistake),
      )[0] ?? null;
  const weakCategory = [...allTimeAttempts]
    .filter((category) => category.attempts >= 2 && category.accuracy < 75)
    .sort((a, b) => a.accuracy - b.accuracy)[0] ?? null;

  const focusA = weakest?.dimension ?? 'tatica';
  const focusB = second?.dimension ?? 'final';
  const reasonA = weakest
    ? `${weakest.label}: ${weakest.value?.toFixed(1).replace('.', ',')}% de precisão em ${weakest.observations} observações (confiança ${weakest.confidence}).`
    : 'Amostra inicial: ainda não há análises suficientes; comece pelos fundamentos táticos.';
  const reasonB = second
    ? `${second.label}: segunda menor precisão observada (${second.value?.toFixed(1).replace('.', ',')}%), ${second.observations} observações.`
    : 'Segundo foco inicial para construir uma base equilibrada.';

  const reportWeakness = weakCategory
    ? `${weakCategory.label}: ${weakCategory.accuracy.toFixed(1).replace('.', ',')}% de acerto em ${weakCategory.attempts} tentativas.`
    : null;
  const reportPhase = worstPhase
    ? `${PHASE_LABELS[worstPhase.phase]} teve o maior volume de erros (${worstPhase.mistake} erros, ${worstPhase.blunder} erros graves, ${worstPhase.decisiveBlunder} decisivamente perdedores).`
    : null;

  const activities: PlanActivity[] = [
    {
      id: 'mon-puzzles',
      dayIndex: 0,
      dayLabel: 'Segunda',
      date: addDays(weekStart, 0).toISOString().slice(0, 10),
      kind: 'puzzles',
      title: `Táticas — ${lessonTitleForWeakness(focusA)}`,
      description: 'Resolva os exercícios recomendados, registrando o cálculo antes de mover.',
      category: categoryForWeakness(focusA),
      durationMin: 15,
      reason: reasonA,
      status: 'todo',
    },
    {
      id: 'tue-lesson',
      dayIndex: 1,
      dayLabel: 'Terça',
      date: addDays(weekStart, 1).toISOString().slice(0, 10),
      kind: 'lesson',
      title: lessonTitleForWeakness(focusB),
      description: 'Estude o conceito indicado e escreva uma regra prática em uma frase.',
      category: null,
      durationMin: 20,
      reason: reasonB,
      status: 'todo',
    },
    {
      id: 'wed-puzzles',
      dayIndex: 2,
      dayLabel: 'Quarta',
      date: addDays(weekStart, 2).toISOString().slice(0, 10),
      kind: 'puzzles',
      title: weakCategory
        ? `Revisão dirigida — ${weakCategory.label}`
        : 'Exercícios de cálculo — variantes e mates',
      description: 'Treine o padrão indicado sem pressa; priorize precisão sobre quantidade.',
      category: weakCategory?.category ?? categoryForWeakness(focusB),
      durationMin: 15,
      reason: reportWeakness ?? 'Aplicação prática do segundo foco de habilidade.',
      status: 'todo',
    },
    {
      id: 'thu-review',
      dayIndex: 3,
      dayLabel: 'Quinta',
      date: addDays(weekStart, 3).toISOString().slice(0, 10),
      kind: 'review',
      title: 'Revisão dos erros da última partida',
      description: 'Abra a análise mais recente, identifique o erro mais custoso e tente explicá-lo sem olhar o motor.',
      category: null,
      durationMin: 15,
      reason: reportPhase ?? 'Consolidação dos conceitos vistos nas últimas partidas.',
      status: 'todo',
    },
    {
      id: 'fri-puzzles',
      dayIndex: 4,
      dayLabel: 'Sexta',
      date: addDays(weekStart, 4).toISOString().slice(0, 10),
      kind: 'puzzles',
      title: 'Tática — segurança do rei e táticas defensivas',
      description: 'Resolva exercícios de mate e defesa; confira a linha principal do Stockfish depois.',
      category: categoryForWeakness(focusA === 'tatica' ? 'calculo' : 'tatica'),
      durationMin: 15,
      reason: 'Variedade para evitar especialização excessiva e reforçar o padrão oposto.',
      status: 'todo',
    },
    {
      id: 'sat-game',
      dayIndex: 5,
      dayLabel: 'Sábado',
      date: addDays(weekStart, 5).toISOString().slice(0, 10),
      kind: 'game',
      title: 'Partida analisada contra Stockfish',
      description: 'Jogue uma partida no nível recomendado e envie para análise ao terminar.',
      category: null,
      durationMin: 30,
      reason: 'Transferir o treino para uma partida real e gerar novos dados de evolução.',
      status: 'todo',
    },
    {
      id: 'sun-review',
      dayIndex: 6,
      dayLabel: 'Domingo',
      date: addDays(weekStart, 6).toISOString().slice(0, 10),
      kind: 'review',
      title: 'Revisão dos resultados e conceitos',
      description: 'Confira as estatísticas da semana, celebre os pontos fortes e ajuste o plano seguinte.',
      category: null,
      durationMin: 15,
      reason: 'Fechar o ciclo JOGAR → ANALISAR → ENTENDER → TREINAR → MEDIR → EVOLUIR.',
      status: 'todo',
    },
  ];

  return {
    activities,
    basis: {
      gamesAnalyzed: insights.sample.analyzedGames,
      weakestSkills: ranked.slice(0, 3).map((entry) => ({
        dimension: entry.dimension,
        label: entry.label,
        value: entry.value,
        observations: entry.observations,
      })),
      worstPhase: worstPhase?.phase ?? null,
      trainingCategoryNote: reportWeakness,
    },
  };
}

function parseStoredPlan(row: { id: string; week_start: string; activities_json: string; updated_at: string }): WeeklyPlan {
  const parsed = JSON.parse(row.activities_json) as StoredPlan;
  const weekStart = new Date(`${row.week_start}T00:00:00.000Z`);
  return {
    id: row.id,
    weekStart: row.week_start,
    weekEnd: addDays(weekStart, 6).toISOString().slice(0, 10),
    generatedAt: row.updated_at,
    basis: parsed.basis,
    activities: parsed.activities,
  };
}

interface PlanRow {
  id: string;
  week_start: string;
  activities_json: string;
  created_at: string;
  updated_at: string;
}

export function getOrCreateWeeklyPlan(db: Db, now: Date = new Date()): WeeklyPlan {
  const weekStart = mondayOf(now).toISOString().slice(0, 10);
  const existing = db
    .prepare('SELECT id, week_start, activities_json, created_at, updated_at FROM training_plans WHERE week_start = ?')
    .get(weekStart) as unknown as PlanRow | undefined;
  if (existing) return parseStoredPlan(existing);
  const insights = getInsights(db, { from: ALL_TIME_FROM, to: now.toISOString() }, now);
  const data = buildPlanData(insights, new Date(`${weekStart}T00:00:00.000Z`));
  const id = `plan-${weekStart}`;
  const nowIso = now.toISOString();
  db.prepare(
    `INSERT INTO training_plans (id, week_start, activities_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, weekStart, JSON.stringify(data), nowIso, nowIso);
  return {
    id,
    weekStart,
    weekEnd: addDays(new Date(`${weekStart}T00:00:00.000Z`), 6).toISOString().slice(0, 10),
    generatedAt: nowIso,
    basis: data.basis,
    activities: data.activities,
  };
}

export function regenerateWeeklyPlan(db: Db, now: Date = new Date()): WeeklyPlan {
  const weekStart = mondayOf(now).toISOString().slice(0, 10);
  const insights = getInsights(db, { from: ALL_TIME_FROM, to: now.toISOString() }, now);
  const data = buildPlanData(insights, new Date(`${weekStart}T00:00:00.000Z`));
  const nowIso = now.toISOString();
  const id = `plan-${weekStart}`;
  db.prepare(
    `INSERT INTO training_plans (id, week_start, activities_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(week_start) DO UPDATE SET activities_json = excluded.activities_json, updated_at = excluded.updated_at`,
  ).run(id, weekStart, JSON.stringify(data), nowIso, nowIso);
  return {
    id,
    weekStart,
    weekEnd: addDays(new Date(`${weekStart}T00:00:00.000Z`), 6).toISOString().slice(0, 10),
    generatedAt: nowIso,
    basis: data.basis,
    activities: data.activities,
  };
}

export function updatePlanActivity(
  db: Db,
  activityId: string,
  status: PlanActivityStatus,
  now: Date = new Date(),
): WeeklyPlan {
  const weekStart = mondayOf(now).toISOString().slice(0, 10);
  const row = db
    .prepare('SELECT id, week_start, activities_json, created_at, updated_at FROM training_plans WHERE week_start = ?')
    .get(weekStart) as unknown as PlanRow | undefined;
  if (!row) throw new AppError(404, 'Nenhum plano semanal ativo para esta semana.');
  const parsed = JSON.parse(row.activities_json) as StoredPlan;
  const target = parsed.activities.find((activity) => activity.id === activityId);
  if (!target) throw new AppError(404, 'Atividade do plano não encontrada.');
  target.status = status;
  const nowIso = now.toISOString();
  db.prepare('UPDATE training_plans SET activities_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(parsed),
    nowIso,
    row.id,
  );
  const week = new Date(`${row.week_start}T00:00:00.000Z`);
  return {
    id: row.id,
    weekStart: row.week_start,
    weekEnd: addDays(week, 6).toISOString().slice(0, 10),
    generatedAt: nowIso,
    basis: parsed.basis,
    activities: parsed.activities,
  };
}

export interface AdaptiveTraining {
  generatedAt: string;
  category: TrainingCategory;
  reason: string;
  evidence: {
    weakestSkills: { dimension: RadarDimension; label: string; value: number | null; observations: number }[];
    categoryAccuracy: { category: TrainingCategory; label: string; attempts: number; accuracy: number }[];
  };
  filter: { category: TrainingCategory; due: boolean; limit: number };
  puzzles: PuzzleMeta[];
}

export function getAdaptiveTraining(db: Db, now: Date = new Date()): AdaptiveTraining {
  const insights = getInsights(db, { from: ALL_TIME_FROM, to: now.toISOString() }, now);
  const categoryAccuracy = insights.trends.trainingByCategory;
  const weakCategory = [...categoryAccuracy]
    .filter((entry) => entry.attempts >= 2 && entry.accuracy < 75)
    .sort((a, b) => a.accuracy - b.accuracy)[0];
  const ranked = insights.radar
    .filter((entry) => entry.value !== null)
    .sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
  const weakest = ranked[0] ?? null;

  let category: TrainingCategory;
  let reason: string;
  if (weakCategory) {
    category = weakCategory.category;
    reason = `${weakCategory.label} teve ${weakCategory.accuracy.toFixed(1).replace('.', ',')}% de acerto em ${weakCategory.attempts} tentativas; os exercícios foram priorizados nessa categoria.`;
  } else if (weakest) {
    category = categoryForWeakness(weakest.dimension);
    reason = `${weakest.label} é a dimensão com menor precisão observada (${weakest.value?.toFixed(1).replace('.', ',')}% em ${weakest.observations} observações); categoria sugerida: ${CATEGORY_LABELS[category]}.`;
  } else {
    category = 'mate-em-1';
    reason = 'Ainda não há dados suficientes; comece por mate em 1 para estabelecer uma linha de base mensurável.';
  }

  let filter: AdaptiveTraining['filter'] = { category, due: true, limit: 5 };
  let puzzles = listPuzzles(db, filter, now);
  if (puzzles.length === 0) {
    filter = { category, due: false, limit: 5 };
    puzzles = listPuzzles(db, filter, now);
  }
  if (puzzles.length === 0) {
    const preferred = filter.category;
    filter = { category: 'mate-em-1', due: false, limit: 5 };
    puzzles = listPuzzles(db, filter, now);
    if (preferred !== 'mate-em-1') {
      reason = `Não há exercícios disponíveis em ${CATEGORY_LABELS[preferred]} no momento; alternativa usada: ${CATEGORY_LABELS['mate-em-1']}. ${reason}`;
    }
  }

  return {
    generatedAt: now.toISOString(),
    category: filter.category,
    reason,
    evidence: {
      weakestSkills: ranked.slice(0, 3).map((entry) => ({
        dimension: entry.dimension,
        label: entry.label,
        value: entry.value,
        observations: entry.observations,
      })),
      categoryAccuracy: categoryAccuracy.map((entry) => ({
        category: entry.category,
        label: entry.label,
        attempts: entry.attempts,
        accuracy: entry.accuracy,
      })),
    },
    filter,
    puzzles,
  };
}
