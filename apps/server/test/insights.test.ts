import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';
import {
  glickoInterval,
  initialGlicko,
  updateGlicko2,
} from '../src/analytics/glicko2.js';

const PGN = `[Event "Teste"]
[White "Brancas"]
[Black "Pretas"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

describe('Glicko-2 interno', () => {
  it('vitória sobe o rating, reduz a incerteza e mantém volatilidade positiva', () => {
    const start = initialGlicko();
    const after = updateGlicko2(start, { rating: 1200, rd: 350 }, 1);
    expect(after.state.rating).toBeGreaterThan(start.rating);
    expect(after.delta).toBeGreaterThan(0);
    expect(after.state.rd).toBeLessThan(start.rd);
    expect(after.state.volatility).toBeGreaterThan(0);
    expect(Number.isFinite(after.state.volatility)).toBe(true);
    const interval = glickoInterval(after.state);
    expect(interval.low).toBeLessThan(after.state.rating);
    expect(interval.high).toBeGreaterThan(after.state.rating);
  });

  it('derrota reduz o rating e empate contra igual praticamente não muda', () => {
    const start = initialGlicko();
    const loss = updateGlicko2(start, { rating: 1200, rd: 350 }, 0);
    expect(loss.state.rating).toBeLessThan(start.rating);
    const draw = updateGlicko2(start, { rating: start.rating, rd: start.rd }, 0.5);
    expect(draw.state.rating).toBeCloseTo(start.rating, 5);
  });
});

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

async function get(url: string) {
  return app.inject({ method: 'GET', url });
}

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

async function patch(url: string, payload: unknown) {
  return app.inject({ method: 'PATCH', url, payload: payload as object });
}

async function waitForAnalysis(id: string, timeoutMs = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const response = await get(`/api/analyses/${id}`);
    const body = response.json();
    if (body.status === 'done') return body;
    if (body.status === 'error') throw new Error(`Análise falhou: ${body.error}`);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error('Tempo esgotado aguardando análise.');
}

describe('Fase 5 — insights, plano, adaptativo e relatório pós-partida', () => {
  it('sem dados retorna ausência explícita em vez de métricas inventadas', async () => {
    const response = await get('/api/stats/insights?from=1970-01-01T00:00:00.000Z');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.rating.current).toBeNull();
    expect(body.trainingRating.current).toBeNull();
    expect(body.radar).toHaveLength(9);
    expect(body.radar.every((entry: { value: number | null; observations: number }) => entry.value === null && entry.observations === 0)).toBe(true);
    expect(body.style.traits.every((trait: { value: number | null }) => trait.value === null)).toBe(true);
    expect(body.trends.ratingHistory).toEqual([]);
    expect(body.sample).toMatchObject({ games: 0, analyzedGames: 0, playerMoves: 0, puzzleAttempts: 0 });
    expect(body.achievements).toMatchObject({ unlocked: 0, total: 8 });
    expect(body.achievements.items.every((item: { unlocked: boolean; progress: number }) => !item.unlocked && item.progress === 0)).toBe(true);
    expect(body.healthyGoals.weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.healthyGoals.weekEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.healthyGoals.items).toHaveLength(4);
    expect(body.healthyGoals.items.every((item: { done: boolean; progress: number }) => !item.done && item.progress === 0)).toBe(true);
  });

  it('valida período inválido', async () => {
    expect((await get('/api/stats/insights?from=nao-e-data')).statusCode).toBe(400);
    expect(
      (await get('/api/stats/insights?from=2026-12-10T00:00:00.000Z&to=2026-12-01T00:00:00.000Z')).statusCode,
    ).toBe(400);
  });

  it('usa análise real do Stockfish para rating, radar, estilo, plano, adaptativo e relatório', async () => {
    const imported = await post('/api/import/pgn', { pgn: PGN, playerColor: 'w' });
    expect(imported.statusCode).toBe(201);
    const gameId = imported.json().game.id as string;
    db.prepare('UPDATE moves SET time_spent_ms = 5000 WHERE game_id = ?').run(gameId);
    const created = await post(`/api/games/${gameId}/analysis`, {
      depth: 4,
      movetimeMs: 20,
      multipv: 2,
    });
    expect(created.statusCode).toBe(202);
    const analysisId = created.json().id as string;
    const analysis = await waitForAnalysis(analysisId);
    expect(analysis.result.moves.length).toBeGreaterThan(0);

    const solved = await post('/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: ['Ra8#'], timeMs: 2000 });
    expect(solved.statusCode).toBe(200);

    const insights = await get('/api/stats/insights?from=1970-01-01T00:00:00.000Z');
    expect(insights.statusCode).toBe(200);
    const body = insights.json();
    expect(body.rating.current).not.toBeNull();
    expect(body.rating.current.games).toBe(1);
    expect(body.rating.history).toHaveLength(1);
    expect(body.rating.scale).toBe('glicko2-internal');
    expect(body.radar).toHaveLength(9);
    expect(body.trainingRating.current).not.toBeNull();
    expect(body.trainingRating.current.attempts).toBe(1);
    const tactical = body.radar.find((entry: { dimension: string }) => entry.dimension === 'tatica');
    expect(tactical.value).toBe(100);
    expect(tactical.previous).toBeNull();
    expect(tactical.delta).toBeNull();
    expect(body.achievements.unlocked).toBeGreaterThanOrEqual(3);
    expect(body.achievements.items.find((item: { id: string }) => item.id === 'primeiro-acerto').unlocked).toBe(true);
    expect(body.healthyGoals.items.find((item: { id: string }) => item.id === 'analisar-uma').done).toBe(true);
    expect(body.radar.some((entry: { value: number | null; dimension: string; period: { from: string; to: string } }) => entry.value !== null && entry.dimension === 'gestaoTempo' && entry.period.from === '1970-01-01T00:00:00.000Z')).toBe(true);
    expect(body.radar.find((entry: { dimension: string }) => entry.dimension === 'gestaoTempo').period.to).toBe(body.period.to);
    expect(body.style.traits).toHaveLength(6);
    expect(body.trends.accuracyByGame).toHaveLength(1);
    expect(body.trends.errorsByPhase).toHaveLength(3);
    expect(body.sample.analyzedGames).toBe(1);

    const past = await get('/api/stats/insights?from=2000-01-01T00:00:00.000Z&to=2000-12-31T23:59:59.999Z');
    expect(past.statusCode).toBe(200);
    expect(past.json().rating.current).toBeNull();
    expect(past.json().trainingRating.current).toBeNull();
    expect(past.json().rating.history).toEqual([]);

    const planResponse = await get('/api/stats/plan');
    expect(planResponse.statusCode).toBe(200);
    const plan = planResponse.json();
    expect(plan.activities).toHaveLength(7);
    expect(plan.weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const activityId = plan.activities[0].id as string;

    const updated = await patch(`/api/stats/plan/activities/${activityId}`, { status: 'done' });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().activities.find((a: { id: string }) => a.id === activityId).status).toBe('done');
    expect(
      (await patch('/api/stats/plan/activities/inexistente', { status: 'done' })).statusCode,
    ).toBe(404);
    expect(
      (await patch(`/api/stats/plan/activities/${activityId}`, { status: 'talvez' })).statusCode,
    ).toBe(400);

    const regenerated = await post('/api/stats/plan/regenerate', {});
    expect(regenerated.statusCode).toBe(200);
    expect(
      regenerated.json().activities.find((a: { id: string }) => a.id === activityId).status,
    ).toBe('todo');

    const adaptive = await get('/api/training/adaptive');
    expect(adaptive.statusCode).toBe(200);
    expect(typeof adaptive.json().reason).toBe('string');
    expect(Array.isArray(adaptive.json().puzzles)).toBe(true);

    const previousUrl = process.env.OLLAMA_URL;
    process.env.OLLAMA_URL = 'http://127.0.0.1:9';
    try {
      const reportResponse = await post(`/api/analyses/${analysisId}/report`, {});
      expect(reportResponse.statusCode).toBe(200);
      const report = reportResponse.json();
      expect(report.analysisId).toBe(analysisId);
      expect(report.source).toBe('stockfish-deterministic');
      expect(report.aiStatus).toBe('unavailable');
      expect(typeof report.facts.accuracy).toBe('number');
      expect(report.facts.mainError).not.toBeNull();
      expect(report.narrative.summary.length).toBeGreaterThan(20);

      const cached = await get(`/api/analyses/${analysisId}/report`);
      expect(cached.statusCode).toBe(200);
      expect(cached.json().id).toBe(report.id);
      expect((await post(`/api/analyses/${analysisId}/report`, { force: true })).statusCode).toBe(200);
      const afterReport = (await get('/api/stats/insights?from=1970-01-01T00:00:00.000Z')).json();
      expect(afterReport.achievements.items.find((item: { id: string }) => item.id === 'primeiro-relatorio').unlocked).toBe(true);
      expect(afterReport.achievements.unlocked).toBeGreaterThanOrEqual(4);
      expect(afterReport.healthyGoals.items.find((item: { id: string }) => item.id === 'gerar-um-relatorio').done).toBe(true);
    } finally {
      if (previousUrl === undefined) delete process.env.OLLAMA_URL;
      else process.env.OLLAMA_URL = previousUrl;
    }

    expect((await get('/api/analyses/nao-existe/report')).statusCode).toBe(404);
    expect((await post('/api/analyses/nao-existe/report', {})).statusCode).toBe(404);
  });
});
