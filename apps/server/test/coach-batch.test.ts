import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';

type FakeMode = 'valid' | 'fail500' | 'slow';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let fakeServer: Server;
let fakeUrl = '';
let mode: FakeMode = 'valid';
let modeAttempts = 0;
let chatCalls = 0;
const savedEnv: Record<string, string | undefined> = {};
const SLOW_MS = 300;

const PRIORITY: Record<string, number> = {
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

function setMode(next: FakeMode): void {
  mode = next;
  modeAttempts = 0;
}

function buildValidContent(format: Record<string, any>): string {
  const classification: string = format.properties.classificacao.enum[0];
  const allowed: string[] = format.properties.melhorAlternativa.properties.lance.enum;
  return JSON.stringify({
    resumoPosicao: 'Posição de estudo com lances verificados pelo motor.',
    classificacao: classification,
    explicacaoLance: 'O lance jogado mudou a avaliação conforme os números dos FATOS.',
    melhorAlternativa: { lance: allowed[0], justificativa: 'Mantém a melhor avaliação indicada pelo motor.' },
    consequencias: 'A linha principal mostra a continuidade indicada pelos FATOS.',
    conceito: 'tomada de decisão',
    erroRaciocinio:
      classification === 'best'
        ? 'Nenhum erro relevante.'
        : 'Não comparou as opções permitidas antes de jogar.',
    perguntaPedagogica: 'Qual alternativa você compararia antes de decidir?',
    sugestaoExercicio: 'Reveja este lance e escreva a linha principal.',
    confianca: 'media',
  });
}

function handleFakeChat(body: any): Promise<{ status: number; payload: unknown }> {
  return new Promise((resolve) => {
    modeAttempts += 1;
    const format = body.format as Record<string, any>;
    const finish = (status: number, payload: unknown) => resolve({ status, payload });
    if (mode === 'fail500') return finish(500, { error: 'falha simulada do modelo' });
    const respond = () => finish(200, { message: { content: buildValidContent(format) } });
    if (mode === 'slow') setTimeout(respond, SLOW_MS);
    else respond();
  });
}

async function request(method: 'GET' | 'POST', url: string, payload?: unknown) {
  return app.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

async function post(url: string, payload: unknown) {
  return request('POST', url, payload);
}

async function get(url: string) {
  return request('GET', url);
}

async function waitDone(id: string) {
  const started = Date.now();
  while (Date.now() - started < 60000) {
    const response = await get(`/api/analyses/${id}`);
    const body = response.json();
    if (body.status === 'done') return body;
    if (body.status === 'error') throw new Error(`Análise falhou: ${body.error}`);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error('Tempo esgotado.');
}

async function waitJob(
  jobId: string,
  predicate: (job: any) => boolean = (job) => job.status !== 'running',
  timeoutMs = 15000,
) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const response = await get(`/api/coach/explanations/batch/${jobId}`);
    expect(response.statusCode).toBe(200);
    const job = response.json();
    if (predicate(job)) return job;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Tempo esgotado aguardando job em lote.');
}

let gameId = '';
let analysisId = '';
let report: any;

beforeAll(async () => {
  fakeServer = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [
            {
              name: 'fake-model:1b',
              size: 1_000_000,
              details: { family: 'fake', parameter_size: '1B', quantization_level: 'Q4' },
            },
          ],
        }),
      );
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        chatCalls += 1;
        const result = await handleFakeChat(body);
        if (res.destroyed) return;
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.payload));
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
  await new Promise<void>((resolve) => fakeServer.listen(0, '127.0.0.1', resolve));
  fakeUrl = `http://127.0.0.1:${(fakeServer.address() as AddressInfo).port}`;

  for (const key of ['OLLAMA_URL', 'OLLAMA_MODEL', 'OLLAMA_TIMEOUT_MS']) {
    savedEnv[key] = process.env[key];
  }
  process.env.OLLAMA_URL = fakeUrl;
  delete process.env.OLLAMA_MODEL;
  delete process.env.OLLAMA_TIMEOUT_MS;

  db = openDatabase(':memory:');
  app = await buildApp(db, { logger: false });
  await app.ready();

  const created = await post('/api/games', { playerColor: 'w', engineLevel: 800 });
  gameId = created.json().id;
  const sequence = [
    { san: 'e4', by: 'player' },
    { san: 'e5', by: 'engine' },
    { san: 'Qh5', by: 'player' },
    { san: 'Nc6', by: 'engine' },
    { san: 'Bc4', by: 'player' },
    { san: 'Nf6', by: 'engine' },
    { san: 'Qxf7#', by: 'player' },
  ];
  for (const move of sequence) {
    const response = await post(`/api/games/${gameId}/moves`, move);
    expect(response.statusCode, response.body).toBe(200);
  }
  const started = await post(`/api/games/${gameId}/analysis`, { depth: 4, movetimeMs: 20, multipv: 2 });
  expect(started.statusCode).toBe(202);
  analysisId = started.json().id;
  const done = await waitDone(analysisId);
  report = done.result;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO analyses (id, game_id, fingerprint, status, depth, movetime_ms, multipv, progress, total, created_at, updated_at)
     VALUES (?, ?, ?, 'queued', 4, 20, 1, 0, 0, ?, ?)`,
  ).run('pending-analysis-batch', gameId, 'fingerprint-pendente', now, now);
});

beforeEach(() => {
  setMode('valid');
  chatCalls = 0;
  modeAttempts = 0;
  if (fakeUrl) process.env.OLLAMA_URL = fakeUrl;
  delete process.env.OLLAMA_MODEL;
  delete process.env.OLLAMA_TIMEOUT_MS;
});

afterAll(async () => {
  await waitForAnalysisIdle();
  await app.close();
  await new Promise<void>((resolve) => fakeServer.close(() => resolve()));
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  stockfish.dispose();
  db.close();
});

describe('geração em lote de explicações do treinador', () => {
  it('valida análise, lances e corpo, e retorna 404 quando não há lote', async () => {
    const latestEmpty = await get(`/api/analyses/${analysisId}/explanations/batch`);
    expect(latestEmpty.statusCode).toBe(200);
    expect(latestEmpty.json()).toEqual({ job: null });

    const missing = await post('/api/analyses/nao-existe/explanations/batch', {});
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe('Análise não encontrada.');

    const pending = await post('/api/analyses/pending-analysis-batch/explanations/batch', {});
    expect(pending.statusCode).toBe(409);
    expect(pending.json().error).toBe('A análise ainda não foi concluída.');

    const latestPending = await get('/api/analyses/pending-analysis-batch/explanations/batch');
    expect(latestPending.statusCode).toBe(409);

    const empty = await post(`/api/analyses/${analysisId}/explanations/batch`, { plies: [] });
    expect(empty.statusCode).toBe(400);

    const outOfRange = await post(`/api/analyses/${analysisId}/explanations/batch`, { plies: [99] });
    expect(outOfRange.statusCode).toBe(400);
    expect(outOfRange.json().error).toContain('Lance fora do intervalo da análise.');

    const zero = await post(`/api/analyses/${analysisId}/explanations/batch`, { plies: [0] });
    expect(zero.statusCode).toBe(400);

    const extra = await post(`/api/analyses/${analysisId}/explanations/batch`, { extra: true });
    expect(extra.statusCode).toBe(400);

    const missingJob = await get('/api/coach/explanations/batch/nao-existe');
    expect(missingJob.statusCode).toBe(404);
    expect(missingJob.json().error).toBe('Geração em lote não encontrada.');

    const missingCancel = await post('/api/coach/explanations/batch/nao-existe/cancel', {});
    expect(missingCancel.statusCode).toBe(404);

    const stillEmpty = await get(`/api/analyses/${analysisId}/explanations/batch`);
    expect(stillEmpty.statusCode).toBe(200);
    expect(stillEmpty.json()).toEqual({ job: null });
  });

  it('gera todos os lances priorizando erros e reutiliza o cache', async () => {
    expect(report.moves).toHaveLength(7);
    const started = await post(`/api/analyses/${analysisId}/explanations/batch`, {});
    expect(started.statusCode).toBe(202);
    const created = started.json();
    expect(created.status).toBe('running');
    expect(created.total).toBe(7);
    expect(created.items.every((item: { status: string }) => item.status === 'pending')).toBe(true);

    const done = await waitJob(created.id);
    expect(done).toMatchObject({
      id: created.id,
      analysisId,
      status: 'done',
      total: 7,
      processed: 7,
      generated: 7,
      cached: 0,
      failed: 0,
      currentPly: null,
      error: null,
    });
    expect(done.finishedAt).toBeTruthy();
    const expectedPlies = [...report.moves]
      .sort(
        (a: any, b: any) =>
          (PRIORITY[a.classification] ?? 99) - (PRIORITY[b.classification] ?? 99) || a.ply - b.ply,
      )
      .map((move: any) => move.ply);
    expect(done.items.map((item: { ply: number }) => item.ply)).toEqual(expectedPlies);
    expect(
      done.items.every(
        (item: { status: string; san: string }) =>
          item.status === 'generated' && typeof item.san === 'string',
      ),
    ).toBe(true);
    expect(chatCalls).toBe(7);

    const stored = await get(`/api/analyses/${analysisId}/explain/${report.moves[0].ply}`);
    expect(stored.statusCode).toBe(200);
    expect(stored.json().cached).toBe(true);

    const latest = await get(`/api/analyses/${analysisId}/explanations/batch`);
    expect(latest.statusCode).toBe(200);
    expect(latest.json().job.id).toBe(created.id);
    expect(latest.json().job.status).toBe('done');

    const callsBeforeCached = chatCalls;
    const again = await post(`/api/analyses/${analysisId}/explanations/batch`, {});
    expect(again.statusCode).toBe(202);
    const cachedDone = await waitJob(again.json().id);
    expect(cachedDone).toMatchObject({
      status: 'done',
      total: 7,
      processed: 7,
      generated: 0,
      cached: 7,
      failed: 0,
    });
    expect(cachedDone.items.every((item: { status: string }) => item.status === 'cached')).toBe(true);
    expect(chatCalls).toBe(callsBeforeCached);

    const forced = await post(`/api/analyses/${analysisId}/explanations/batch`, { force: true });
    expect(forced.statusCode).toBe(202);
    const forcedDone = await waitJob(forced.json().id);
    expect(forcedDone).toMatchObject({
      status: 'done',
      processed: 7,
      generated: 7,
      cached: 0,
      failed: 0,
    });
    expect(chatCalls).toBe(callsBeforeCached + 7);
  });

  it('recusa lote concorrente na mesma análise e cancela o job em andamento', async () => {
    setMode('slow');
    const started = await post(`/api/analyses/${analysisId}/explanations/batch`, { force: true });
    expect(started.statusCode).toBe(202);
    const job = started.json();
    expect(job.status).toBe('running');

    const conflict = await post(`/api/analyses/${analysisId}/explanations/batch`, {});
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error).toBe('Já existe uma geração em lote em andamento para esta análise.');

    await waitJob(job.id, (current) => current.currentPly !== null, 2000);
    const cancelled = await post(`/api/coach/explanations/batch/${job.id}/cancel`, {});
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({
      status: 'cancelled',
      currentPly: null,
      error: 'Geração em lote cancelada.',
    });
    expect(cancelled.json().finishedAt).toBeTruthy();

    const settled = await waitJob(job.id, (current) => current.processed >= 1, 3000);
    expect(settled.status).toBe('cancelled');
    expect(settled.processed).toBe(1);
    expect(settled.failed).toBe(1);
    expect(settled.items[0].status).toBe('failed');
    expect(settled.items[0].error).toBe('Geração em lote cancelada.');
    expect(settled.items.filter((item: { status: string }) => item.status === 'pending')).toHaveLength(6);
    await new Promise((resolve) => setTimeout(resolve, SLOW_MS + 50));
  });

  it('para no primeiro erro, preserva o cache e permite continuar depois', async () => {
    const before = await get(`/api/analyses/${analysisId}/explain/${report.moves[0].ply}`);
    expect(before.statusCode).toBe(200);

    setMode('fail500');
    const started = await post(`/api/analyses/${analysisId}/explanations/batch`, {
      plies: [1, 2],
      force: true,
    });
    expect(started.statusCode).toBe(202);
    const failed = await waitJob(started.json().id);
    expect(failed.status).toBe('failed');
    expect(failed.total).toBe(2);
    expect(failed.processed).toBe(1);
    expect(failed.generated).toBe(0);
    expect(failed.failed).toBe(1);
    expect(failed.error).toContain('HTTP 500');
    expect(failed.currentPly).toBeNull();
    expect(failed.finishedAt).toBeTruthy();
    expect(failed.items.find((item: { status: string }) => item.status === 'failed').error).toContain(
      'HTTP 500',
    );
    expect(failed.items.some((item: { status: string }) => item.status === 'pending')).toBe(true);

    const preserved = await get(`/api/analyses/${analysisId}/explain/${report.moves[0].ply}`);
    expect(preserved.statusCode).toBe(200);
    expect(preserved.json().cached).toBe(true);

    setMode('valid');
    chatCalls = 0;
    const resumed = await post(`/api/analyses/${analysisId}/explanations/batch`, {
      plies: [1, 2],
    });
    expect(resumed.statusCode).toBe(202);
    const resumedDone = await waitJob(resumed.json().id);
    expect(resumedDone).toMatchObject({
      status: 'done',
      total: 2,
      processed: 2,
      cached: 2,
      generated: 0,
      failed: 0,
    });
    expect(chatCalls).toBe(0);
  });
});
