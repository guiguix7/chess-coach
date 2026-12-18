import { afterAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { buildApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { ENGINE_LEVELS, findEngineBinary, stockfish } from '../src/engine/stockfish.js';
import { START_FEN } from '../src/services/games.js';

afterAll(() => {
  stockfish.dispose();
});

function assertLegalUci(fen: string, uci: string): void {
  const chess = new Chess(fen);
  const move = chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4],
  });
  expect(move).toBeTruthy();
}

function level(elo: number) {
  const found = ENGINE_LEVELS.find((item) => item.elo === elo);
  if (!found) throw new Error(`Nível ausente: ${elo}`);
  return found;
}

describe('Stockfish real via UCI', () => {
  it('localiza o binário do motor', () => {
    expect(findEngineBinary()).toBeTruthy();
    expect(stockfish.status.available).toBe(true);
  });

  it('responde lance legal no nível Aprendiz usando Skill Level', async () => {
    const result = await stockfish.bestMove(START_FEN, level(400));
    assertLegalUci(START_FEN, result.bestMove);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(50);
    expect(stockfish.status.running).toBe(true);
    expect(stockfish.status.version).toMatch(/Stockfish/i);
  }, 30000);

  it('responde lance legal no nível Intermediário usando UCI_Elo', async () => {
    const fenAfterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const result = await stockfish.bestMove(fenAfterE4, level(1500));
    assertLegalUci(fenAfterE4, result.bestMove);
  }, 30000);

  it('serializa chamadas concorrentes sem corromper o protocolo', async () => {
    const [first, second, third] = await Promise.all([
      stockfish.bestMove(START_FEN, level(800)),
      stockfish.bestMove('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', level(800)),
      stockfish.bestMove('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', level(800)),
    ]);
    assertLegalUci(START_FEN, first.bestMove);
    assertLegalUci('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', second.bestMove);
    assertLegalUci('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', third.bestMove);
  }, 30000);

  it('atende /api/engine/move com lance legal', async () => {
    const db = openDatabase(':memory:');
    const app = await buildApp(db, { logger: false });
    await app.ready();
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/engine/move',
        payload: { fen: START_FEN, level: 800 },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.level).toBe(800);
      assertLegalUci(START_FEN, body.bestMove);
    } finally {
      await app.close();
      db.close();
    }
  }, 30000);
});
