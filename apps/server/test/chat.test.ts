import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';

type FakeMode = 'ok' | 'fail500' | 'failMidStream';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let fakeServer: Server;
let fakeUrl = '';
let mode: FakeMode = 'ok';
const chatCalls: Array<{
  messages: Array<{ role: string; content: string }>;
  format?: unknown;
  stream?: boolean;
}> = [];
const savedEnv: Record<string, string | undefined> = {};
let gameId = '';
let analysisId = '';

function replyContent(userText: string): string {
  return `Treinador de teste: recebi a mensagem "${userText}".`;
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
          stream?: boolean;
        };
        chatCalls.push({ messages: body.messages, format: body.format, stream: body.stream });
        if (mode === 'fail500') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'falha simulada' }));
          return;
        }
        const lastUser = [...body.messages].reverse().find((message) => message.role === 'user');
        if (body.stream) {
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
          if (mode === 'failMidStream') {
            res.write(`${JSON.stringify({ message: { content: 'parcial ' }, done: false })}\n`);
            res.write(`${JSON.stringify({ error: 'falha simulada no meio' })}\n`);
            res.end();
            return;
          }
          const full = replyContent(lastUser?.content ?? '');
          const split = Math.ceil(full.length / 2);
          res.write(`${JSON.stringify({ message: { content: full.slice(0, split) }, done: false })}\n`);
          res.write(`${JSON.stringify({ message: { content: full.slice(split) }, done: false })}\n`);
          res.write(`${JSON.stringify({ message: { content: '' }, done: true })}\n`);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: { content: replyContent(lastUser?.content ?? '') } }));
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

  // Partida importada com análise concluída para testar o contexto anexado.
  const imported = await post('/api/import/pgn', {
    pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
    playerColor: 'w',
  });
  expect(imported.statusCode).toBe(201);
  gameId = imported.json().game.id;
  const started = await post(`/api/games/${gameId}/analysis`, { depth: 4, movetimeMs: 20, multipv: 2 });
  expect(started.statusCode).toBe(202);
  analysisId = started.json().id;
  await waitDone(analysisId);
});

beforeEach(() => {
  mode = 'ok';
  chatCalls.length = 0;
  process.env.OLLAMA_URL = fakeUrl;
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

describe('chat do treinador com Ollama local (simulado)', () => {
  it('cria conversa sem contexto, valida a partida e lista conversas', async () => {
    const empty = await app.inject({ method: 'GET', url: '/api/coach/chat/conversations' });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual([]);

    const created = await post('/api/coach/chat/conversations', {});
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body).toMatchObject({ title: 'Nova conversa', gameId: null, model: null, messages: [] });

    const badGame = await post('/api/coach/chat/conversations', { gameId: 'nao-existe' });
    expect(badGame.statusCode).toBe(404);

    const list = (await app.inject({ method: 'GET', url: '/api/coach/chat/conversations' })).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: body.id, messageCount: 0 });
  });

  it('envia mensagem, persiste o histórico e envia sistema com fatos da partida e da análise', async () => {
    const created = await post('/api/coach/chat/conversations', { gameId });
    expect(created.statusCode).toBe(201);
    const conversationId = created.json().id;

    const sent = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'Onde eu errei nesta partida?',
    });
    expect(sent.statusCode, sent.body).toBe(200);
    const detail = sent.json();
    expect(detail.model).toBe('fake-model:1b');
    expect(detail.title).toBe('Onde eu errei nesta partida?');
    expect(detail.messageCount).toBe(2);
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[0]).toMatchObject({ role: 'user', content: 'Onde eu errei nesta partida?' });
    expect(detail.messages[1]).toMatchObject({
      role: 'assistant',
      model: 'fake-model:1b',
      content: replyContent('Onde eu errei nesta partida?'),
    });

    expect(chatCalls).toHaveLength(1);
    const call = chatCalls[0]!;
    expect(call.format).toBeUndefined();
    expect(call.messages.map((message) => message.role)).toEqual(['system', 'user']);
    const system = call.messages[0]!.content;
    expect(system).toContain('treinador de xadrez do ChessCoach');
    expect(system).toContain(`partida_id: ${gameId}`);
    expect(system).toContain('jogador_controla: brancas');
    expect(system).toContain('analise_mais_recente: precisão do jogador');
    expect(system).toContain('momentos_criticos_do_jogador');
    expect(system).toContain('Qxf7#');

    // Segunda mensagem: o histórico anterior vai junto.
    const second = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'E como treino isso?',
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().messages).toHaveLength(4);
    expect(chatCalls).toHaveLength(2);
    expect(chatCalls[1]!.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(chatCalls[1]!.messages[1]!.content).toBe('Onde eu errei nesta partida?');
    expect(chatCalls[1]!.messages[3]!.content).toBe('E como treino isso?');

    const stored = await app.inject({
      method: 'GET',
      url: `/api/coach/chat/conversations/${conversationId}`,
    });
    expect(stored.statusCode).toBe(200);
    expect(stored.json().messages).toHaveLength(4);
  });

  it('sem partida anexada, o contexto avisa que não há dados do Stockfish', async () => {
    const created = await post('/api/coach/chat/conversations', {});
    const conversationId = created.json().id;
    const sent = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'O que é uma cravada?',
    });
    expect(sent.statusCode).toBe(200);
    const system = chatCalls[0]!.messages[0]!.content;
    expect(system).toContain('Nenhuma partida anexada');
    expect(system).toContain('sem avaliar posições específicas');
  });

  it('rejeita mensagens vazias ou longas demais e não chama o modelo', async () => {
    const created = await post('/api/coach/chat/conversations', {});
    const conversationId = created.json().id;

    const blank = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: '   ',
    });
    expect(blank.statusCode).toBe(400);
    const long = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'a'.repeat(2001),
    });
    expect(long.statusCode).toBe(400);
    const extra = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'oi',
      hack: true,
    });
    expect(extra.statusCode).toBe(400);
    const missing = await post('/api/coach/chat/conversations/nao-existe/messages', {
      content: 'oi',
    });
    expect(missing.statusCode).toBe(404);
    expect(chatCalls).toHaveLength(0);
  });

  it('falha do Ollama devolve erro e remove a mensagem pendente', async () => {
    const created = await post('/api/coach/chat/conversations', {});
    const conversationId = created.json().id;
    mode = 'fail500';
    const failed = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'Olá, treinador',
    });
    expect(failed.statusCode).toBe(502);
    expect(failed.json().error).toContain('HTTP 500');
    const detail = (
      await app.inject({ method: 'GET', url: `/api/coach/chat/conversations/${conversationId}` })
    ).json();
    expect(detail.messages).toEqual([]);
    expect(detail.title).toBe('Nova conversa');

    // Ollama fora do ar: 503 com mensagem clara, sem deixar mensagem pendente.
    mode = 'ok';
    chatCalls.length = 0;
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const closedPort = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    process.env.OLLAMA_URL = `http://127.0.0.1:${closedPort}`;
    const offline = await post(`/api/coach/chat/conversations/${conversationId}/messages`, {
      content: 'Olá de novo',
    });
    expect(offline.statusCode).toBe(503);
    expect(offline.json().error).toMatch(/Ollama/i);
    expect(chatCalls).toHaveLength(0);
    const after = (
      await app.inject({ method: 'GET', url: `/api/coach/chat/conversations/${conversationId}` })
    ).json();
    expect(after.messages).toEqual([]);
    process.env.OLLAMA_URL = fakeUrl;
  });

  it('faz streaming em NDJSON, persiste a resposta completa e envia stream:true ao Ollama', async () => {
    const created = await post('/api/coach/chat/conversations', {});
    const conversationId = created.json().id;
    const sent = await post(`/api/coach/chat/conversations/${conversationId}/messages/stream`, {
      content: 'Como melhorar minha defesa?',
    });
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.headers['content-type']).toContain('application/x-ndjson');
    const events = sent.body
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const deltas = events.filter((event) => event.type === 'delta');
    expect(deltas.length).toBe(2);
    expect(deltas.map((event) => event.content).join('')).toBe(
      replyContent('Como melhorar minha defesa?'),
    );
    const done = events.at(-1)!;
    expect(done.type).toBe('done');
    const detail = done.conversation as {
      title: string;
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(detail.title).toBe('Como melhorar minha defesa?');
    expect(detail.model).toBe('fake-model:1b');
    expect(detail.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(detail.messages[1]!.content).toBe(replyContent('Como melhorar minha defesa?'));
    expect(chatCalls).toHaveLength(1);
    expect(chatCalls[0]!.stream).toBe(true);

    const stored = await app.inject({
      method: 'GET',
      url: `/api/coach/chat/conversations/${conversationId}`,
    });
    expect(stored.json().messages).toHaveLength(2);
  });

  it('erro no meio do streaming envia evento de erro e remove a mensagem pendente', async () => {
    const created = await post('/api/coach/chat/conversations', {});
    const conversationId = created.json().id;
    mode = 'failMidStream';
    const sent = await post(`/api/coach/chat/conversations/${conversationId}/messages/stream`, {
      content: 'Pergunta que falha no meio',
    });
    expect(sent.statusCode).toBe(200);
    const events = sent.body
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(events[0]).toMatchObject({ type: 'delta', content: 'parcial ' });
    expect(events.at(-1)).toMatchObject({ type: 'error' });
    expect(String(events.at(-1)!.error)).toContain('falha simulada no meio');
    const detail = (
      await app.inject({ method: 'GET', url: `/api/coach/chat/conversations/${conversationId}` })
    ).json();
    expect(detail.messages).toEqual([]);
    expect(detail.title).toBe('Nova conversa');
  });

  it('streaming valida mensagens vazias ou longas antes de iniciar', async () => {
    const created = await post('/api/coach/chat/conversations', {});
    const conversationId = created.json().id;
    const blank = await post(`/api/coach/chat/conversations/${conversationId}/messages/stream`, {
      content: '   ',
    });
    expect(blank.statusCode).toBe(400);
    expect(blank.json().error).toContain('Escreva uma mensagem');
    const long = await post(`/api/coach/chat/conversations/${conversationId}/messages/stream`, {
      content: 'a'.repeat(2001),
    });
    expect(long.statusCode).toBe(400);
    expect(chatCalls).toHaveLength(0);
  });

  it('remove conversa e responde 404 depois', async () => {
    const created = await post('/api/coach/chat/conversations', { title: 'Conversa para apagar' });
    const conversationId = created.json().id;
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/coach/chat/conversations/${conversationId}`,
    });
    expect(removed.statusCode).toBe(204);
    const missing = await app.inject({
      method: 'GET',
      url: `/api/coach/chat/conversations/${conversationId}`,
    });
    expect(missing.statusCode).toBe(404);
    const missingDelete = await app.inject({
      method: 'DELETE',
      url: `/api/coach/chat/conversations/${conversationId}`,
    });
    expect(missingDelete.statusCode).toBe(404);
  });
});
