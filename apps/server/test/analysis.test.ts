import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';

let app: FastifyInstance;
let db: Db;

beforeAll(async () => {
  db = openDatabase(':memory:');
  app = await buildApp(db, { logger: false });
  await app.ready();
});

afterAll(async () => {
  await waitForAnalysisIdle();
  await app.close();
  stockfish.dispose();
  db.close();
});

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

async function createScholarMateGame(): Promise<string> {
  const created = await post('/api/games', { playerColor: 'w', engineLevel: 800 });
  expect(created.statusCode).toBe(201);
  const id = created.json().id as string;
  const sequence: Array<{ san: string; by: 'player' | 'engine' }> = [
    { san: 'e4', by: 'player' },
    { san: 'e5', by: 'engine' },
    { san: 'Qh5', by: 'player' },
    { san: 'Nc6', by: 'engine' },
    { san: 'Bc4', by: 'player' },
    { san: 'Nf6', by: 'engine' },
    { san: 'Qxf7#', by: 'player' },
  ];
  for (const move of sequence) {
    const response = await post(`/api/games/${id}/moves`, move);
    expect(response.statusCode, response.body).toBe(200);
  }
  const detail = await app.inject({ method: 'GET', url: `/api/games/${id}` });
  expect(detail.json().status.reason).toBe('checkmate');
  return id;
}

async function waitForStatus(id: string, statuses: string[], timeoutMs = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const response = await app.inject({ method: 'GET', url: `/api/analyses/${id}` });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    if (statuses.includes(body.status)) return body;
    if (body.status === 'error') throw new Error(`Análise falhou: ${body.error}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error('Tempo esgotado aguardando análise.');
}

function applyUci(fen: string, uci: string): boolean {
  const chess = new Chess(fen);
  try {
    return Boolean(
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }),
    );
  } catch {
    return false;
  }
}

describe('análise completa com Stockfish real', () => {
  it('analisa a partida, classifica lances e persiste o relatório', async () => {
    const gameId = await createScholarMateGame();
    const request = await post(`/api/games/${gameId}/analysis`, {
      depth: 6,
      movetimeMs: 80,
      multipv: 3,
    });
    expect(request.statusCode).toBe(202);
    const meta = request.json();
    expect(meta.cached).toBe(false);
    expect(meta.status).toBe('queued');
    expect(meta.params).toEqual({ depth: 6, movetimeMs: 80, multipv: 3 });

    const detail = await waitForStatus(meta.id, ['done']);
    expect(detail.status).toBe('done');
    expect(detail.progress).toBe(8);
    expect(detail.total).toBe(8);
    expect(detail.error).toBeNull();

    const result = detail.result;
    expect(result.version).toBe(1);
    expect(result.gameId).toBe(gameId);
    expect(result.source).toBe('stockfish-uci');
    expect(result.engine).toMatch(/Stockfish/i);
    expect(result.moves).toHaveLength(7);
    expect(result.evaluations).toHaveLength(8);

    for (const move of result.moves) {
      expect(applyUci(move.fenBefore, move.bestMove.uci), `best ${move.bestMove.uci}`).toBe(true);
      expect(move.bestMove.san.length).toBeGreaterThan(0);
      expect(applyUci(move.fenBefore, move.uci)).toBe(true);
      expect(move.alternatives.length).toBeLessThanOrEqual(2);
      for (const alternative of move.alternatives) {
        expect(applyUci(move.fenBefore, alternative.uci), `alt ${alternative.uci}`).toBe(true);
      }
      expect(move.centipawnLoss).toBeGreaterThanOrEqual(0);
      expect(move.accuracy).toBeGreaterThanOrEqual(0);
      expect(move.accuracy).toBeLessThanOrEqual(100);
      expect(move.bestMove.pvSan.length).toBeGreaterThan(0);
    }

    // Avaliações encadeadas: evalAfter de um lance = evalBefore do próximo
    for (let index = 0; index < result.moves.length; index++) {
      expect(result.moves[index].evalBefore).toEqual(result.evaluations[index].evalWhite);
      expect(result.moves[index].evalAfter).toEqual(result.evaluations[index + 1].evalWhite);
    }

    const first = result.moves[0];
    expect(first.san).toBe('e4');
    expect(first.side).toBe('w');
    expect(first.phase).toBe('opening');
    expect(['best', 'excellent', 'very-good', 'good', 'acceptable']).toContain(first.classification);

    const blunder = result.moves[5];
    expect(blunder.san).toBe('Nf6');
    expect(blunder.side).toBe('b');
    expect(blunder.classification).toBe('decisive-blunder');
    expect(blunder.centipawnLoss).toBeGreaterThan(500);
    expect(blunder.bestMove.san).not.toBe('Nf6');

    const mate = result.moves[6];
    expect(mate.san).toBe('Qxf7#');
    expect(mate.classification).toBe('best');
    expect(mate.accuracy).toBe(100);
    expect(mate.tags.check).toBe(true);
    expect(mate.tags.checkmate).toBe(true);
    expect(mate.evalAfter).toEqual({ terminal: 'white-mate' });
    expect(result.evaluations[7].evalWhite).toEqual({ terminal: 'white-mate' });

    expect(result.summary.totalMoves).toBe(7);
    expect(result.summary.white.moves).toBe(4);
    expect(result.summary.black.moves).toBe(3);
    expect(result.summary.white.accuracy).toBeGreaterThan(result.summary.black.accuracy);
    expect(result.summary.white.bestMoves).toBeGreaterThanOrEqual(2);
    expect(result.summary.white.counts.best).toBe(result.summary.white.bestMoves);
    expect(result.summary.criticalMoments.length).toBeGreaterThan(0);
    expect(result.summary.criticalMoments[0].ply).toBe(6);
    expect(result.summary.criticalMoments[0].classification).toBe('decisive-blunder');
  }, 60000);

  it('reutiliza o cache para os mesmos parâmetros e recalcula com force ou parâmetros novos', async () => {
    const games = await app.inject({ method: 'GET', url: '/api/games' });
    const gameId = games.json()[0].id as string;

    const cached = await post(`/api/games/${gameId}/analysis`, { depth: 6, movetimeMs: 80, multipv: 3 });
    expect(cached.statusCode).toBe(200);
    expect(cached.json().cached).toBe(true);
    const listed = await app.inject({ method: 'GET', url: `/api/games/${gameId}/analyses` });
    expect(listed.json().length).toBeGreaterThanOrEqual(1);
    const cachedId = cached.json().id;

    const forced = await post(`/api/games/${gameId}/analysis`, {
      depth: 6,
      movetimeMs: 80,
      multipv: 3,
      force: true,
    });
    expect(forced.statusCode).toBe(202);
    expect(forced.json().cached).toBe(false);
    expect(forced.json().id).not.toBe(cachedId);
    await waitForStatus(forced.json().id, ['done']);

    const different = await post(`/api/games/${gameId}/analysis`, { depth: 6, movetimeMs: 80, multipv: 2 });
    expect(different.statusCode).toBe(202);
    expect(different.json().id).not.toBe(cachedId);
    const differentDetail = await waitForStatus(different.json().id, ['done']);
    expect(differentDetail.result.moves[0].alternatives.length).toBeLessThanOrEqual(1);
  }, 60000);

  it('cancela uma análise em andamento e não publica resultado', async () => {
    const imported = await post('/api/import/pgn', {
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O *',
    });
    expect(imported.statusCode).toBe(201);
    const gameId = imported.json().game.id as string;

    const started = await post(`/api/games/${gameId}/analysis`, { depth: 18, movetimeMs: 300, multipv: 3 });
    expect(started.statusCode).toBe(202);
    const analysisId = started.json().id as string;

    const cancelled = await post(`/api/analyses/${analysisId}/cancel`, {});
    expect(cancelled.statusCode).toBe(200);
    expect(['queued', 'running', 'cancelled']).toContain(cancelled.json().status);

    const detail = await waitForStatus(analysisId, ['cancelled', 'done']);
    expect(detail.status).toBe('cancelled');
    expect(detail.result).toBeNull();
    expect(detail.progress).toBeLessThan(detail.total);

    const secondCancel = await post(`/api/analyses/${analysisId}/cancel`, {});
    expect(secondCancel.statusCode).toBe(200);
    expect(secondCancel.json().status).toBe('cancelled');
  }, 60000);

  it('rejeita partida sem lances, partida inexistente e parâmetros inválidos', async () => {
    const empty = await post('/api/games', { playerColor: 'w', engineLevel: 800 });
    const emptyId = empty.json().id as string;
    const noMoves = await post(`/api/games/${emptyId}/analysis`, {});
    expect(noMoves.statusCode).toBe(400);
    expect(noMoves.json().error).toMatch(/não tem lances/i);

    const missing = await post('/api/games/nao-existe/analysis', {});
    expect(missing.statusCode).toBe(404);

    const games = await app.inject({ method: 'GET', url: '/api/games' });
    const gameId = games.json().find((game: { move_count: number }) => game.move_count > 0).id as string;

    const lowDepth = await post(`/api/games/${gameId}/analysis`, { depth: 3 });
    expect(lowDepth.statusCode).toBe(400);
    const tooLong = await post(`/api/games/${gameId}/analysis`, { movetimeMs: 999999 });
    expect(tooLong.statusCode).toBe(400);
    const extra = await post(`/api/games/${gameId}/analysis`, { hack: true });
    expect(extra.statusCode).toBe(400);

    const missingAnalysis = await app.inject({ method: 'GET', url: '/api/analyses/nao-existe' });
    expect(missingAnalysis.statusCode).toBe(404);
    const missingCancel = await post('/api/analyses/nao-existe/cancel', {});
    expect(missingCancel.statusCode).toBe(404);
    const missingList = await app.inject({ method: 'GET', url: '/api/games/nao-existe/analyses' });
    expect(missingList.statusCode).toBe(404);
  });

  it('não cancela análise já concluída', async () => {
    const games = await app.inject({ method: 'GET', url: '/api/games' });
    const gameId = games.json().find((game: { move_count: number }) => game.move_count === 7).id as string;
    const listed = await app.inject({ method: 'GET', url: `/api/games/${gameId}/analyses` });
    const done = listed.json().find((item: { status: string }) => item.status === 'done');
    expect(done).toBeTruthy();
    const cancel = await post(`/api/analyses/${done.id}/cancel`, {});
    expect(cancel.statusCode).toBe(409);
  });
});
