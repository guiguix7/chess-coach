import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';

type FakeMode = 'valid' | 'wrongLance' | 'invalidJson' | 'fail500' | 'slow' | 'validSecondTry';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let fakeServer: Server;
let fakeUrl = '';
let mode: FakeMode = 'valid';
let modeAttempts = 0;
const chatCalls: Array<{ messages: Array<{ role: string; content: string }>; format?: Record<string, any> }> = [];

const savedEnv: Record<string, string | undefined> = {};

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
    const respond = () => {
      if (mode === 'invalidJson') return finish(200, { message: { content: 'não consigo responder em JSON' } });
      const wrong = mode === 'wrongLance' || (mode === 'validSecondTry' && modeAttempts === 1);
      if (wrong) {
        const valid = JSON.parse(buildValidContent(format));
        valid.melhorAlternativa.lance = 'Zz9';
        return finish(200, { message: { content: JSON.stringify(valid) } });
      }
      return finish(200, { message: { content: buildValidContent(format) } });
    };
    if (mode === 'slow') setTimeout(respond, 800);
    else respond();
  });
}

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

async function waitDone(id: string) {
  const started = Date.now();
  while (Date.now() - started < 60000) {
    const response = await app.inject({ method: 'GET', url: `/api/analyses/${id}` });
    const body = response.json();
    if (body.status === 'done') return body;
    if (body.status === 'error') throw new Error(`Análise falhou: ${body.error}`);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error('Tempo esgotado.');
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
        chatCalls.push({ messages: body.messages, format: body.format });
        const result = await handleFakeChat(body);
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
});

beforeEach(() => {
  setMode('valid');
  chatCalls.length = 0;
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

describe('coach com Ollama local (simulado)', () => {
  it('expõe status do serviço, modelo selecionado e modelos instalados', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/coach/status' });
    expect(response.statusCode).toBe(200);
    const status = response.json();
    expect(status.available).toBe(true);
    expect(status.url).toBe(fakeUrl);
    expect(status.selectedModel).toBe('fake-model:1b');
    expect(status.configuredModel).toBeNull();
    expect(status.error).toBeNull();
    expect(status.models).toEqual([
      {
        name: 'fake-model:1b',
        sizeBytes: 1_000_000,
        family: 'fake',
        parameterSize: '1B',
        quantization: 'Q4',
      },
    ]);
  });

  it('gera explicação estruturada com fatos do Stockfish, valida e faz cache', async () => {
    const move = report.moves[5];
    const response = await post(`/api/analyses/${analysisId}/explain`, { ply: 6 });
    expect(response.statusCode, response.body).toBe(200);
    const body = response.json();
    expect(body.cached).toBe(false);
    expect(body.model).toBe('fake-model:1b');
    expect(body.analysisId).toBe(analysisId);
    expect(body.ply).toBe(6);
    expect(body.explanation.classificacao).toBe(move.classification);
    const allowed = [move.bestMove.san, ...move.alternatives.map((alt: any) => alt.san)];
    expect(allowed).toContain(body.explanation.melhorAlternativa.lance);
    expect(body.explanation.confianca).toBe('media');

    expect(chatCalls).toHaveLength(1);
    const call = chatCalls[0]!;
    expect(call.messages[0]?.role).toBe('system');
    expect(call.messages[0]?.content).toContain('PACOTE DE FATOS');
    const facts = JSON.parse(call.messages[1]?.content ?? '{}');
    expect(facts.lance.fen_antes).toBe(move.fenBefore);
    expect(facts.lance.fen_depois).toBe(move.fenAfter);
    expect(facts.lance.san).toBe(move.san);
    expect(facts.lance.jogado_por).toBe(move.side === 'w' ? 'brancas' : 'pretas');
    expect(facts.lance.quem_jogou).toBe(move.side === 'w' ? 'jogador' : 'adversario');
    expect(facts.lance.classificacao.codigo).toBe(move.classification);
    expect(facts.melhor_lance.san).toBe(move.bestMove.san);
    expect(facts.lances_citaveis_no_texto).toContain(move.san);
    expect(facts.lances_citaveis_no_texto).toContain(move.bestMove.san);
    expect(facts.lances_permitidos_em_melhorAlternativa).toContain(move.bestMove.san);
    expect(facts.fatos_chave.some((line: string) => line.includes('permitiu que as brancas'))).toBe(true);
    expect(facts.contexto.experiencia_do_jogador).toBe('iniciante');
    expect(call.format?.properties?.classificacao?.enum).toEqual([move.classification]);

    const stored = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/explain/6` });
    expect(stored.statusCode).toBe(200);
    expect(stored.json().cached).toBe(true);
    expect(stored.json().explanation).toEqual(body.explanation);

    const cached = await post(`/api/analyses/${analysisId}/explain`, { ply: 6 });
    expect(cached.statusCode).toBe(200);
    expect(cached.json().cached).toBe(true);
    expect(chatCalls).toHaveLength(1);

    const forced = await post(`/api/analyses/${analysisId}/explain`, { ply: 6, force: true });
    expect(forced.statusCode).toBe(200);
    expect(forced.json().cached).toBe(false);
    expect(chatCalls).toHaveLength(2);
  });

  it('rejeita resposta fora do contrato, tenta de novo uma vez e não cacheia inválidos', async () => {
    setMode('wrongLance');
    const rejected = await post(`/api/analyses/${analysisId}/explain`, { ply: 3 });
    expect(rejected.statusCode).toBe(502);
    expect(rejected.json().error).toMatch(/contrato|não seguiu/i);
    expect(chatCalls).toHaveLength(2);
    expect(chatCalls[1]?.messages[0]?.content).toContain('CORREÇÃO OBRIGATÓRIA');
    expect(() => JSON.parse(chatCalls[1]?.messages[1]?.content ?? '')).not.toThrow();
    const missing = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/explain/3` });
    expect(missing.statusCode).toBe(404);

    setMode('validSecondTry');
    const recovered = await post(`/api/analyses/${analysisId}/explain`, { ply: 3 });
    expect(recovered.statusCode, recovered.body).toBe(200);
    expect(recovered.json().cached).toBe(false);
    expect(chatCalls).toHaveLength(4);
  }, 30000);

  it('trata JSON inválido, erro HTTP do modelo e timeout', async () => {
    setMode('invalidJson');
    const invalidJson = await post(`/api/analyses/${analysisId}/explain`, { ply: 2 });
    expect(invalidJson.statusCode).toBe(502);
    expect(invalidJson.json().error).toMatch(/JSON válido/i);
    expect(chatCalls).toHaveLength(2);

    setMode('fail500');
    const httpError = await post(`/api/analyses/${analysisId}/explain`, { ply: 2 });
    expect(httpError.statusCode).toBe(502);
    expect(httpError.json().error).toContain('HTTP 500');

    chatCalls.length = 0;
    setMode('slow');
    process.env.OLLAMA_TIMEOUT_MS = '500';
    const timedOut = await post(`/api/analyses/${analysisId}/explain`, { ply: 2 });
    expect(timedOut.statusCode).toBe(504);
    expect(timedOut.json().error).toMatch(/demorou/i);
    delete process.env.OLLAMA_TIMEOUT_MS;
    expect(chatCalls).toHaveLength(1);
  }, 30000);

  it('mantém explicações em cache quando o Ollama cai e explica indisponibilidade', async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const closedPort = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    process.env.OLLAMA_URL = `http://127.0.0.1:${closedPort}`;

    const status = await app.inject({ method: 'GET', url: '/api/coach/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json().available).toBe(false);
    expect(status.json().selectedModel).toBeNull();
    expect(status.json().error).toMatch(/Ollama/i);

    const cached = await post(`/api/analyses/${analysisId}/explain`, { ply: 6 });
    expect(cached.statusCode).toBe(200);
    expect(cached.json().cached).toBe(true);

    const uncached = await post(`/api/analyses/${analysisId}/explain`, { ply: 4 });
    expect(uncached.statusCode).toBe(503);
    expect(uncached.json().error).toMatch(/Ollama/i);

    const forced = await post(`/api/analyses/${analysisId}/explain`, { ply: 6, force: true });
    expect(forced.statusCode).toBe(503);

    process.env.OLLAMA_URL = fakeUrl;
    process.env.OLLAMA_MODEL = 'modelo-inexistente:7b';
    const missingModel = await app.inject({ method: 'GET', url: '/api/coach/status' });
    expect(missingModel.json().available).toBe(true);
    expect(missingModel.json().selectedModel).toBeNull();
    expect(missingModel.json().error).toContain('modelo-inexistente:7b');
    const withMissingModel = await post(`/api/analyses/${analysisId}/explain`, { ply: 4 });
    expect(withMissingModel.statusCode).toBe(503);
    expect(withMissingModel.json().error).toContain('modelo-inexistente:7b');
    delete process.env.OLLAMA_MODEL;
  }, 30000);

  it('valida lances, análises inexistentes, corpo inválido e análise não concluída', async () => {
    const zero = await post(`/api/analyses/${analysisId}/explain`, { ply: 0 });
    expect(zero.statusCode).toBe(400);
    const extra = await post(`/api/analyses/${analysisId}/explain`, { ply: 1, hack: true });
    expect(extra.statusCode).toBe(400);
    const outOfRange = await post(`/api/analyses/${analysisId}/explain`, { ply: 999 });
    expect(outOfRange.statusCode).toBe(400);
    expect(outOfRange.json().error).toMatch(/fora do intervalo/i);
    const missingAnalysis = await post('/api/analyses/nao-existe/explain', { ply: 1 });
    expect(missingAnalysis.statusCode).toBe(404);
    const missingStored = await app.inject({ method: 'GET', url: '/api/analyses/nao-existe/explain/1' });
    expect(missingStored.statusCode).toBe(404);

    const started = await post(`/api/games/${gameId}/analysis`, { depth: 18, movetimeMs: 400, multipv: 2, force: true });
    expect(started.statusCode).toBe(202);
    const pendingId = started.json().id;
    const pending = await post(`/api/analyses/${pendingId}/explain`, { ply: 1 });
    expect(pending.statusCode).toBe(409);
    expect(pending.json().error).toMatch(/não foi concluída/i);
    const cancelled = await post(`/api/analyses/${pendingId}/cancel`, {});
    expect(cancelled.statusCode).toBe(200);
  });
});
