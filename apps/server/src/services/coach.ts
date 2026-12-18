import { randomUUID } from 'node:crypto';
import type { CoachExplanation } from '../coach/contract.js';
import { CoachContractError, buildExplanationSchema, parseCoachExplanation } from '../coach/contract.js';
import { buildExplanationPrompt, citableLancesFor } from '../coach/prompt.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { chatWithOllama, getOllamaStatus, parseJsonContent } from '../ai/ollama.js';
import { getAnalysis, type AnalysisReport, type MoveAnalysis } from './analysis.js';
import { getGame } from './games.js';

export interface ExplainResult {
  analysisId: string;
  ply: number;
  model: string;
  cached: boolean;
  explanation: CoachExplanation;
  generatedAt: string;
}

interface ExplanationRow {
  id: string;
  analysis_id: string;
  ply: number;
  model: string;
  content_json: string;
  created_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function allowedLancesFor(move: MoveAnalysis): string[] {
  return Array.from(new Set([move.bestMove.san, ...move.alternatives.map((alt) => alt.san)]));
}

function loadAnalysisForCoach(db: Db, analysisId: string): { report: AnalysisReport } {
  const detail = getAnalysis(db, analysisId);
  if (!detail) throw new AppError(404, 'Análise não encontrada.');
  if (detail.status !== 'done' || !detail.result) {
    throw new AppError(409, 'A análise ainda não foi concluída.');
  }
  return { report: detail.result };
}

function validatePly(ply: number, report: AnalysisReport): MoveAnalysis {
  if (!Number.isInteger(ply) || ply < 1 || ply > report.moves.length) {
    throw new AppError(400, 'Lance fora do intervalo da análise.');
  }
  return report.moves[ply - 1]!;
}

function findExplanationRow(db: Db, analysisId: string, ply: number, model?: string): ExplanationRow | undefined {
  if (model) {
    return db
      .prepare('SELECT * FROM coach_explanations WHERE analysis_id = ? AND ply = ? AND model = ?')
      .get(analysisId, ply, model) as unknown as ExplanationRow | undefined;
  }
  return db
    .prepare(
      'SELECT * FROM coach_explanations WHERE analysis_id = ? AND ply = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
    )
    .get(analysisId, ply) as unknown as ExplanationRow | undefined;
}

function parseStoredExplanation(row: ExplanationRow, move: MoveAnalysis): CoachExplanation | null {
  try {
    return parseCoachExplanation(
      JSON.parse(row.content_json),
      allowedLancesFor(move),
      move.classification,
      citableLancesFor(move),
    );
  } catch {
    return null;
  }
}

export async function explainMove(
  db: Db,
  analysisId: string,
  ply: number,
  options: { force?: boolean; signal?: AbortSignal } = {},
): Promise<ExplainResult> {
  const { report } = loadAnalysisForCoach(db, analysisId);
  const move = validatePly(ply, report);

  // Explicações já geradas continuam disponíveis mesmo com o Ollama desligado.
  if (!options.force) {
    const cached = findExplanationRow(db, analysisId, ply);
    if (cached) {
      const explanation = parseStoredExplanation(cached, move);
      if (explanation) {
        return {
          analysisId,
          ply,
          model: cached.model,
          cached: true,
          explanation,
          generatedAt: cached.created_at,
        };
      }
    }
  }

  const status = await getOllamaStatus();
  if (!status.available) {
    const detail =
      status.error ??
      'O serviço de IA local (Ollama) está indisponível. O Stockfish continua analisando.';
    throw new AppError(503, `Coach indisponível, tentando de novo. ${detail}`);
  }
  if (!status.selectedModel) {
    throw new AppError(503, `Coach indisponível, tentando de novo. ${status.error ?? 'Nenhum modelo de IA instalado no Ollama.'}`);
  }
  const model = status.selectedModel;

  const game = getGame(db, report.gameId)?.game ?? null;
  const prompt = buildExplanationPrompt(move, game, report);
  const schema = buildExplanationSchema(prompt.allowedLances, move.classification);

  let explanation: CoachExplanation | null = null;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const system =
      attempt === 0
        ? prompt.system
        : `${prompt.system}\n\nCORREÇÃO OBRIGATÓRIA: sua resposta anterior foi rejeitada (${lastError}). Responda novamente seguindo o schema, usando somente lances presentes em lances_citaveis_no_texto e copiando a classificacao exata.`;
    const response = await chatWithOllama({
      model,
      system,
      user: prompt.user,
      schema,
      temperature: 0.15,
      maxTokens: 520,
      signal: options.signal,
    });

    try {
      const raw = parseJsonContent(response.content);
      explanation = parseCoachExplanation(
        raw,
        prompt.allowedLances,
        move.classification,
        prompt.citableLances,
      );
      break;
    } catch (error) {
      const retryable = error instanceof CoachContractError || (error instanceof AppError && error.statusCode === 502);
      if (attempt === 0 && retryable) {
        lastError = error.message;
        continue;
      }
      if (error instanceof CoachContractError) {
        throw new AppError(502, `A resposta do modelo não seguiu o contrato de análise: ${error.message}`);
      }
      throw error;
    }
  }
  if (!explanation) {
    throw new AppError(502, 'O modelo não produziu uma explicação válida.');
  }

  const id = randomUUID();
  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO coach_explanations (id, analysis_id, ply, model, content_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (analysis_id, ply, model) DO UPDATE SET
       id = excluded.id,
       content_json = excluded.content_json,
       created_at = excluded.created_at`,
  ).run(id, analysisId, ply, model, JSON.stringify(explanation), createdAt);

  return { analysisId, ply, model, cached: false, explanation, generatedAt: createdAt };
}

export function getStoredExplanation(db: Db, analysisId: string, ply: number): ExplainResult {
  const { report } = loadAnalysisForCoach(db, analysisId);
  const move = validatePly(ply, report);
  const row = findExplanationRow(db, analysisId, ply);
  if (!row) throw new AppError(404, 'Ainda não há explicação do treinador para este lance.');
  const explanation = parseStoredExplanation(row, move);
  if (!explanation) {
    throw new AppError(500, 'A explicação armazenada está inválida. Gere novamente.');
  }
  return { analysisId, ply, model: row.model, cached: true, explanation, generatedAt: row.created_at };
}
