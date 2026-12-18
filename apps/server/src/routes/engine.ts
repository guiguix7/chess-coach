import { Chess } from 'chess.js';
import type { FastifyInstance } from 'fastify';
import { ENGINE_LEVELS, stockfish } from '../engine/stockfish.js';
import { AppError } from '../errors.js';

interface MoveBody {
  fen: string;
  level: number;
}

export function registerEngineRoutes(app: FastifyInstance): void {
  app.get('/api/engine/status', async () => stockfish.status);

  app.post<{ Body: MoveBody }>(
    '/api/engine/move',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['fen', 'level'],
          properties: {
            fen: { type: 'string', minLength: 10, maxLength: 200 },
            level: { type: 'integer', minimum: 400, maximum: 2800 },
          },
        },
      },
    },
    async (request) => {
      try {
        new Chess(request.body.fen);
      } catch {
        throw new AppError(400, 'FEN inválida.');
      }
      const level = ENGINE_LEVELS.find((item) => item.elo === request.body.level);
      if (!level) throw new AppError(400, 'Nível de motor não suportado.');
      const result = await stockfish.bestMove(request.body.fen, level);
      return { ...result, level: level.elo };
    },
  );
}
