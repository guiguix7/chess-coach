import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import {
  getAdaptiveTraining,
  getInsights,
  getOrCreateWeeklyPlan,
  regenerateWeeklyPlan,
  updatePlanActivity,
  type PlanActivityStatus,
} from '../services/insights.js';
import { statsOverview } from '../services/stats.js';

const PERIOD_QUERY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    from: { type: 'string', minLength: 1, maxLength: 40 },
    to: { type: 'string', minLength: 1, maxLength: 40 },
  },
} as const;

const ACTIVITY_PARAMS = {
  type: 'object',
  required: ['activityId'],
  additionalProperties: false,
  properties: { activityId: { type: 'string', minLength: 1, maxLength: 80 } },
} as const;

const STATUSES = ['todo', 'done', 'skipped'] as const;

export function registerStatsRoutes(app: FastifyInstance, db: Db): void {
  app.get('/api/stats/overview', async () => statsOverview(db));

  app.get<{ Querystring: { from?: string; to?: string } }>(
    '/api/stats/insights',
    { schema: { querystring: PERIOD_QUERY } },
    async (request) => getInsights(db, request.query),
  );

  app.get('/api/stats/plan', async () => getOrCreateWeeklyPlan(db));

  app.post('/api/stats/plan/regenerate', async () => regenerateWeeklyPlan(db));

  app.patch<{ Params: { activityId: string }; Body: { status: PlanActivityStatus } }>(
    '/api/stats/plan/activities/:activityId',
    {
      schema: {
        params: ACTIVITY_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['status'],
          properties: { status: { type: 'string', enum: [...STATUSES] } },
        },
      },
    },
    async (request) => updatePlanActivity(db, request.params.activityId, request.body.status),
  );

  app.get('/api/training/adaptive', async () => getAdaptiveTraining(db));
}
