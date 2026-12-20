import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { OPENINGS } from '../src/training/content.js';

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

beforeEach(() => {
  db.exec('DELETE FROM opening_attempts; DELETE FROM opening_repertoire;');
});

async function get(url: string) {
  return app.inject({ method: 'GET', url });
}

async function put(url: string, payload: unknown) {
  return app.inject({ method: 'PUT', url, payload: payload as object });
}

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

function fenAfter(moves: string[], plies: number): string {
  const chess = new Chess();
  for (const san of moves.slice(0, plies)) chess.move(san);
  return chess.fen();
}

describe('treino de aberturas: repertório pessoal', () => {
  it('começa vazio com todos os lados das aberturas e contagem de lances por lado', async () => {
    const response = await get('/api/training/openings/repertoire');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.items).toHaveLength(OPENINGS.length * 2);
    expect(body.items.every((item: { selected: boolean }) => item.selected === false)).toBe(true);
    expect(body.items.every((item: { attempts: number }) => item.attempts === 0)).toBe(true);
    expect(body.totals).toEqual({ selected: 0, attempts: 0, correct: 0, accuracy: null });

    const italianaWhite = body.items.find(
      (item: { openingId: string; color: string }) =>
        item.openingId === 'italiana' && item.color === 'w',
    );
    const italianaBlack = body.items.find(
      (item: { openingId: string; color: string }) =>
        item.openingId === 'italiana' && item.color === 'b',
    );
    expect(italianaWhite).toMatchObject({ steps: 3, selected: false, accuracy: null });
    expect(italianaBlack).toMatchObject({ steps: 2, selected: false, accuracy: null });
  });

  it('marca, desmarca e persiste os lados escolhidos', async () => {
    const selected = await put('/api/training/openings/italiana/repertoire', {
      color: 'w',
      selected: true,
    });
    expect(selected.statusCode).toBe(200);
    expect(selected.json().totals.selected).toBe(1);
    expect(
      selected
        .json()
        .items.find(
          (item: { openingId: string; color: string }) =>
            item.openingId === 'italiana' && item.color === 'w',
        ).selected,
    ).toBe(true);

    const repeated = await put('/api/training/openings/italiana/repertoire', {
      color: 'w',
      selected: true,
    });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json().totals.selected).toBe(1);

    const overview = await get('/api/training/openings/repertoire');
    expect(overview.json().totals.selected).toBe(1);

    const removed = await put('/api/training/openings/italiana/repertoire', {
      color: 'w',
      selected: false,
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().totals.selected).toBe(0);
    expect(
      removed
        .json()
        .items.find(
          (item: { openingId: string; color: string }) =>
            item.openingId === 'italiana' && item.color === 'w',
        ).selected,
    ).toBe(false);
  });

  it('recusa abertura inexistente, cor inválida e corpo com campos extras', async () => {
    const missing = await put('/api/training/openings/inexistente/repertoire', {
      color: 'w',
      selected: true,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe('Abertura não encontrada.');

    const invalidColor = await put('/api/training/openings/italiana/repertoire', {
      color: 'x',
      selected: true,
    });
    expect(invalidColor.statusCode).toBe(400);

    const extra = await put('/api/training/openings/italiana/repertoire', {
      color: 'w',
      selected: true,
      extra: 1,
    });
    expect(extra.statusCode).toBe(400);
  });
});

describe('treino de aberturas: quiz lance a lance', () => {
  it('inicia o quiz sem revelar a solução e valida entrada', async () => {
    const white = await get('/api/training/openings/italiana/quiz?color=w');
    expect(white.statusCode).toBe(200);
    const whiteBody = white.json();
    expect(whiteBody).toMatchObject({
      openingId: 'italiana',
      name: 'Abertura Italiana',
      color: 'w',
      ply: 0,
      step: 1,
      totalSteps: 3,
      fen: new Chess().fen(),
      lastMoveUci: null,
      prompt: 'Qual é o próximo lance das brancas?',
    });
    expect(whiteBody.expected).toBeUndefined();
    expect(whiteBody.moves).toBeUndefined();

    const black = await get('/api/training/openings/italiana/quiz?color=b');
    expect(black.statusCode).toBe(200);
    expect(black.json()).toMatchObject({
      color: 'b',
      ply: 1,
      step: 1,
      totalSteps: 2,
      fen: fenAfter(['e4'], 1),
      lastMoveUci: 'e2e4',
      prompt: 'Qual é o próximo lance das pretas?',
    });

    const missing = await get('/api/training/openings/inexistente/quiz?color=w');
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe('Abertura não encontrada.');

    const badColor = await get('/api/training/openings/italiana/quiz?color=x');
    expect(badColor.statusCode).toBe(400);

    const noColor = await get('/api/training/openings/italiana/quiz');
    expect(noColor.statusCode).toBe(400);
  });

  it('registra erro e acerto no fluxo completo da Italiana com as brancas', async () => {
    const wrong = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 0,
      san: 'd4',
    });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json()).toMatchObject({
      correct: false,
      expected: 'e4',
      played: 'd4',
      completed: false,
      stats: { attempts: 1, correct: 0, accuracy: 0 },
    });
    expect(wrong.json().next).toMatchObject({ ply: 0, step: 1, fen: new Chess().fen() });

    const first = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 0,
      san: 'e4',
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      correct: true,
      expected: 'e4',
      played: 'e4',
      completed: false,
      stats: { attempts: 2, correct: 1, accuracy: 50 },
    });
    expect(first.json().next).toMatchObject({
      ply: 2,
      step: 2,
      totalSteps: 3,
      fen: fenAfter(['e4', 'e5'], 2),
      lastMoveUci: 'e7e5',
    });

    const second = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 2,
      san: 'Nf3',
    });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({
      correct: true,
      completed: false,
      stats: { attempts: 3, correct: 2, accuracy: 66.7 },
    });
    expect(second.json().next).toMatchObject({
      ply: 4,
      step: 3,
      fen: fenAfter(['e4', 'e5', 'Nf3', 'Nc6'], 4),
      lastMoveUci: 'b8c6',
    });

    const last = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 4,
      san: 'Bc4',
    });
    expect(last.statusCode).toBe(200);
    expect(last.json()).toMatchObject({
      correct: true,
      expected: 'Bc4',
      played: 'Bc4',
      completed: true,
      next: null,
      stats: { attempts: 4, correct: 3, accuracy: 75 },
    });

    const overview = await get('/api/training/openings/repertoire');
    const italianaWhite = overview
      .json()
      .items.find(
        (item: { openingId: string; color: string }) =>
          item.openingId === 'italiana' && item.color === 'w',
      );
    expect(italianaWhite).toMatchObject({ attempts: 4, correct: 3, accuracy: 75 });
  });

  it('recusa lance inválido, lado errado, ply fora da linha e corpo incompleto sem registrar tentativa', async () => {
    const illegal = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 0,
      san: 'e9',
    });
    expect(illegal.statusCode).toBe(400);
    expect(illegal.json().error).toContain('Lance inválido');

    const wrongSide = await post('/api/training/openings/italiana/quiz/move', {
      color: 'b',
      ply: 0,
      san: 'e4',
    });
    expect(wrongSide.statusCode).toBe(400);
    expect(wrongSide.json().error).toBe('Não é a vez deste lado nesta posição.');

    const outOfLine = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 99,
      san: 'Qh5',
    });
    expect(outOfLine.statusCode).toBe(400);

    const missingSan = await post('/api/training/openings/italiana/quiz/move', {
      color: 'w',
      ply: 0,
    });
    expect(missingSan.statusCode).toBe(400);

    const missingOpening = await post('/api/training/openings/inexistente/quiz/move', {
      color: 'w',
      ply: 0,
      san: 'e4',
    });
    expect(missingOpening.statusCode).toBe(404);

    const overview = await get('/api/training/openings/repertoire');
    expect(overview.json().totals.attempts).toBe(0);
  });

  it('percorre todas as aberturas e lados até concluir com lances legais', async () => {
    for (const opening of OPENINGS) {
      for (const color of ['w', 'b'] as const) {
        const start = await get(`/api/training/openings/${opening.id}/quiz?color=${color}`);
        expect(start.statusCode).toBe(200);
        let prompt = start.json();
        let guard = 0;
        while (prompt && guard < 20) {
          expect(prompt.fen).toBe(fenAfter(opening.moves, prompt.ply));
          const san = opening.moves[prompt.ply];
          expect(san).toBeDefined();
          const response = await post(`/api/training/openings/${opening.id}/quiz/move`, {
            color,
            ply: prompt.ply,
            san,
          });
          expect(response.statusCode).toBe(200);
          const result = response.json();
          expect(result.correct).toBe(true);
          expect(result.expected).toBe(san);
          if (result.completed) {
            expect(result.next).toBeNull();
            expect(prompt.step).toBe(prompt.totalSteps);
            prompt = null;
          } else {
            expect(result.next.step).toBe(prompt.step + 1);
            prompt = result.next;
          }
          guard += 1;
        }
        expect(prompt).toBeNull();
        expect(guard).toBeGreaterThan(0);
      }
    }
  });
});
