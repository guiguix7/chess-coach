import type { FastifyInstance } from 'fastify';
import { getOllamaStatus } from '../ai/ollama.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { explainMove, getStoredExplanation } from '../services/coach.js';

const ANALYSIS_PARAMS = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', minLength: 1 } },
} as const;

interface ExplainBody {
  ply: number;
  force?: boolean;
}

export function registerCoachRoutes(app: FastifyInstance, db: Db): void {
  app.get('/api/coach/status', async () => getOllamaStatus());

  app.post<{ Params: { id: string }; Body: ExplainBody }>(
    '/api/analyses/:id/explain',
    {
      schema: {
        params: ANALYSIS_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['ply'],
          properties: {
            ply: { type: 'integer', minimum: 1, maximum: 1000 },
            force: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const controller = new AbortController();
      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded) controller.abort();
      });
      try {
        return await explainMove(db, request.params.id, request.body.ply, {
          force: request.body.force,
          signal: controller.signal,
        });
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 408) {
          throw new AppError(408, 'Geração de explicação cancelada.');
        }
        throw error;
      }
    },
  );

  app.get<{ Params: { id: string; ply: string } }>(
    '/api/analyses/:id/explain/:ply',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id', 'ply'],
          properties: {
            id: { type: 'string', minLength: 1 },
            ply: { type: 'string', pattern: '^[0-9]+$' },
          },
        },
      },
    },
    async (request) => {
      const ply = Number(request.params.ply);
      return getStoredExplanation(db, request.params.id, ply);
    },
  );
}
