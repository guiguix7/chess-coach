import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import { generateGameReport, getStoredReport } from '../services/reports.js';

const ID_PARAMS = {
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 120 } },
} as const;

interface ReportBody {
  force?: boolean;
}

export function registerReportRoutes(app: FastifyInstance, db: Db): void {
  app.post<{ Params: { id: string }; Body: ReportBody | undefined }>(
    '/api/analyses/:id/report',
    {
      schema: {
        params: ID_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { force: { type: 'boolean' } },
        },
      },
    },
    async (request) =>
      generateGameReport(db, request.params.id, { force: request.body?.force === true }),
  );

  app.get<{ Params: { id: string } }>(
    '/api/analyses/:id/report',
    { schema: { params: ID_PARAMS } },
    async (request) => getStoredReport(db, request.params.id),
  );
}
