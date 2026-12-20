export type PlayerColor = 'w' | 'b';
export type PgnResult = '1-0' | '0-1' | '1/2-1/2' | '*';
export type MoveSide = 'player' | 'engine' | 'imported';

export interface EngineLevel {
  elo: number;
  label: string;
  description: string;
  skill: number | null;
  movetimeMs: number;
  calibrated: boolean;
}

export interface EngineStatus {
  available: boolean;
  running: boolean;
  path: string | null;
  version: string;
  levels: EngineLevel[];
}

export interface Game {
  id: string;
  created_at: string;
  updated_at: string;
  mode: 'vs-engine' | 'imported';
  player_color: PlayerColor;
  engine_level: number | null;
  white_name: string;
  black_name: string;
  result: PgnResult | null;
  result_reason: string | null;
  pgn: string;
  final_fen: string;
  move_count: number;
  clock_initial_ms: number | null;
  clock_increment_ms: number | null;
}

export interface Move {
  id: number;
  game_id: string;
  ply: number;
  san: string;
  uci: string;
  by_side: MoveSide;
  fen_before: string;
  fen_after: string;
  time_spent_ms: number | null;
  created_at: string;
}

export interface GameStatus {
  over: boolean;
  result: PgnResult | null;
  reason: string | null;
  check: boolean;
  turn: PlayerColor;
  canClaimDraw: boolean;
  claimReasons: string[];
}

export interface GameDetail {
  game: Game;
  moves: Move[];
  status: GameStatus;
}

export interface MoveResponse {
  game: Game;
  move: Move;
  status: GameStatus;
}

export interface ImportedGame {
  game: Game;
  moves: Move[];
}

export interface EngineMoveResponse {
  bestMove: string;
  elapsedMs: number;
  level: number;
}

export interface Health {
  ok: boolean;
  time: string;
  engine: EngineStatus;
}

export interface PositionEval {
  cp?: number;
  mate?: number;
  terminal?: 'white-mate' | 'black-mate' | 'draw';
}

export type MoveClass =
  | 'best'
  | 'excellent'
  | 'very-good'
  | 'good'
  | 'acceptable'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'decisive-blunder';

export type AnalysisStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface AnalysisParams {
  depth: number;
  movetimeMs: number;
  multipv: number;
}

export interface AnalysisMeta {
  id: string;
  gameId: string;
  status: AnalysisStatus;
  params: AnalysisParams;
  progress: number;
  total: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  cached?: boolean;
}

export interface PvMoveInfo {
  uci: string;
  san: string;
  pvUci: string[];
  pvSan: string[];
}

export interface BestMoveInfo extends PvMoveInfo {
  evalWhite: PositionEval;
}

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  side: PlayerColor;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: PositionEval;
  evalAfter: PositionEval;
  bestMove: BestMoveInfo;
  alternatives: BestMoveInfo[];
  classification: MoveClass;
  centipawnLoss: number;
  accuracy: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  tags: {
    capture: boolean;
    check: boolean;
    castling: boolean;
    promotion: boolean;
    checkmate: boolean;
  };
  timeSpentMs: number | null;
}

export interface SideSummary {
  side: PlayerColor;
  moves: number;
  accuracy: number;
  averageCpLoss: number;
  bestMoves: number;
  counts: Record<MoveClass, number>;
}

export interface CriticalMoment {
  ply: number;
  moveNumber: number;
  side: PlayerColor;
  san: string;
  classification: MoveClass;
  centipawnLoss: number;
  accuracy: number;
  bestSan: string;
  bestUci: string;
  phase: MoveAnalysis['phase'];
  evalBefore: PositionEval;
  evalAfter: PositionEval;
}

export interface AnalysisReport {
  version: number;
  gameId: string;
  source: 'stockfish-uci';
  engine: string;
  params: AnalysisParams;
  generatedAt: string;
  evaluations: { ply: number; fen: string; evalWhite: PositionEval }[];
  moves: MoveAnalysis[];
  summary: {
    totalMoves: number;
    white: SideSummary;
    black: SideSummary;
    criticalMoments: CriticalMoment[];
  };
}

export interface AnalysisDetail extends AnalysisMeta {
  result: AnalysisReport | null;
}

export type CoachConfidence = 'alta' | 'media' | 'baixa';

export interface CoachExplanation {
  resumoPosicao: string;
  classificacao: MoveClass;
  explicacaoLance: string;
  melhorAlternativa: { lance: string; justificativa: string };
  consequencias: string;
  conceito: string;
  erroRaciocinio: string;
  perguntaPedagogica: string;
  sugestaoExercicio: string;
  confianca: CoachConfidence;
}

export interface ExplainResult {
  analysisId: string;
  ply: number;
  model: string;
  cached: boolean;
  explanation: CoachExplanation;
  generatedAt: string;
}

export type BatchExplanationItemStatus = 'pending' | 'generated' | 'cached' | 'failed';
export type BatchExplanationJobStatus = 'running' | 'done' | 'cancelled' | 'failed';

export interface BatchExplanationItem {
  ply: number;
  san: string;
  classification: MoveClass;
  status: BatchExplanationItemStatus;
  error: string | null;
}

export interface BatchExplanationJob {
  id: string;
  analysisId: string;
  status: BatchExplanationJobStatus;
  total: number;
  processed: number;
  generated: number;
  cached: number;
  failed: number;
  currentPly: number | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  items: BatchExplanationItem[];
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  family: string | null;
  parameterSize: string | null;
  quantization: string | null;
}

export interface OllamaStatus {
  available: boolean;
  url: string;
  configuredModel: string | null;
  selectedModel: string | null;
  models: OllamaModelInfo[];
  error: string | null;
}

export type TrainingCategory =
  | 'mate-em-1'
  | 'mate-em-2'
  | 'garfo'
  | 'cravada'
  | 'espeto'
  | 'ataque-descoberto'
  | 'desvio'
  | 'sacrificio'
  | 'atracao'
  | 'sobrecarga'
  | 'eliminacao-defesa'
  | 'defensivas'
  | 'redes-mate'
  | 'xeques-descobertos'
  | 'final'
  | 'erro-proprio';
export type PuzzleSource = 'own-error' | 'curated';
export type LastResult = 'correct' | 'wrong';

export interface TrainingProgress {
  level: number;
  dueAt: string;
  due: boolean;
  lastResult: LastResult | null;
  correctCount: number;
  wrongCount: number;
}

export interface TrainingPuzzle {
  id: string;
  source: PuzzleSource;
  category: TrainingCategory;
  categoryLabel: string;
  title: string;
  objective: string;
  hint: string;
  concept: string;
  fen: string;
  sideToMove: PlayerColor;
  difficulty: number;
  solutionLength: number;
  createdAt: string;
  originGameId: string | null;
  originPly: number | null;
  progress: TrainingProgress;
}

export interface TrainingCategoryStats {
  category: TrainingCategory;
  label: string;
  total: number;
  due: number;
  correct: number;
  wrong: number;
  accuracy: number | null;
}

export interface TrainingOverview {
  generatedAt: string;
  totals: { puzzles: number; ownErrors: number; curated: number; dueNow: number };
  attempts: {
    total: number;
    correct: number;
    wrong: number;
    accuracy: number | null;
    averageTimeMs: number | null;
    last24h: number;
  };
  categories: TrainingCategoryStats[];
  recent: { puzzleId: string; title: string; correct: boolean; timeMs: number | null; createdAt: string }[];
}

export interface PuzzleProgressUpdate {
  level: number;
  dueAt: string;
  intervalDays: number;
  lastResult: LastResult;
  correctCount: number;
  wrongCount: number;
}

export type TrainingMoveResponse =
  | { status: 'continue'; reply: string; final: boolean }
  | {
      status: 'solved' | 'wrong' | 'revealed';
      solution: string[];
      alternatives: string[];
      explanation: string;
      concept: string;
      progress: PuzzleProgressUpdate;
    };

export interface TrainingOpening {
  id: string;
  name: string;
  family: 'aberta' | 'semiaberta' | 'fechada';
  moves: string[];
  ideas: string[];
  plans: string[];
  commonMistakes: string[];
  trap?: { moves: string[]; note: string };
}

export interface TrainingLesson {
  id: string;
  area: 'estrategia' | 'final';
  title: string;
  summary: string;
  points: string[];
  exampleFen?: string;
}

export interface TrainingLibrary {
  openings: TrainingOpening[];
  lessons: TrainingLesson[];
}

export type OpeningColor = 'w' | 'b';

export interface OpeningStats {
  attempts: number;
  correct: number;
  accuracy: number | null;
}

export interface OpeningRepertoireItem extends OpeningStats {
  openingId: string;
  name: string;
  family: TrainingOpening['family'];
  color: OpeningColor;
  steps: number;
  selected: boolean;
}

export interface OpeningRepertoireOverview {
  items: OpeningRepertoireItem[];
  totals: OpeningStats & { selected: number };
}

export interface OpeningQuizPrompt {
  openingId: string;
  name: string;
  color: OpeningColor;
  ply: number;
  step: number;
  totalSteps: number;
  fen: string;
  lastMoveUci: string | null;
  prompt: string;
}

export interface OpeningQuizMoveResponse {
  correct: boolean;
  expected: string;
  played: string;
  completed: boolean;
  next: OpeningQuizPrompt | null;
  stats: OpeningStats;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  createdAt: string;
}

export interface ChatConversationSummary {
  id: string;
  title: string;
  gameId: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ChatConversationDetail extends ChatConversationSummary {
  messages: ChatMessage[];
}

export interface StatsOverview {
  generatedAt: string;
  games: {
    total: number;
    finished: number;
    inProgress: number;
    wins: number;
    draws: number;
    losses: number;
    byColor: { color: PlayerColor; games: number; wins: number; draws: number; losses: number }[];
    byLevel: {
      elo: number | null;
      label: string;
      calibrated: boolean;
      games: number;
      wins: number;
      draws: number;
      losses: number;
      scorePct: number | null;
    }[];
  };
  analysis: {
    analyzedGames: number;
    playerMoves: number;
    averageAccuracy: number | null;
    averageCpLoss: number | null;
    byPhase: {
      phase: 'opening' | 'middlegame' | 'endgame';
      moves: number;
      accuracy: number | null;
      averageCpLoss: number | null;
    }[];
    errors: { inaccuracy: number; mistake: number; blunder: number; decisiveBlunder: number };
  };
  training: {
    attempts: number;
    correct: number;
    wrong: number;
    accuracy: number | null;
    averageTimeMs: number | null;
    activeDays: number;
    currentStreakDays: number;
    byCategory: {
      category: TrainingCategory;
      label: string;
      attempts: number;
      correct: number;
      accuracy: number | null;
    }[];
  };
  activity: { weekStart: string; games: number; analyses: number; trainingAttempts: number }[];
  timeline: {
    gameId: string;
    title: string;
    playedAt: string;
    playerColor: PlayerColor;
    engineLevel: number | null;
    resultForPlayer: 'win' | 'draw' | 'loss' | null;
    playerAccuracy: number | null;
    moveCount: number;
    hasAnalysis: boolean;
  }[];
}

export type ConfidenceLevel = 'alta' | 'media' | 'baixa';
export type PlanActivityStatus = 'todo' | 'done' | 'skipped';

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
  scale: string;
  disclaimer: string;
  current: {
    rating: number;
    rd: number;
    interval: { low: number; high: number };
    games: number;
    confidence: ConfidenceLevel;
    provisional: boolean;
  } | null;
  history: RatingPoint[];
}

export interface TrainingRating {
  scale: string;
  disclaimer: string;
  current: {
    rating: number;
    rd: number;
    interval: { low: number; high: number };
    attempts: number;
    confidence: ConfidenceLevel;
    provisional: boolean;
  } | null;
  history: { at: string; rating: number; rd: number; delta: number; correct: boolean; category: TrainingCategory; difficulty: number }[];
}

export type RadarDimension = 'tatica' | 'calculo' | 'abertura' | 'meioJogo' | 'final' | 'defesa' | 'ataque' | 'conversao' | 'gestaoTempo';

export interface RadarEntry {
  dimension: RadarDimension;
  label: string;
  period: { from: string; to: string };
  value: number | null;
  previous: number | null;
  delta: number | null;
  observations: number;
  games: number;
  confidence: ConfidenceLevel;
  weakness: string;
  method: string;
}

export interface StyleTrait {
  id: string;
  label: string;
  value: number | null;
  unit: 'percent' | 'accuracy';
  observations: number;
  confidence: ConfidenceLevel;
  interpretation: string;
  evidence: string;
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

export interface Achievement {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  unlocked: boolean;
}

export interface HealthyGoal {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  done: boolean;
}

export interface StatsInsights {
  generatedAt: string;
  period: { from: string; to: string; days: number; label: string };
  rating: InternalRating;
  trainingRating: TrainingRating;
  radar: RadarEntry[];
  style: { disclaimer: string; traits: StyleTrait[] };
  trends: {
    ratingHistory: RatingPoint[];
    accuracyByGame: { gameId: string; title: string; playedAt: string; resultForPlayer: 'win' | 'draw' | 'loss'; accuracy: number; color: PlayerColor }[];
    errorsByPhase: PeriodErrorPhase[];
    trainingByWeek: { weekStart: string; attempts: number; correct: number; accuracy: number; timeMs: number }[];
    trainingByCategory: { category: TrainingCategory; label: string; attempts: number; correct: number; accuracy: number; timeMs: number }[];
  };
  sample: { games: number; analyzedGames: number; playerMoves: number; puzzleAttempts: number };
  achievements: {
    disclaimer: string;
    unlocked: number;
    total: number;
    items: Achievement[];
  };
  healthyGoals: {
    disclaimer: string;
    weekStart: string;
    weekEnd: string;
    items: HealthyGoal[];
  };
}

export interface PlanActivity {
  id: string;
  dayIndex: number;
  dayLabel: string;
  date: string;
  kind: 'puzzles' | 'lesson' | 'review' | 'game';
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

export interface AdaptiveTraining {
  generatedAt: string;
  category: TrainingCategory;
  reason: string;
  evidence: {
    weakestSkills: { dimension: RadarDimension; label: string; value: number | null; observations: number }[];
    categoryAccuracy: { category: TrainingCategory; label: string; attempts: number; accuracy: number }[];
  };
  filter: { category: TrainingCategory; due: boolean; limit: number };
  puzzles: TrainingPuzzle[];
}

export interface ReportMoveRef {
  ply: number;
  moveNumber: number;
  san: string;
  classification: MoveClass;
  centipawnLoss: number;
  accuracy: number;
  bestSan: string;
}

export interface GameReport {
  id: string;
  gameId: string;
  analysisId: string;
  generatedAt: string;
  source: 'stockfish-deterministic' | 'stockfish+ollama';
  aiStatus: 'generated' | 'unavailable';
  model: string | null;
  aiError: string | null;
  facts: {
    result: string | null;
    resultForPlayer: 'win' | 'draw' | 'loss' | null;
    playerColor: PlayerColor;
    playerMoves: number;
    accuracy: number;
    averageCpLoss: number;
    bestMoves: number;
    mainError: ReportMoveRef | null;
    mainStrength: ReportMoveRef | null;
    costliestError: ReportMoveRef | null;
    missedOpportunity: ReportMoveRef | null;
    phaseErrors: PeriodErrorPhase[];
    mainWeakness: string;
    mainWeaknessPhase: 'opening' | 'middlegame' | 'endgame' | null;
  };
  narrative: { summary: string; diagnosis: string; pedagogy: string; actionPlan: string };
  pedagogy: { shouldHaveThought: string; concept: string; patternRecognition: string; skillToDevelop: string };
  actionPlan: { recommendedContent: string; suggestedExercises: string; trainingPriority: string; nextGamesGoal: string };
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ApiError(408, 'Solicitação cancelada.');
    }
    throw new ApiError(0, 'Não foi possível conectar ao servidor local. Verifique se ele está em execução.');
  }

  if (!response.ok) {
    let message = `Falha na requisição (HTTP ${response.status}).`;
    try {
      const data: unknown = await response.json();
      if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
        message = data.error;
      }
    } catch {
      // Corpo de erro não-JSON: mantém a mensagem padrão.
    }
    throw new ApiError(response.status, message);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (response.status === 204) return undefined as T;
  if (!contentType.includes('application/json')) return (await response.text()) as T;
  return (await response.json()) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

async function streamChatMessage(
  id: string,
  content: string,
  handlers: { onDelta: (delta: string) => void; signal?: AbortSignal },
): Promise<ChatConversationDetail> {
  let response: Response;
  try {
    response = await fetch(`/api/coach/chat/conversations/${encodeURIComponent(id)}/messages/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      ...(handlers.signal ? { signal: handlers.signal } : {}),
    });
  } catch (error) {
    if (handlers.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ApiError(408, 'Solicitação cancelada.');
    }
    throw new ApiError(0, 'Não foi possível conectar ao servidor local. Verifique se ele está em execução.');
  }
  if (!response.ok) {
    let message = `Falha na requisição (HTTP ${response.status}).`;
    try {
      const data: unknown = await response.json();
      if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
        message = data.error;
      }
    } catch {
      // Corpo de erro não-JSON: mantém a mensagem padrão.
    }
    throw new ApiError(response.status, message);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError(502, 'O servidor não enviou o corpo do streaming.');

  const state: { detail: ChatConversationDetail | null; error: string | null } = {
    detail: null,
    error: null,
  };
  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event: { type?: string; content?: string; error?: string; conversation?: ChatConversationDetail };
    try {
      event = JSON.parse(trimmed) as typeof event;
    } catch {
      throw new ApiError(502, 'Evento de streaming inválido do servidor.');
    }
    if (event.type === 'delta' && typeof event.content === 'string') handlers.onDelta(event.content);
    else if (event.type === 'done' && event.conversation) state.detail = event.conversation;
    else if (event.type === 'error') state.error = event.error ?? 'Erro ao gerar resposta.';
  };

  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (handlers.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ApiError(408, 'Solicitação cancelada.');
    }
    throw new ApiError(502, 'A conexão com o streaming foi interrompida.');
  }
  if (state.error) throw new ApiError(state.error.includes('cancelada') ? 408 : 502, state.error);
  if (!state.detail) throw new ApiError(502, 'O streaming terminou sem a resposta completa.');
  return state.detail;
}

export const api = {
  health: () => request<Health>('/api/health'),
  createGame: (input: { playerColor: PlayerColor; engineLevel: number }) =>
    request<Game>('/api/games', { method: 'POST', ...json(input) }),
  getGame: (id: string) => request<GameDetail>(`/api/games/${encodeURIComponent(id)}`),
  listGames: (limit?: number) =>
    request<Game[]>(`/api/games${limit ? `?limit=${limit}` : ''}`),
  move: (id: string, body: { san: string; by: 'player' | 'engine'; timeSpentMs?: number | null }) =>
    request<MoveResponse>(`/api/games/${encodeURIComponent(id)}/moves`, { method: 'POST', ...json(body) }),
  setResult: (id: string, body: { result: PgnResult; reason: string }) =>
    request<Game>(`/api/games/${encodeURIComponent(id)}/result`, { method: 'PATCH', ...json(body) }),
  undo: (id: string, plies: number) =>
    request<GameDetail>(`/api/games/${encodeURIComponent(id)}/undo`, { method: 'POST', ...json({ plies }) }),
  engineMove: (fen: string, level: number) =>
    request<EngineMoveResponse>('/api/engine/move', { method: 'POST', ...json({ fen, level }) }),
  importPgn: (pgn: string, playerColor?: PlayerColor) =>
    request<ImportedGame>('/api/import/pgn', { method: 'POST', ...json({ pgn, playerColor }) }),
  exportPgn: (id: string) => request<string>(`/api/games/${encodeURIComponent(id)}/pgn`),
  deleteGame: (id: string) => request<void>(`/api/games/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  analyzeGame: (id: string, body: Partial<AnalysisParams> & { force?: boolean }) =>
    request<AnalysisMeta>(`/api/games/${encodeURIComponent(id)}/analysis`, { method: 'POST', ...json(body) }),
  getAnalysis: (id: string) => request<AnalysisDetail>(`/api/analyses/${encodeURIComponent(id)}`),
  cancelAnalysis: (id: string) =>
    request<AnalysisMeta>(`/api/analyses/${encodeURIComponent(id)}/cancel`, { method: 'POST', ...json({}) }),
  listGameAnalyses: (gameId: string) =>
    request<AnalysisMeta[]>(`/api/games/${encodeURIComponent(gameId)}/analyses`),
  coachStatus: () => request<OllamaStatus>('/api/coach/status'),
  explainMove: (analysisId: string, ply: number, options: { force?: boolean; signal?: AbortSignal } = {}) =>
    request<ExplainResult>(`/api/analyses/${encodeURIComponent(analysisId)}/explain`, {
      method: 'POST',
      ...json({ ply, ...(options.force ? { force: true } : {}) }),
      ...(options.signal ? { signal: options.signal } : {}),
    }),
  getExplanation: (analysisId: string, ply: number) =>
    request<ExplainResult>(
      `/api/analyses/${encodeURIComponent(analysisId)}/explain/${ply}`,
    ),
  startExplanationsBatch: (
    analysisId: string,
    options: { force?: boolean; plies?: number[] } = {},
  ) =>
    request<BatchExplanationJob>(
      `/api/analyses/${encodeURIComponent(analysisId)}/explanations/batch`,
      {
        method: 'POST',
        ...json({
          ...(options.force ? { force: true } : {}),
          ...(options.plies ? { plies: options.plies } : {}),
        }),
      },
    ),
  getLatestExplanationsBatch: async (analysisId: string) =>
    (
      await request<{ job: BatchExplanationJob | null }>(
        `/api/analyses/${encodeURIComponent(analysisId)}/explanations/batch`,
      )
    ).job,
  getExplanationsBatch: (jobId: string) =>
    request<BatchExplanationJob>(`/api/coach/explanations/batch/${encodeURIComponent(jobId)}`),
  cancelExplanationsBatch: (jobId: string) =>
    request<BatchExplanationJob>(
      `/api/coach/explanations/batch/${encodeURIComponent(jobId)}/cancel`,
      { method: 'POST', ...json({}) },
    ),
  trainingOverview: () => request<TrainingOverview>('/api/training/overview'),
  trainingPuzzles: (
    params: { due?: boolean; category?: TrainingCategory; source?: PuzzleSource; limit?: number } = {},
  ) => {
    const query = new URLSearchParams();
    if (params.due) query.set('due', 'true');
    if (params.category) query.set('category', params.category);
    if (params.source) query.set('source', params.source);
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    const suffix = query.toString();
    return request<TrainingPuzzle[]>(`/api/training/puzzles${suffix ? `?${suffix}` : ''}`);
  },
  trainingMove: (puzzleId: string, moves: string[], timeMs?: number) =>
    request<TrainingMoveResponse>(`/api/training/puzzles/${encodeURIComponent(puzzleId)}/move`, {
      method: 'POST',
      ...json({ moves, ...(timeMs !== undefined ? { timeMs } : {}) }),
    }),
  trainingGiveUp: (puzzleId: string, timeMs?: number) =>
    request<TrainingMoveResponse>(`/api/training/puzzles/${encodeURIComponent(puzzleId)}/give-up`, {
      method: 'POST',
      ...json(timeMs !== undefined ? { timeMs } : {}),
    }),
  trainingLibrary: () => request<TrainingLibrary>('/api/training/library'),
  openingRepertoire: () => request<OpeningRepertoireOverview>('/api/training/openings/repertoire'),
  setOpeningRepertoire: (openingId: string, color: OpeningColor, selected: boolean) =>
    request<OpeningRepertoireOverview>(
      `/api/training/openings/${encodeURIComponent(openingId)}/repertoire`,
      { method: 'PUT', ...json({ color, selected }) },
    ),
  openingQuizStart: (openingId: string, color: OpeningColor) =>
    request<OpeningQuizPrompt>(
      `/api/training/openings/${encodeURIComponent(openingId)}/quiz?color=${color}`,
    ),
  openingQuizMove: (openingId: string, color: OpeningColor, ply: number, san: string) =>
    request<OpeningQuizMoveResponse>(
      `/api/training/openings/${encodeURIComponent(openingId)}/quiz/move`,
      { method: 'POST', ...json({ color, ply, san }) },
    ),
  chatConversations: () => request<ChatConversationSummary[]>('/api/coach/chat/conversations'),
  createChatConversation: (input: { title?: string; gameId?: string } = {}) =>
    request<ChatConversationDetail>('/api/coach/chat/conversations', {
      method: 'POST',
      ...json(input),
    }),
  getChatConversation: (id: string) =>
    request<ChatConversationDetail>(`/api/coach/chat/conversations/${encodeURIComponent(id)}`),
  deleteChatConversation: (id: string) =>
    request<void>(`/api/coach/chat/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sendChatMessage: (id: string, content: string, signal?: AbortSignal) =>
    request<ChatConversationDetail>(`/api/coach/chat/conversations/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      ...json({ content }),
      ...(signal ? { signal } : {}),
    }),
  sendChatMessageStream: (
    id: string,
    content: string,
    onDelta: (delta: string) => void,
    signal?: AbortSignal,
  ) => streamChatMessage(id, content, { onDelta, ...(signal ? { signal } : {}) }),
  statsOverview: () => request<StatsOverview>('/api/stats/overview'),
  statsInsights: (params: { from?: string; to?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const suffix = query.toString();
    return request<StatsInsights>(`/api/stats/insights${suffix ? `?${suffix}` : ''}`);
  },
  statsPlan: () => request<WeeklyPlan>('/api/stats/plan'),
  regenerateStatsPlan: () =>
    request<WeeklyPlan>('/api/stats/plan/regenerate', { method: 'POST', ...json({}) }),
  updatePlanActivity: (activityId: string, status: PlanActivityStatus) =>
    request<WeeklyPlan>(`/api/stats/plan/activities/${encodeURIComponent(activityId)}`, {
      method: 'PATCH',
      ...json({ status }),
    }),
  adaptiveTraining: () => request<AdaptiveTraining>('/api/training/adaptive'),
  generateReport: (analysisId: string, force = false, signal?: AbortSignal) =>
    request<GameReport>(`/api/analyses/${encodeURIComponent(analysisId)}/report`, {
      method: 'POST',
      ...json(force ? { force: true } : {}),
      ...(signal ? { signal } : {}),
    }),
  getReport: (analysisId: string) =>
    request<GameReport>(`/api/analyses/${encodeURIComponent(analysisId)}/report`),
};
