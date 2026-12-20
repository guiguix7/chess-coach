import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { WEB_DIST } from './config.js';
import type { Db } from './db.js';
import { stockfish } from './engine/stockfish.js';
import { AppError } from './errors.js';
import { registerAnalysisRoutes } from './routes/analysis.js';
import { registerCoachRoutes } from './routes/coach.js';
import { registerEngineRoutes } from './routes/engine.js';
import { registerGameRoutes } from './routes/games.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerStatsRoutes } from './routes/stats.js';
import { registerTrainingRoutes } from './routes/training.js';

export async function buildApp(db: Db, options: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    ajv: { customOptions: { removeAdditional: false } },
  });

  app.setErrorHandler((error: unknown, request, reply) => {
    const isAppError = error instanceof AppError;
    const fastifyError = error as { statusCode?: number; message?: string };
    const statusCode = isAppError
      ? error.statusCode
      : fastifyError.statusCode && fastifyError.statusCode >= 400 && fastifyError.statusCode < 600
        ? fastifyError.statusCode
        : 500;

    if (statusCode >= 500 && !isAppError) {
      request.log.error({ err: error }, 'Erro não tratado');
    }
    reply.code(statusCode).send({
      // AppError carrega mensagens públicas; erros inesperados nunca expõem detalhes internos.
      error: isAppError
        ? error.message
        : statusCode >= 500
          ? 'Erro interno do servidor.'
          : (fastifyError.message ?? 'Requisição inválida.'),
    });
  });


  await app.register(cors, {
    origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/],
  });

  app.get('/api/health', async () => ({
    ok: true,
    time: new Date().toISOString(),
    engine: stockfish.status,
  }));

  registerGameRoutes(app, db);
  registerAnalysisRoutes(app, db);
  registerCoachRoutes(app, db);
  registerReportRoutes(app, db);
  registerTrainingRoutes(app, db);
  registerStatsRoutes(app, db);
  registerEngineRoutes(app);

  if (existsSync(WEB_DIST)) {
    await app.register(fastifyStatic, { root: WEB_DIST });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Rota não encontrada.' });
    });
  } else {
    app.setNotFoundHandler((_request, reply) => {
      reply.code(404).send({ error: 'Rota não encontrada.' });
    });
  }

  return app;
}
