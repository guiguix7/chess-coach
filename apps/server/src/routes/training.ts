import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import {
  getTrainingLibrary,
  giveUpPuzzle,
  listPuzzles,
  seedTrainingContent,
  submitPuzzleMoves,
  trainingOverview,
  type PuzzleFilters,
  type PuzzleSource,
} from '../services/training.js';
import { TRAINING_CATEGORIES, type TrainingCategory } from '../training/puzzles.js';

const ID_PARAMS = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', minLength: 1, maxLength: 120 } },
} as const;

const SOURCES = ['own-error', 'curated'] as const;

interface MoveBody {
  moves: string[];
  timeMs?: number;
}

interface GiveUpBody {
  timeMs?: number;
}

export function registerTrainingRoutes(app: FastifyInstance, db: Db): void {
  seedTrainingContent(db);

  app.get('/api/training/overview', async () => trainingOverview(db));

  app.get<{
    Querystring: { due?: boolean; category?: TrainingCategory; source?: PuzzleSource; limit?: number };
  }>(
    '/api/training/puzzles',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            due: { type: 'boolean' },
            category: { type: 'string', enum: [...TRAINING_CATEGORIES] },
            source: { type: 'string', enum: [...SOURCES] },
            limit: { type: 'integer', minimum: 1, maximum: 200 },
          },
        },
      },
    },
    async (request) => {
      const filters: PuzzleFilters = {};
      if (request.query.due !== undefined) filters.due = request.query.due;
      if (request.query.category !== undefined) filters.category = request.query.category;
      if (request.query.source !== undefined) filters.source = request.query.source;
      if (request.query.limit !== undefined) filters.limit = request.query.limit;
      return listPuzzles(db, filters);
    },
  );

  app.post<{ Params: { id: string }; Body: MoveBody }>(
    '/api/training/puzzles/:id/move',
    {
      schema: {
        params: ID_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['moves'],
          properties: {
            moves: {
              type: 'array',
              minItems: 1,
              maxItems: 40,
              items: { type: 'string', minLength: 2, maxLength: 10 },
            },
            timeMs: { type: 'integer', minimum: 0, maximum: 3600000 },
          },
        },
      },
    },
    async (request) =>
      submitPuzzleMoves(db, request.params.id, request.body.moves, {
        timeMs: request.body.timeMs ?? null,
      }),
  );

  app.post<{ Params: { id: string }; Body: GiveUpBody }>(
    '/api/training/puzzles/:id/give-up',
    {
      schema: {
        params: ID_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            timeMs: { type: 'integer', minimum: 0, maximum: 3600000 },
          },
        },
      },
    },
    async (request) =>
      giveUpPuzzle(db, request.params.id, { timeMs: request.body?.timeMs ?? null }),
  );

  app.get('/api/training/library', async () => getTrainingLibrary());
}
