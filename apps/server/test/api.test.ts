import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';

let db: Db;
let app: FastifyInstance;

beforeAll(async () => {
  db = openDatabase(':memory:');
  app = await buildApp(db, { logger: false });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  db.close();
});

describe('API HTTP', () => {
  it('expõe health com status do motor', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.engine.available).toBe(true);
    expect(body.engine.levels.length).toBeGreaterThanOrEqual(7);
  });

  it('valida a criação de partida', async () => {
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: { playerColor: 'w', engineLevel: 1234 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error).toContain('Nível de motor não suportado');

    const missing = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: { engineLevel: 800 },
    });
    expect(missing.statusCode).toBe(400);

    const extra = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: { playerColor: 'w', engineLevel: 800, hack: true },
    });
    expect(extra.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: { playerColor: 'b', engineLevel: 800, clockInitialMs: 600000, clockIncrementMs: 5000 },
    });
    expect(created.statusCode).toBe(201);
    const game = created.json();
    expect(game.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(game.player_color).toBe('b');
    expect(game.engine_level).toBe(800);
    expect(game.clock_initial_ms).toBe(600000);
  });

  it('conduz uma partida via API e encerra por desistência', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: { playerColor: 'w', engineLevel: 800 },
    });
    const id = created.json().id as string;

    const move = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/moves`,
      payload: { san: 'e4', by: 'player', timeSpentMs: 1200 },
    });
    expect(move.statusCode).toBe(200);
    expect(move.json().move.san).toBe('e4');
    expect(move.json().move.by_side).toBe('player');

    const wrongTurn = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/moves`,
      payload: { san: 'd5', by: 'player' },
    });
    expect(wrongTurn.statusCode).toBe(400);
    expect(wrongTurn.json().error).toBe('Não é a vez do jogador.');

    const illegal = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/moves`,
      payload: { san: 'Qh5', by: 'engine' },
    });
    expect(illegal.statusCode).toBe(400);
    expect(illegal.json().error).toContain('Lance ilegal');

    const engine = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/moves`,
      payload: { san: 'e5', by: 'engine' },
    });
    expect(engine.statusCode).toBe(200);

    const undone = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/undo`,
      payload: { plies: 1 },
    });
    expect(undone.statusCode).toBe(200);
    expect(undone.json().moves).toHaveLength(1);

    const result = await app.inject({
      method: 'PATCH',
      url: `/api/games/${id}/result`,
      payload: { result: '0-1', reason: 'resignation' },
    });
    expect(result.statusCode).toBe(200);
    expect(result.json().result).toBe('0-1');

    const afterEnd = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/moves`,
      payload: { san: 'e5', by: 'engine' },
    });
    expect(afterEnd.statusCode).toBe(409);
  });

  it('importa PGN, exporta PGN e remove partida', async () => {
    const imported = await app.inject({
      method: 'POST',
      url: '/api/import/pgn',
      payload: { pgn: '1. e4 e5 *', playerColor: 'b' },
    });
    expect(imported.statusCode).toBe(201);
    const body = imported.json();
    expect(body.game.mode).toBe('imported');
    expect(body.game.player_color).toBe('b');
    expect(body.moves).toHaveLength(2);

    const id = body.game.id as string;
    expect(body.game.result).toBe('*');

    const pgn = await app.inject({ method: 'GET', url: `/api/games/${id}/pgn` });
    expect(pgn.statusCode).toBe(200);
    expect(pgn.headers['content-type']).toContain('application/x-chess-pgn');
    expect(pgn.body).toContain('1. e4 e5');

    const moveOnImported = await app.inject({
      method: 'POST',
      url: `/api/games/${id}/moves`,
      payload: { san: 'Nf3', by: 'player' },
    });
    expect(moveOnImported.statusCode).toBe(409);

    const removed = await app.inject({ method: 'DELETE', url: `/api/games/${id}` });
    expect(removed.statusCode).toBe(204);
    const gone = await app.inject({ method: 'GET', url: `/api/games/${id}` });
    expect(gone.statusCode).toBe(404);
    expect(gone.json().error).toBe('Partida não encontrada.');
  });

  it('lista partidas com limite validado e responde 404 em rota desconhecida', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/games?limit=1' });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);

    const badLimit = await app.inject({ method: 'GET', url: '/api/games?limit=0' });
    expect(badLimit.statusCode).toBe(400);

    const missing = await app.inject({ method: 'GET', url: '/api/nao-existe' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe('Rota não encontrada.');
  });

  it('rejeita FEN e nível inválidos no endpoint do motor', async () => {
    const badFen = await app.inject({
      method: 'POST',
      url: '/api/engine/move',
      payload: { fen: 'posição-invalida-aqui', level: 800 },
    });
    expect(badFen.statusCode).toBe(400);
    expect(badFen.json().error).toBe('FEN inválida.');

    const badLevel = await app.inject({
      method: 'POST',
      url: '/api/engine/move',
      payload: { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', level: 1234 },
    });
    expect(badLevel.statusCode).toBe(400);
    expect(badLevel.json().error).toBe('Nível de motor não suportado.');
  });
});
