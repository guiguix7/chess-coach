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
import {
  getOpeningRepertoire,
  setOpeningRepertoire,
  startOpeningQuiz,
  submitOpeningQuizMove,
  type OpeningColor,
} from '../services/openings.js';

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

  const COLORS = ['w', 'b'] as const;

  app.get('/api/training/openings/repertoire', async () => getOpeningRepertoire(db));

  app.put<{ Params: { id: string }; Body: { color: OpeningColor; selected: boolean } }>(
    '/api/training/openings/:id/repertoire',
    {
      schema: {
        params: ID_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['color', 'selected'],
          properties: {
            color: { type: 'string', enum: [...COLORS] },
            selected: { type: 'boolean' },
          },
        },
      },
    },
    async (request) =>
      setOpeningRepertoire(db, request.params.id, request.body.color, request.body.selected),
  );

  app.get<{ Params: { id: string }; Querystring: { color: OpeningColor } }>(
    '/api/training/openings/:id/quiz',
    {
      schema: {
        params: ID_PARAMS,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['color'],
          properties: { color: { type: 'string', enum: [...COLORS] } },
        },
      },
    },
    async (request) => startOpeningQuiz(request.params.id, request.query.color),
  );

  app.post<{
    Params: { id: string };
    Body: { color: OpeningColor; ply: number; san: string };
  }>(
    '/api/training/openings/:id/quiz/move',
    {
      schema: {
        params: ID_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['color', 'ply', 'san'],
          properties: {
            color: { type: 'string', enum: [...COLORS] },
            ply: { type: 'integer', minimum: 0, maximum: 100 },
            san: { type: 'string', minLength: 2, maxLength: 10 },
          },
        },
      },
    },
    async (request) =>
      submitOpeningQuizMove(
        db,
        request.params.id,
        request.body.color,
        request.body.ply,
        request.body.san,
      ),
  );
}
