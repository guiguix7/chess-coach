import type { FastifyInstance } from 'fastify';
import { getOllamaStatus } from '../ai/ollama.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  sendChatMessage,
  streamChatMessage,
} from '../services/chat.js';
import {
  cancelBatchJob,
  explainMove,
  getBatchJob,
  getLatestBatchJob,
  getStoredExplanation,
  startBatchExplanations,
} from '../services/coach.js';

const ANALYSIS_PARAMS = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', minLength: 1 } },
} as const;

interface ExplainBody {
  ply: number;
  force?: boolean;
}

const CHAT_PARAMS = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', minLength: 1, maxLength: 120 } },
} as const;

interface ChatCreateBody {
  title?: string;
  gameId?: string;
}

interface ChatMessageBody {
  content: string;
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

  app.get('/api/coach/chat/conversations', async () => listConversations(db));

  app.post<{ Body: ChatCreateBody }>(
    '/api/coach/chat/conversations',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 80 },
            gameId: { type: 'string', minLength: 1, maxLength: 120 },
          },
        },
      },
    },
    async (request, reply) => {
      const detail = createConversation(db, {
        title: request.body?.title ?? null,
        gameId: request.body?.gameId ?? null,
      });
      return reply.code(201).send(detail);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/coach/chat/conversations/:id',
    { schema: { params: CHAT_PARAMS } },
    async (request) => getConversation(db, request.params.id),
  );

  app.delete<{ Params: { id: string } }>(
    '/api/coach/chat/conversations/:id',
    { schema: { params: CHAT_PARAMS } },
    async (request, reply) => {
      deleteConversation(db, request.params.id);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { id: string }; Body: ChatMessageBody }>(
    '/api/coach/chat/conversations/:id/messages',
    {
      schema: {
        params: CHAT_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['content'],
          properties: { content: { type: 'string', minLength: 1, maxLength: 2000 } },
        },
      },
    },
    async (request, reply) => {
      const controller = new AbortController();
      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded) controller.abort();
      });
      try {
        return await sendChatMessage(db, request.params.id, request.body.content, {
          signal: controller.signal,
        });
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 408) {
          throw new AppError(408, 'Geração de resposta cancelada.');
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { id: string }; Body: ChatMessageBody }>(
    '/api/coach/chat/conversations/:id/messages/stream',
    {
      schema: {
        params: CHAT_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['content'],
          properties: { content: { type: 'string', minLength: 1, maxLength: 2000 } },
        },
      },
    },
    async (request, reply) => {
      const controller = new AbortController();
      let streaming = false;
      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded) controller.abort();
      });
      const writeEvent = (event: unknown) => {
        if (!reply.raw.writableEnded) reply.raw.write(`${JSON.stringify(event)}\n`);
      };
      try {
        const detail = await streamChatMessage(db, request.params.id, request.body.content, {
          signal: controller.signal,
          onReady: () => {
            streaming = true;
            reply.hijack();
            reply.raw.writeHead(200, {
              'Content-Type': 'application/x-ndjson; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              'X-Accel-Buffering': 'no',
            });
          },
          onDelta: (content) => writeEvent({ type: 'delta', content }),
        });
        writeEvent({ type: 'done', conversation: detail });
        reply.raw.end();
      } catch (error) {
        const message =
          error instanceof AppError
            ? error.statusCode === 408
              ? 'Geração de resposta cancelada.'
              : error.message
            : 'Erro inesperado ao gerar resposta.';
        if (!streaming) {
          if (error instanceof AppError && error.statusCode === 408) {
            throw new AppError(408, 'Geração de resposta cancelada.');
          }
          throw error;
        }
        writeEvent({ type: 'error', error: message });
        reply.raw.end();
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

  app.post<{ Params: { id: string }; Body: { force?: boolean; plies?: number[] } }>(
    '/api/analyses/:id/explanations/batch',
    {
      schema: {
        params: ANALYSIS_PARAMS,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            force: { type: 'boolean' },
            plies: {
              type: 'array',
              minItems: 1,
              maxItems: 1000,
              items: { type: 'integer', minimum: 1, maximum: 1000 },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const job = startBatchExplanations(db, request.params.id, {
        force: request.body?.force,
        plies: request.body?.plies,
      });
      return reply.code(202).send(job);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/analyses/:id/explanations/batch',
    { schema: { params: ANALYSIS_PARAMS } },
    async (request) => ({ job: getLatestBatchJob(db, request.params.id) }),
  );

  app.get<{ Params: { id: string } }>(
    '/api/coach/explanations/batch/:id',
    { schema: { params: CHAT_PARAMS } },
    async (request) => getBatchJob(request.params.id),
  );

  app.post<{ Params: { id: string } }>(
    '/api/coach/explanations/batch/:id/cancel',
    { schema: { params: CHAT_PARAMS } },
    async (request) => cancelBatchJob(request.params.id),
  );
}
