import type { FastifyInstance } from 'fastify';
import { ANALYSIS_LIMITS } from '../services/analysis.js';
import {
  cancelAnalysis,
  createAnalysis,
  getAnalysis,
  listGameAnalyses,
  recoverStaleAnalyses,
  type CreateAnalysisInput,
} from '../services/analysis.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';

const ID_PARAMS = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', minLength: 1 } },
} as const;

export function registerAnalysisRoutes(app: FastifyInstance, db: Db): void {
  recoverStaleAnalyses(db);

  app.post<{ Params: { id: string }; Body: CreateAnalysisInput }>(
    '/api/games/:id/analysis',
    {
      schema: {
        params: ID_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            depth: {
              type: 'integer',
              minimum: ANALYSIS_LIMITS.depth.min,
              maximum: ANALYSIS_LIMITS.depth.max,
            },
            movetimeMs: {
              type: 'integer',
              minimum: ANALYSIS_LIMITS.movetimeMs.min,
              maximum: ANALYSIS_LIMITS.movetimeMs.max,
            },
            multipv: {
              type: 'integer',
              minimum: ANALYSIS_LIMITS.multipv.min,
              maximum: ANALYSIS_LIMITS.multipv.max,
            },
            force: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const meta = createAnalysis(db, request.params.id, request.body ?? {});
      return reply.code(meta.cached ? 200 : 202).send(meta);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/analyses/:id',
    { schema: { params: ID_PARAMS } },
    async (request) => {
      const detail = getAnalysis(db, request.params.id);
      if (!detail) throw new AppError(404, 'Análise não encontrada.');
      return detail;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/analyses/:id/cancel',
    { schema: { params: ID_PARAMS } },
    async (request) => cancelAnalysis(db, request.params.id),
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: number } }>(
    '/api/games/:id/analyses',
    {
      schema: {
        params: ID_PARAMS,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
        },
      },
    },
    async (request) => listGameAnalyses(db, request.params.id, request.query.limit ?? 20),
  );
}
