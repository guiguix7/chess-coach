import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import { ENGINE_LEVELS } from '../engine/stockfish.js';
import { AppError } from '../errors.js';
import {
  appendMove,
  createGame,
  deleteGame,
  exportPgn,
  getGame,
  importPgn,
  listGames,
  setResult,
  undoPlies,
  type MoveSide,
  type PlayerColor,
  type PgnResult,
} from '../services/games.js';

const COLOR = { type: 'string', enum: ['w', 'b'] } as const;
const RESULT = { type: 'string', enum: ['1-0', '0-1', '1/2-1/2', '*'] } as const;
const MOVE_SIDE = { type: 'string', enum: ['player', 'engine'] } as const;

interface CreateBody {
  playerColor: PlayerColor;
  engineLevel: number;
  clockInitialMs?: number | null;
  clockIncrementMs?: number | null;
}

interface MoveBody {
  san: string;
  by: MoveSide;
  timeSpentMs?: number | null;
}

interface ResultBody {
  result: PgnResult;
  reason: string;
}

interface UndoBody {
  plies: number;
}

interface ImportBody {
  pgn: string;
  playerColor?: PlayerColor;
}

export function registerGameRoutes(app: FastifyInstance, db: Db): void {
  app.post<{ Body: CreateBody }>(
    '/api/games',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['playerColor', 'engineLevel'],
          properties: {
            playerColor: COLOR,
            engineLevel: { type: 'integer', minimum: 400, maximum: 2800 },
            clockInitialMs: { type: ['integer', 'null'], minimum: 30000, maximum: 10800000 },
            clockIncrementMs: { type: ['integer', 'null'], minimum: 0, maximum: 60000 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (!ENGINE_LEVELS.some((level) => level.elo === body.engineLevel)) {
        throw new AppError(400, 'Nível de motor não suportado.');
      }
      const game = createGame(db, body);
      return reply.code(201).send(game);
    },
  );

  app.get<{ Querystring: { limit?: number } }>(
    '/api/games',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { limit: { type: 'integer', minimum: 1, maximum: 500 } },
        },
      },
    },
    async (request) => listGames(db, request.query.limit ?? 100),
  );

  app.get<{ Params: { id: string } }>(
    '/api/games/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 } },
        },
      },
    },
    async (request) => {
      const game = getGame(db, request.params.id);
      if (!game) throw new AppError(404, 'Partida não encontrada.');
      return game;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/games/:id/pgn',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 } },
        },
      },
    },
    async (request, reply) => {
      const pgn = exportPgn(db, request.params.id);
      return reply.type('application/x-chess-pgn; charset=utf-8').send(pgn);
    },
  );

  app.post<{ Params: { id: string }; Body: MoveBody }>(
    '/api/games/:id/moves',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 } },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['san', 'by'],
          properties: {
            san: { type: 'string', minLength: 2, maxLength: 12 },
            by: MOVE_SIDE,
            timeSpentMs: { type: ['integer', 'null'], minimum: 0, maximum: 3600000 },
          },
        },
      },
    },
    async (request) => appendMove(db, request.params.id, request.body),
  );

  app.patch<{ Params: { id: string }; Body: ResultBody }>(
    '/api/games/:id/result',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 } },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['result', 'reason'],
          properties: {
            result: RESULT,
            reason: { type: 'string', minLength: 1, maxLength: 40 },
          },
        },
      },
    },
    async (request) => setResult(db, request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: UndoBody }>(
    '/api/games/:id/undo',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 } },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['plies'],
          properties: { plies: { type: 'integer', minimum: 1, maximum: 20 } },
        },
      },
    },
    async (request) => undoPlies(db, request.params.id, request.body.plies),
  );

  app.delete<{ Params: { id: string } }>(
    '/api/games/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 } },
        },
      },
    },
    async (request, reply) => {
      if (!deleteGame(db, request.params.id)) {
        throw new AppError(404, 'Partida não encontrada.');
      }
      return reply.code(204).send();
    },
  );

  app.post<{ Body: ImportBody }>(
    '/api/import/pgn',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['pgn'],
          properties: {
            pgn: { type: 'string', minLength: 1, maxLength: 1_000_000 },
            playerColor: COLOR,
          },
        },
      },
    },
    async (request, reply) => {
      const result = importPgn(db, request.body.pgn, request.body.playerColor ?? 'w');
      return reply.code(201).send(result);
    },
  );
}
