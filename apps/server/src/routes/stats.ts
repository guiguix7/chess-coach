import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import { statsOverview } from '../services/stats.js';

export function registerStatsRoutes(app: FastifyInstance, db: Db): void {
  app.get('/api/stats/overview', async () => statsOverview(db));
}
