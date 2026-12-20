import { AppError } from '../errors.js';
import { extractSanTokens, removeSanTokens } from '../coach/contract.js';
import { evalNumberFor, type Side } from '../analysis/metrics.js';
import { chatWithOllama, getOllamaStatus, parseJsonContent } from '../ai/ollama.js';
import type { Db } from '../db.js';
import { getAnalysis, type AnalysisReport, type MoveAnalysis } from './analysis.js';

export type ReportSource = 'stockfish-deterministic' | 'stockfish+ollama';
export type ReportPhase = 'opening' | 'middlegame' | 'endgame';

export interface ReportMoveRef {
  ply: number;
  moveNumber: number;
  san: string;
  classification: MoveAnalysis['classification'];
  centipawnLoss: number;
  accuracy: number;
  bestSan: string;
}

export interface PhaseDiagnosis {
  phase: ReportPhase;
  moves: number;
  accuracy: number | null;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  decisiveBlunder: number;
}

export interface GameReportFacts {
  result: string | null;
  resultForPlayer: 'win' | 'draw' | 'loss' | null;
  playerColor: Side;
  playerMoves: number;
  accuracy: number;
  averageCpLoss: number;
  bestMoves: number;
  mainError: ReportMoveRef | null;
  mainStrength: ReportMoveRef | null;
  costliestError: ReportMoveRef | null;
  missedOpportunity: ReportMoveRef | null;
  phaseErrors: PhaseDiagnosis[];
  mainWeakness: string;
  mainWeaknessPhase: ReportPhase | null;
}

export interface GameReportContent {
  id: string;
  gameId: string;
  analysisId: string;
  generatedAt: string;
  source: ReportSource;
  aiStatus: 'generated' | 'unavailable';
  model: string | null;
  aiError: string | null;
  facts: GameReportFacts;
  narrative: {
    summary: string;
    diagnosis: string;
    pedagogy: string;
    actionPlan: string;
  };
  pedagogy: {
    shouldHaveThought: string;
    concept: string;
    patternRecognition: string;
    skillToDevelop: string;
  };
  actionPlan: {
    recommendedContent: string;
    suggestedExercises: string;
    trainingPriority: string;
    nextGamesGoal: string;
  };
}

interface GameInfoRow {
  id: string;
  created_at: string;
  player_color: Side;
  engine_level: number | null;
  white_name: string;
  black_name: string;
  result: string | null;
  mode: string;
  move_count: number;
}

interface StoredReportRow {
  id: string;
  game_id: string;
  analysis_id: string;
  source: ReportSource;
  content_json: string;
  created_at: string;
  updated_at: string;
}

const PHASES: readonly ReportPhase[] = ['opening', 'middlegame', 'endgame'];
const PHASE_LABELS: Record<ReportPhase, string> = {
  opening: 'abertura',
  middlegame: 'meio-jogo',
  endgame: 'final',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function resultFor(game: Pick<GameInfoRow, 'result' | 'player_color'>): GameReportFacts['resultForPlayer'] {
  if (!game.result || game.result === '*') return null;
  if (game.result === '1/2-1/2') return 'draw';
  return (game.result === '1-0' && game.player_color === 'w') ||
    (game.result === '0-1' && game.player_color === 'b')
    ? 'win'
    : 'loss';
}

function moveRef(move: MoveAnalysis): ReportMoveRef {
  return {
    ply: move.ply,
    moveNumber: move.moveNumber,
    san: move.san,
    classification: move.classification,
    centipawnLoss: move.centipawnLoss,
    accuracy: round1(move.accuracy),
    bestSan: move.bestMove.san,
  };
}

function playerSummary(report: AnalysisReport, color: Side) {
  return color === 'w' ? report.summary.white : report.summary.black;
}

function buildFacts(game: GameInfoRow, report: AnalysisReport): GameReportFacts {
  const summary = playerSummary(report, game.player_color);
  const moves = report.moves.filter((move) => move.side === game.player_color);
  const byLossDesc = [...moves].sort(
    (a, b) => b.centipawnLoss - a.centipawnLoss || a.ply - b.ply,
  );
  const worst = byLossDesc[0] ?? null;
  const strength =
    moves.find((move) => move.classification === 'best') ??
    [...moves].sort((a, b) => b.accuracy - a.accuracy || a.ply - b.ply)[0] ??
    null;
  const opportunity =
    [...moves]
      .filter((move) => {
        const before = evalNumberFor(move.evalBefore, move.side);
        return before >= 100 && move.centipawnLoss >= 30;
      })
      .sort((a, b) => b.centipawnLoss - a.centipawnLoss || a.ply - b.ply)[0] ?? null;

  const phaseErrors: PhaseDiagnosis[] = PHASES.map((phase) => {
    const list = moves.filter((move) => move.phase === phase);
    const count = (classification: MoveAnalysis['classification']) =>
      list.filter((move) => move.classification === classification).length;
    return {
      phase,
      moves: list.length,
      accuracy:
        list.length === 0
          ? null
          : round1(list.reduce((sum, move) => sum + move.accuracy, 0) / list.length),
      inaccuracy: count('inaccuracy'),
      mistake: count('mistake'),
      blunder: count('blunder'),
      decisiveBlunder: count('decisive-blunder'),
    };
  });
  const weighted = [...phaseErrors]
    .map((entry) => ({
      ...entry,
      score: entry.decisiveBlunder * 3 + entry.blunder * 2 + entry.mistake,
    }))
    .sort((a, b) => b.score - a.score || a.phase.localeCompare(b.phase));
  const weaknessPhase = weighted[0] && weighted[0].score > 0 ? weighted[0] : null;

  return {
    result: game.result,
    resultForPlayer: resultFor(game),
    playerColor: game.player_color,
    playerMoves: summary.moves,
    accuracy: round1(summary.accuracy),
    averageCpLoss: round1(summary.averageCpLoss),
    bestMoves: summary.bestMoves,
    mainError: worst ? moveRef(worst) : null,
    mainStrength: strength ? moveRef(strength) : null,
    costliestError: worst && worst.centipawnLoss >= 65 ? moveRef(worst) : null,
    missedOpportunity: opportunity ? moveRef(opportunity) : null,
    phaseErrors,
    mainWeakness: weaknessPhase ? `Erros na fase de ${PHASE_LABELS[weaknessPhase.phase]}` : 'Consistência geral',
    mainWeaknessPhase: weaknessPhase?.phase ?? null,
  };
}

function resultLabel(result: GameReportFacts['resultForPlayer']): string {
  if (result === 'win') return 'vitória';
  if (result === 'loss') return 'derrota';
  if (result === 'draw') return 'empate';
  return 'partida sem resultado registrado';
}

function phaseOfWeakness(facts: GameReportFacts): ReportPhase {
  return facts.mainWeaknessPhase ?? 'middlegame';
}

function conceptFor(phase: ReportPhase): string {
  switch (phase) {
    case 'opening':
      return 'desenvolvimento rápido, controle do centro e segurança do rei';
    case 'middlegame':
      return 'coordenação de peças, cálculo de ameaças e escolha entre candidatos';
    case 'endgame':
      return 'técnica de finais, atividade do rei e conversão de vantagens';
  }
}

function recommendedContent(phase: ReportPhase): string {
  switch (phase) {
    case 'opening':
      return 'Lição de fundamentos de abertura e exercícios de desenvolvimento com segurança do rei.';
    case 'middlegame':
      return 'Treino de táticas (garfo, cravada, ataque descoberto) e lição de planos no meio-jogo.';
    case 'endgame':
      return 'Exercícios de finais e lição de técnica de finais com peões e peças menores.';
  }
}

function buildDeterministicContent(
  game: GameInfoRow,
  analysisId: string,
  report: AnalysisReport,
  now: Date,
): GameReportContent {
  const facts = buildFacts(game, report);
  const phase = phaseOfWeakness(facts);
  const worst = facts.mainError;
  const strength = facts.mainStrength;
  const opportunity = facts.missedOpportunity;
  const whiteAccuracy = round1(report.summary.white.accuracy);
  const blackAccuracy = round1(report.summary.black.accuracy);
  const resultText = facts.result ?? '*';
  const worstText = worst
    ? `O erro mais custoso foi ${worst.moveNumber}.${worst.san} (perda de ${worst.centipawnLoss} centipawns; melhor lance do Stockfish: ${worst.bestSan}).`
    : 'Não há lances suficientes para apontar um erro mais custoso.';
  const strengthText = strength
    ? `O principal acerto foi ${strength.moveNumber}.${strength.san} (precisão ${strength.accuracy}).`
    : 'Não há lances suficientes para destacar um acerto.';
  const opportunityText = opportunity
    ? `Uma oportunidade não aproveitada apareceu em ${opportunity.moveNumber}.${opportunity.san}, onde o Stockfish indicava ${opportunity.bestSan}.`
    : 'Nenhuma oportunidade relevante de vantagem foi desperdiçada segundo os limiares do Stockfish.';
  const phaseLine = facts.phaseErrors
    .map(
      (entry) =>
        `${PHASE_LABELS[entry.phase]}: ${entry.moves} lances, ${entry.inaccuracy} imprecisões, ${entry.mistake} erros, ${entry.blunder} erros graves, ${entry.decisiveBlunder} decisivamente perdedores`,
    )
    .join('; ');

  return {
    id: `report-${analysisId}`,
    gameId: game.id,
    analysisId,
    generatedAt: now.toISOString(),
    source: 'stockfish-deterministic',
    aiStatus: 'unavailable',
    model: null,
    aiError: null,
    facts,
    narrative: {
      summary: `Partida ${game.white_name} vs. ${game.black_name}, resultado ${resultText} (${resultLabel(facts.resultForPlayer)} para quem jogou de ${game.player_color === 'w' ? 'brancas' : 'pretas'}). Precisão: ${whiteAccuracy} nas brancas e ${blackAccuracy} nas pretas; sua precisão foi ${facts.accuracy} em ${facts.playerMoves} lances, com perda média de ${facts.averageCpLoss} centipawns.`,
      diagnosis: `${worstText} ${strengthText} ${opportunityText} Principal fraqueza observada: ${facts.mainWeakness.toLowerCase()} (${phaseLine}).`,
      pedagogy:
        'O relatório usa apenas fatos verificados pelo Stockfish. A narrativa pedagógica com Ollama local não estava disponível nesta geração; os números e lances acima são determinísticos e podem ser complementados ao tentar novamente.',
      actionPlan: `Prioridade: ${facts.mainWeakness.toLowerCase()}. ${recommendedContent(phase)}`,
    },
    pedagogy: {
      shouldHaveThought: worst
        ? `Antes de ${worst.moveNumber}.${worst.san}, comparar candidatos e perguntar o que o adversário ganha depois do lance; o Stockfish apontava ${worst.bestSan}.`
        : 'Registrar candidatos e verificar todas as ameaças do adversário antes de mover.',
      concept: conceptFor(phase),
      patternRecognition:
        'Reconhecer a estrutura tática da posição: peças desprotegidas, linhas abertas e ameaças imediatas antes de escolher o lance.',
      skillToDevelop: facts.mainWeakness,
    },
    actionPlan: {
      recommendedContent: recommendedContent(phase),
      suggestedExercises:
        phase === 'opening'
          ? 'Praticar aberturas mantendo o rei seguro e desenvolver peças antes de atacar.'
          : phase === 'endgame'
            ? 'Resolver finais simples e explicar em voz alta a regra de oposição ou de atividade do rei.'
            : 'Resolver exercícios de garfo, cravada, ataque descoberto e xeque-mate em 2.',
      trainingPriority: `${phase === 'opening' ? 'Abertura' : phase === 'endgame' ? 'Finais' : 'Meio-jogo'} — ${facts.mainWeakness.toLowerCase()}.`,
      nextGamesGoal:
        'Antes de cada lance tático, calcular a resposta do adversário e escolher entre pelo menos dois candidatos.',
    },
  };
}

const REPORT_SYSTEM_PROMPT = `Você é um treinador de xadrez didático do ChessCoach. Receberá FATOS em JSON gerados pelo Stockfish e pelo servidor. Não invente lances, avaliações, estatísticas nem números: todo dado numérico já está no JSON. Escreva em português do Brasil, de forma específica para a partida, sem frases genéricas.
Responda APENAS com um JSON exato de quatro strings:
{"resumoGeral":"...","diagnosticoPrincipal":"...","explicacaoPedagogica":"...","planoAcao":"..."}
Regras: cada campo entre 20 e 700 caracteres; não use algarismos nos textos (valores numéricos ficam nas seções determinísticas); lances em notação SAN só podem ser citados se aparecerem nos fatos; não use markdown.`;

const REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resumoGeral', 'diagnosticoPrincipal', 'explicacaoPedagogica', 'planoAcao'],
  properties: {
    resumoGeral: { type: 'string', minLength: 20, maxLength: 700 },
    diagnosticoPrincipal: { type: 'string', minLength: 20, maxLength: 700 },
    explicacaoPedagogica: { type: 'string', minLength: 20, maxLength: 700 },
    planoAcao: { type: 'string', minLength: 20, maxLength: 700 },
  },
} as const;

interface AiNarrative {
  resumoGeral: string;
  diagnosticoPrincipal: string;
  explicacaoPedagogica: string;
  planoAcao: string;
}

class ReportContractError extends Error {}

function citableLances(report: AnalysisReport): string[] {
  const set = new Set<string>();
  for (const move of report.moves) {
    set.add(move.san);
    set.add(move.bestMove.san);
    for (const san of move.bestMove.pvSan) set.add(san);
    for (const alternative of move.alternatives) {
      set.add(alternative.san);
      for (const san of alternative.pvSan) set.add(san);
    }
  }
  return [...set];
}

function parseAiNarrative(raw: unknown, allowed: string[]): AiNarrative {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ReportContractError('A resposta não é um objeto JSON.');
  }
  const object = raw as Record<string, unknown>;
  const keys = Object.keys(object);
  const allowedKeys = ['resumoGeral', 'diagnosticoPrincipal', 'explicacaoPedagogica', 'planoAcao'];
  if (keys.length !== allowedKeys.length || keys.some((key) => !allowedKeys.includes(key))) {
    throw new ReportContractError('Campos inesperados ou ausentes no relatório.');
  }
  const known = new Set(allowed);
  const parsed: AiNarrative = { resumoGeral: '', diagnosticoPrincipal: '', explicacaoPedagogica: '', planoAcao: '' };
  for (const key of allowedKeys) {
    const value = object[key];
    if (typeof value !== 'string' || value.trim().length < 20 || value.length > 700) {
      throw new ReportContractError(`Campo ${key} inválido.`);
    }
    for (const san of extractSanTokens(value)) {
      if (!known.has(san)) throw new ReportContractError(`Lance fora dos fatos: ${san}.`);
    }
    if (/\d/.test(removeSanTokens(value))) {
      throw new ReportContractError(`Campo ${key} contém número não verificado.`);
    }
    parsed[key as keyof AiNarrative] = value.trim();
  }
  return parsed;
}

function reportPromptFacts(
  game: GameInfoRow,
  facts: GameReportFacts,
  content: GameReportContent,
  allowed: string[],
): string {
  return JSON.stringify(
    {
      contexto: {
        brancas: game.white_name,
        pretas: game.black_name,
        cor_do_jogador: game.player_color === 'w' ? 'brancas' : 'pretas',
        resultado: game.result,
        resultado_para_o_jogador: facts.resultForPlayer,
      },
      fatos_verificados: facts,
      diagnostico_deterministico: {
        pensamento: content.pedagogy.shouldHaveThought,
        conceito: content.pedagogy.concept,
        reconhecimento: content.pedagogy.patternRecognition,
        habilidade: content.pedagogy.skillToDevelop,
      },
      plano_deterministico: content.actionPlan,
      lances_citaveis: allowed,
    },
    null,
    2,
  );
}

async function tryOllamaNarrative(
  game: GameInfoRow,
  report: AnalysisReport,
  facts: GameReportFacts,
  deterministic: GameReportContent,
): Promise<{ narrative: AiNarrative; model: string } | { error: string }> {
  const status = await getOllamaStatus();
  if (!status.available || !status.selectedModel) {
    return { error: status.error ?? 'Ollama local indisponível.' };
  }
  const allowed = citableLances(report);
  const user = reportPromptFacts(game, facts, deterministic, allowed);
  const system = REPORT_SYSTEM_PROMPT;
  let correction = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await chatWithOllama({
        model: status.selectedModel,
        system: correction ? `${system}\n\nCORREÇÃO OBRIGATÓRIA: ${correction}` : system,
        user,
        schema: REPORT_SCHEMA,
        temperature: 0.2,
        maxTokens: 1200,
      });
      const raw = parseJsonContent(response.content);
      return { narrative: parseAiNarrative(raw, allowed), model: response.model };
    } catch (caught) {
      correction =
        caught instanceof Error ? caught.message : 'A resposta anterior não respeitou o contrato JSON.';
    }
  }
  return { error: correction || 'O modelo não produziu um relatório válido.' };
}

function parseStored(row: StoredReportRow): GameReportContent {
  return JSON.parse(row.content_json) as GameReportContent;
}

export function getStoredReport(db: Db, analysisId: string): GameReportContent {
  const row = db
    .prepare(
      'SELECT id, game_id, analysis_id, source, content_json, created_at, updated_at FROM game_reports WHERE analysis_id = ?',
    )
    .get(analysisId) as unknown as StoredReportRow | undefined;
  if (!row) throw new AppError(404, 'Ainda não há relatório pós-partida para esta análise.');
  try {
    return parseStored(row);
  } catch {
    throw new AppError(500, 'O relatório armazenado está inválido. Gere novamente.');
  }
}

function saveReport(db: Db, content: GameReportContent, nowIso: string): void {
  db.prepare(
    `INSERT INTO game_reports (id, game_id, analysis_id, source, content_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(analysis_id) DO UPDATE SET
       source = excluded.source,
       content_json = excluded.content_json,
       updated_at = excluded.updated_at`,
  ).run(
    content.id,
    content.gameId,
    content.analysisId,
    content.source,
    JSON.stringify(content),
    nowIso,
    nowIso,
  );
}

/** Gera ou devolve o relatório. Ollama é opcional; falha do modelo não impede o relatório determinístico. */
export async function generateGameReport(
  db: Db,
  analysisId: string,
  options: { force?: boolean } = {},
  now: Date = new Date(),
): Promise<GameReportContent> {
  const detail = getAnalysis(db, analysisId);
  if (!detail) throw new AppError(404, 'Análise não encontrada.');
  if (detail.status !== 'done' || !detail.result) {
    throw new AppError(409, 'A análise ainda não foi concluída.');
  }
  const game = db
    .prepare(
      `SELECT id, created_at, player_color, engine_level, white_name, black_name, result, mode, move_count
       FROM games WHERE id = ?`,
    )
    .get(detail.gameId) as unknown as GameInfoRow | undefined;
  if (!game) throw new AppError(404, 'Partida da análise não encontrada.');

  let deterministic = buildDeterministicContent(game, analysisId, detail.result, now);
  if (!options.force) {
    const existingRow = db
      .prepare(
        'SELECT id, game_id, analysis_id, source, content_json, created_at, updated_at FROM game_reports WHERE analysis_id = ?',
      )
      .get(analysisId) as unknown as StoredReportRow | undefined;
    if (existingRow) {
      try {
        const existing = parseStored(existingRow);
        // Relatório já enriquecido pelo modelo é cache estável; o determinístico pode tentar o Ollama de novo.
        if (existing.aiStatus === 'generated') return existing;
        deterministic = { ...existing, generatedAt: now.toISOString() };
      } catch {
        // relatório corrompido é regenerado
      }
    }
  }

  const ai = await tryOllamaNarrative(game, detail.result, deterministic.facts, deterministic);
  const nowIso = now.toISOString();
  const content: GameReportContent = 'narrative' in ai
    ? {
        ...deterministic,
        id: `report-${analysisId}`,
        generatedAt: nowIso,
        source: 'stockfish+ollama',
        aiStatus: 'generated',
        model: ai.model,
        aiError: null,
        narrative: {
          summary: ai.narrative.resumoGeral,
          diagnosis: ai.narrative.diagnosticoPrincipal,
          pedagogy: ai.narrative.explicacaoPedagogica,
          actionPlan: ai.narrative.planoAcao,
        },
      }
    : {
        ...deterministic,
        id: `report-${analysisId}`,
        generatedAt: nowIso,
        source: 'stockfish-deterministic',
        aiStatus: 'unavailable',
        model: null,
        aiError: ai.error,
      };
  saveReport(db, content, nowIso);
  return content;
}
