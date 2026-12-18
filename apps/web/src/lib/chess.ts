import { Chess } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Reconstrói a posição a partir dos lances SAN registrados pelo servidor. */
export function buildChess(sans: string[]): Chess {
  const chess = new Chess();
  for (const san of sans) {
    chess.move(san);
  }
  return chess;
}
