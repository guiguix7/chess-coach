import { randomUUID } from 'node:crypto';
import type { MoveClass } from '../analysis/metrics.js';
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

interface BatchEntry {
  job: BatchExplanationJob;
  controller: AbortController;
}

// Jobs ficam só na memória do processo: reiniciar o servidor perde o progresso, mas não o cache já salvo.
const batchJobs = new Map<string, BatchEntry>();
const BATCH_HISTORY_LIMIT = 20;

const BATCH_PRIORITY: Record<MoveClass, number> = {
  'decisive-blunder': 0,
  blunder: 1,
  mistake: 2,
  inaccuracy: 3,
  acceptable: 4,
  'very-good': 5,
  good: 6,
  excellent: 7,
  best: 8,
};

function snapshotBatchJob(job: BatchExplanationJob): BatchExplanationJob {
  return { ...job, items: job.items.map((item) => ({ ...item })) };
}

function pruneBatchJobs(): void {
  if (batchJobs.size < BATCH_HISTORY_LIMIT) return;
  for (const [id, entry] of batchJobs) {
    if (batchJobs.size < BATCH_HISTORY_LIMIT) break;
    if (entry.job.status !== 'running') batchJobs.delete(id);
  }
}

async function runBatchExplanationJob(db: Db, entry: BatchEntry, force: boolean): Promise<void> {
  const { job, controller } = entry;
  for (const item of job.items) {
    if (controller.signal.aborted) return;
    job.currentPly = item.ply;
    try {
      const result = await explainMove(db, job.analysisId, item.ply, {
        force,
        signal: controller.signal,
      });
      item.status = result.cached ? 'cached' : 'generated';
      if (result.cached) job.cached += 1;
      else job.generated += 1;
      job.processed += 1;
      if (controller.signal.aborted) return;
    } catch (error) {
      const cancelled =
        controller.signal.aborted || (error instanceof AppError && error.statusCode === 408);
      if (item.status === 'pending') {
        item.status = 'failed';
        item.error = cancelled
          ? 'Geração em lote cancelada.'
          : error instanceof Error
            ? error.message
            : 'Erro inesperado ao gerar explicação.';
        job.failed += 1;
        job.processed += 1;
      }
      job.currentPly = null;
      if (cancelled) {
        if (job.status === 'running') {
          job.status = 'cancelled';
          job.error = 'Geração em lote cancelada.';
          job.finishedAt = nowIso();
        }
      } else {
        job.status = 'failed';
        job.error = item.error;
        job.finishedAt = nowIso();
      }
      return;
    }
  }
  if (job.status === 'running') {
    job.status = 'done';
    job.currentPly = null;
    job.finishedAt = nowIso();
  }
}

export function startBatchExplanations(
  db: Db,
  analysisId: string,
  options: { plies?: number[]; force?: boolean } = {},
): BatchExplanationJob {
  const { report } = loadAnalysisForCoach(db, analysisId);
  for (const entry of batchJobs.values()) {
    if (entry.job.analysisId === analysisId && entry.job.status === 'running') {
      throw new AppError(409, 'Já existe uma geração em lote em andamento para esta análise.');
    }
  }

  let moves: MoveAnalysis[];
  if (options.plies !== undefined) {
    if (!Array.isArray(options.plies) || options.plies.length === 0) {
      throw new AppError(400, 'Selecione ao menos um lance.');
    }
    const wanted = new Set<number>();
    for (const ply of options.plies) {
      validatePly(ply, report);
      wanted.add(ply);
    }
    moves = report.moves.filter((move) => wanted.has(move.ply));
  } else {
    moves = report.moves;
  }

  const items: BatchExplanationItem[] = moves
    .map((move) => ({
      ply: move.ply,
      san: move.san,
      classification: move.classification,
      status: 'pending' as const,
      error: null,
    }))
    .sort((a, b) => BATCH_PRIORITY[a.classification] - BATCH_PRIORITY[b.classification] || a.ply - b.ply);

  pruneBatchJobs();
  const job: BatchExplanationJob = {
    id: randomUUID(),
    analysisId,
    status: 'running',
    total: items.length,
    processed: 0,
    generated: 0,
    cached: 0,
    failed: 0,
    currentPly: null,
    startedAt: nowIso(),
    finishedAt: null,
    error: null,
    items,
  };
  const entry: BatchEntry = { job, controller: new AbortController() };
  batchJobs.set(job.id, entry);
  void runBatchExplanationJob(db, entry, Boolean(options.force));
  return snapshotBatchJob(job);
}

export function getBatchJob(jobId: string): BatchExplanationJob {
  const entry = batchJobs.get(jobId);
  if (!entry) throw new AppError(404, 'Geração em lote não encontrada.');
  return snapshotBatchJob(entry.job);
}

export function getLatestBatchJob(db: Db, analysisId: string): BatchExplanationJob | null {
  loadAnalysisForCoach(db, analysisId);
  let latest: BatchExplanationJob | null = null;
  for (const entry of batchJobs.values()) {
    if (entry.job.analysisId !== analysisId) continue;
    if (!latest || entry.job.startedAt >= latest.startedAt) latest = entry.job;
  }
  return latest ? snapshotBatchJob(latest) : null;
}

export function cancelBatchJob(jobId: string): BatchExplanationJob {
  const entry = batchJobs.get(jobId);
  if (!entry) throw new AppError(404, 'Geração em lote não encontrada.');
  const { job, controller } = entry;
  if (job.status === 'running') {
    const current =
      job.currentPly !== null
        ? job.items.find((item) => item.ply === job.currentPly)
        : undefined;
    if (current && current.status === 'pending') {
      current.status = 'failed';
      current.error = 'Geração em lote cancelada.';
      job.failed += 1;
      job.processed += 1;
    }
    job.status = 'cancelled';
    job.error = 'Geração em lote cancelada.';
    job.currentPly = null;
    job.finishedAt = nowIso();
    controller.abort();
  }
  return snapshotBatchJob(job);
}
