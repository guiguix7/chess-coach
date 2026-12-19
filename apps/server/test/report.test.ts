import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';

const PGN = `[Event "Relatorio"]
[White "Brancas"]
[Black "Pretas"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

const NARRATIVE = {
  resumoGeral: 'A partida terminou com um ataque direto contra o rei adversário e erros decisivos na defesa.',
  diagnosticoPrincipal: 'O momento decisivo surgiu quando as peças deixaram o próprio rei exposto a uma combinação simples.',
  explicacaoPedagogica: 'Antes de mover, verifique os xeques, capturas e ameaças do oponente para não abrir linhas contra o próprio rei.',
  planoAcao: 'Treine exercícios de defesa e revise os momentos críticos desta partida antes de jogar outra.',
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let fakeServer: Server;
let fakeUrl = '';
let analysisId = '';
const replies: string[] = [];
const calls: Array<{ messages: Array<{ role: string; content: string }>; format?: unknown }> = [];
const savedEnv: Record<string, string | undefined> = {};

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
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          messages: Array<{ role: string; content: string }>;
          format?: unknown;
        };
        calls.push({ messages: body.messages, format: body.format });
        const content = replies.shift();
        if (content === undefined) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'sem resposta simulada' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: { content } }));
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

  const imported = await post('/api/import/pgn', { pgn: PGN, playerColor: 'w' });
  expect(imported.statusCode).toBe(201);
  const gameId = imported.json().game.id as string;
  const started = await post(`/api/games/${gameId}/analysis`, { depth: 4, movetimeMs: 20, multipv: 2 });
  expect(started.statusCode).toBe(202);
  analysisId = started.json().id as string;
  await waitDone(analysisId);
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

describe('relatório pós-partida com Ollama local (simulado)', () => {
  it('valida o contrato JSON, salva a narrativa e reaproveita o cache sem chamar o modelo de novo', async () => {
    replies.length = 0;
    calls.length = 0;
    replies.push(JSON.stringify(NARRATIVE));

    const generated = await post(`/api/analyses/${analysisId}/report`, {});
    expect(generated.statusCode, generated.body).toBe(200);
    const body = generated.json();
    expect(body).toMatchObject({
      analysisId,
      source: 'stockfish+ollama',
      aiStatus: 'generated',
      model: 'fake-model:1b',
      aiError: null,
      narrative: {
        summary: NARRATIVE.resumoGeral,
        diagnosis: NARRATIVE.diagnosticoPrincipal,
        pedagogy: NARRATIVE.explicacaoPedagogica,
        actionPlan: NARRATIVE.planoAcao,
      },
    });
    expect(body.facts.accuracy).toBeTypeOf('number');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.format).toBeTruthy();
    expect(calls[0]!.messages.some((message) => message.role === 'user' && message.content.includes('fatos_verificados'))).toBe(true);

    const cached = await post(`/api/analyses/${analysisId}/report`, {});
    expect(cached.statusCode).toBe(200);
    expect(cached.json()).toEqual(body);
    expect(calls).toHaveLength(1);

    const stored = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/report` });
    expect(stored.statusCode).toBe(200);
    expect(stored.json()).toEqual(body);

    const updated = { ...NARRATIVE, resumoGeral: 'Resumo atualizado depois de pedir uma nova narrativa para a mesma partida analisada.' };
    replies.push(JSON.stringify(updated));
    const forced = await post(`/api/analyses/${analysisId}/report`, { force: true });
    expect(forced.statusCode).toBe(200);
    expect(forced.json().narrative.summary).toBe(updated.resumoGeral);
    expect(calls).toHaveLength(2);
    expect((await post('/api/analyses/inexistente/report', {})).statusCode).toBe(404);
  });

  it('rejeita números e lances fora dos fatos, cai no determinístico e tenta a narrativa de novo depois', async () => {
    replies.length = 0;
    calls.length = 0;
    replies.push(
      JSON.stringify({ ...NARRATIVE, resumoGeral: 'A partida teve 125 erros graves e terminou com o rei exposto.' }),
      JSON.stringify({ ...NARRATIVE, planoAcao: 'Treine defesa com o lance Kh8 e revise os momentos críticos antes de jogar outra.' }),
    );

    const fallback = await post(`/api/analyses/${analysisId}/report`, { force: true });
    expect(fallback.statusCode, fallback.body).toBe(200);
    const report = fallback.json();
    expect(report.source).toBe('stockfish-deterministic');
    expect(report.aiStatus).toBe('unavailable');
    expect(report.model).toBeNull();
    expect(typeof report.aiError).toBe('string');
    expect(report.aiError).toContain('Kh8');
    expect(report.narrative.summary).not.toBe(NARRATIVE.resumoGeral);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.messages.some((message) => message.content.includes('CORREÇÃO OBRIGATÓRIA'))).toBe(false);
    expect(calls[1]!.messages.some((message) => message.role === 'system' && message.content.includes('CORREÇÃO OBRIGATÓRIA'))).toBe(true);

    // Relatório determinístico salvo não impede nova tentativa com o modelo sem force.
    replies.push(JSON.stringify(NARRATIVE));
    const retried = await post(`/api/analyses/${analysisId}/report`, {});
    expect(retried.statusCode).toBe(200);
    expect(retried.json()).toMatchObject({ source: 'stockfish+ollama', aiStatus: 'generated' });
    expect(calls).toHaveLength(3);

    const cached = await post(`/api/analyses/${analysisId}/report`, {});
    expect(cached.statusCode).toBe(200);
    expect(calls).toHaveLength(3);
  });
});
