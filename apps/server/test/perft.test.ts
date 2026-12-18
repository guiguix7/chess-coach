import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';

/**
 * Perft valida a geração de lances legais do motor de regras (chess.js) em
 * posições com roque, en passant, promoções, cravadas e xeques.
 * Valores de referência: https://www.chessprogramming.org/Perft_Results
 */
function perft(chess: Chess, depth: number): number {
  if (depth === 0) return 1;
  const moves = chess.moves({ verbose: true });
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const move of moves) {
    chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    nodes += perft(chess, depth - 1);
    chess.undo();
  }
  return nodes;
}

function count(fen: string, depth: number): number {
  return perft(new Chess(fen), depth);
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('perft — regras de xadrez', () => {
  it('posição inicial', () => {
    expect(count(START, 1)).toBe(20);
    expect(count(START, 2)).toBe(400);
    expect(count(START, 3)).toBe(8902);
    expect(count(START, 4)).toBe(197281);
  }, 30000);

  it('Kiwipete (roques, cravadas e capturas)', () => {
    const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
    expect(count(fen, 1)).toBe(48);
    expect(count(fen, 2)).toBe(2039);
    expect(count(fen, 3)).toBe(97862);
  }, 30000);

  it('posição 3 (en passant e peões)', () => {
    const fen = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
    expect(count(fen, 1)).toBe(14);
    expect(count(fen, 2)).toBe(191);
    expect(count(fen, 3)).toBe(2812);
    expect(count(fen, 4)).toBe(43238);
  }, 30000);

  it('posição 4 (promoções e xeque)', () => {
    const fen = 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1';
    expect(count(fen, 1)).toBe(6);
    expect(count(fen, 2)).toBe(264);
    expect(count(fen, 3)).toBe(9467);
  }, 30000);

  it('posição 5 (variedade de lances)', () => {
    const fen = 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8';
    expect(count(fen, 1)).toBe(44);
    expect(count(fen, 2)).toBe(1486);
    expect(count(fen, 3)).toBe(62379);
  }, 30000);
});
