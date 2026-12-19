import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';

let app: FastifyInstance;
let db: Db;

beforeAll(async () => {
  db = openDatabase(':memory:');
  app = await buildApp(db, { logger: false });
  await app.ready();
});

afterAll(async () => {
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

describe('estatísticas reais (Fase 5)', () => {
  it('começa zerada e sem métricas inventadas', async () => {
    const response = await get('/api/stats/overview');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.games).toMatchObject({
      total: 0,
      finished: 0,
      inProgress: 0,
      wins: 0,
      draws: 0,
      losses: 0,
    });
    expect(body.games.byColor).toEqual([
      { color: 'w', games: 0, wins: 0, draws: 0, losses: 0 },
      { color: 'b', games: 0, wins: 0, draws: 0, losses: 0 },
    ]);
    expect(body.games.byLevel).toEqual([]);
    expect(body.analysis).toMatchObject({
      analyzedGames: 0,
      playerMoves: 0,
      averageAccuracy: null,
      averageCpLoss: null,
      errors: { inaccuracy: 0, mistake: 0, blunder: 0, decisiveBlunder: 0 },
    });
    expect(body.analysis.byPhase.map((item: { phase: string }) => item.phase)).toEqual([
      'opening',
      'middlegame',
      'endgame',
    ]);
    expect(body.analysis.byPhase.every((item: { accuracy: number | null }) => item.accuracy === null)).toBe(true);
    expect(body.training).toMatchObject({
      attempts: 0,
      correct: 0,
      wrong: 0,
      accuracy: null,
      averageTimeMs: null,
      activeDays: 0,
      currentStreakDays: 0,
      byCategory: [],
    });
    expect(body.activity).toHaveLength(8);
    expect(body.activity.every((week: { games: number; analyses: number; trainingAttempts: number }) => week.games === 0 && week.analyses === 0 && week.trainingAttempts === 0)).toBe(true);
    expect(body.timeline).toEqual([]);
  });

  it('reflete partidas, análise real e treino sem números fictícios', async () => {
    // Partida 1: importada, vitória das brancas (jogador de brancas), analisada.
    const imported = await post('/api/import/pgn', {
      pgn: '[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
      playerColor: 'w',
    });
    expect(imported.statusCode).toBe(201);
    const gameId = imported.json().game.id as string;
    const started = await post(`/api/games/${gameId}/analysis`, { depth: 4, movetimeMs: 20, multipv: 2 });
    expect(started.statusCode).toBe(202);
    const analysis = await waitForAnalysis(started.json().id);

    // Partida 2: mesma PGN, jogador de pretas (derrota).
    const importedLoss = await post('/api/import/pgn', {
      pgn: '[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
      playerColor: 'b',
    });
    expect(importedLoss.statusCode).toBe(201);

    // Partida 3: contra o motor, em andamento.
    const created = await post('/api/games', { playerColor: 'w', engineLevel: 800 });
    expect(created.statusCode).toBe(201);

    // Treino: um acerto no mate em um.
    const solved = await post('/api/training/puzzles/curated:mate-torre-fila-8/move', {
      moves: ['Ra8#'],
      timeMs: 2000,
    });
    expect(solved.statusCode).toBe(200);
    expect(solved.json().status).toBe('solved');

    const body = (await get('/api/stats/overview')).json();
    expect(body.games).toMatchObject({
      total: 3,
      finished: 2,
      inProgress: 1,
      wins: 1,
      draws: 0,
      losses: 1,
    });
    expect(body.games.byColor).toEqual([
      { color: 'w', games: 2, wins: 1, draws: 0, losses: 0 },
      { color: 'b', games: 1, wins: 0, draws: 0, losses: 1 },
    ]);
    expect(body.games.byLevel).toEqual([
      {
        elo: null,
        label: 'Sem nível',
        calibrated: false,
        games: 2,
        wins: 1,
        draws: 0,
        losses: 1,
        scorePct: 50,
      },
      {
        elo: 800,
        label: 'Casual',
        calibrated: false,
        games: 1,
        wins: 0,
        draws: 0,
        losses: 0,
        scorePct: null,
      },
    ]);

    // Análise: confere contra o relatório real do Stockfish.
    const playerSummary = analysis.result.summary.white;
    const playerMoves = analysis.result.moves.filter((move: { side: string }) => move.side === 'w');
    expect(body.analysis.analyzedGames).toBe(1);
    expect(body.analysis.playerMoves).toBe(playerSummary.moves);
    expect(body.analysis.averageAccuracy).toBe(playerSummary.accuracy);
    expect(body.analysis.averageCpLoss).toBe(playerSummary.averageCpLoss);
    expect(body.analysis.errors).toMatchObject({
      inaccuracy: playerSummary.counts.inaccuracy,
      mistake: playerSummary.counts.mistake,
      blunder: playerSummary.counts.blunder,
      decisiveBlunder: playerSummary.counts['decisive-blunder'],
    });
    expect(
      body.analysis.byPhase.reduce((sum: number, item: { moves: number }) => sum + item.moves, 0),
    ).toBe(playerMoves.length);
    const opening = body.analysis.byPhase.find((item: { phase: string }) => item.phase === 'opening');
    expect(opening.moves).toBeGreaterThan(0);
    expect(typeof opening.accuracy).toBe('number');

    // Treino.
    expect(body.training).toMatchObject({
      attempts: 1,
      correct: 1,
      wrong: 0,
      accuracy: 100,
      averageTimeMs: 2000,
      activeDays: 1,
      currentStreakDays: 1,
    });
    expect(body.training.byCategory).toEqual([
      { category: 'mate-em-1', label: 'Mate em um', attempts: 1, correct: 1, accuracy: 100 },
    ]);

    // Atividade: a semana atual (último bloco) contém os eventos de hoje.
    const currentWeek = body.activity[body.activity.length - 1];
    expect(currentWeek.games).toBe(3);
    expect(currentWeek.analyses).toBe(1);
    expect(currentWeek.trainingAttempts).toBe(1);

    // Linha do tempo: só partidas finalizadas, com resultado do ponto de vista do jogador.
    expect(body.timeline).toHaveLength(2);
    const timelineGame = body.timeline.find((item: { gameId: string }) => item.gameId === gameId);
    expect(timelineGame).toMatchObject({
      resultForPlayer: 'win',
      playerColor: 'w',
      playerAccuracy: playerSummary.accuracy,
      hasAnalysis: true,
      engineLevel: null,
    });
    expect(timelineGame.title).toContain('x');
    expect(
      body.timeline.some((item: { resultForPlayer: string }) => item.resultForPlayer === 'loss'),
    ).toBe(true);
  });
});
