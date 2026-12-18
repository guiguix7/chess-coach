import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { openDatabase, type Db } from '../src/db.js';
import {
  START_FEN,
  appendMove,
  computeStatus,
  createGame,
  deleteGame,
  exportPgn,
  getGame,
  importPgn,
  listGames,
  setResult,
  undoPlies,
} from '../src/services/games.js';

let db: Db;

beforeEach(() => {
  db = openDatabase(':memory:');
});

afterEach(() => {
  db.close();
});

function newGame(playerColor: 'w' | 'b' = 'w') {
  return createGame(db, { playerColor, engineLevel: 800 });
}

describe('partidas e lances', () => {
  it('cria partida com nomes e estado inicial corretos', () => {
    const white = newGame('w');
    expect(white.white_name).toBe('Você');
    expect(white.black_name).toBe('Stockfish');
    expect(white.result).toBeNull();
    expect(white.final_fen).toBe(START_FEN);
    expect(white.move_count).toBe(0);

    const black = newGame('b');
    expect(black.white_name).toBe('Stockfish');
    expect(black.black_name).toBe('Você');
  });

  it('registra lances legais alternados com FEN antes/depois', () => {
    const game = newGame('w');
    const first = appendMove(db, game.id, { san: 'e4', by: 'player' });
    expect(first.move.ply).toBe(1);
    expect(first.move.fen_before).toBe(START_FEN);
    expect(first.move.uci).toBe('e2e4');
    expect(first.status.over).toBe(false);
    expect(first.status.turn).toBe('b');

    const second = appendMove(db, game.id, { san: 'e5', by: 'engine' });
    expect(second.move.ply).toBe(2);
    expect(second.move.fen_before).toBe(first.move.fen_after);
    expect(second.game.move_count).toBe(2);

    const loaded = getGame(db, game.id)!;
    expect(loaded.moves.map((m) => m.san)).toEqual(['e4', 'e5']);
  });

  it('rejeita lance ilegal', () => {
    const game = newGame('w');
    expect(() => appendMove(db, game.id, { san: 'Qh5', by: 'player' })).toThrow(
      'Lance ilegal: Qh5',
    );
    expect(() => appendMove(db, game.id, { san: 'xx', by: 'player' })).toThrow(
      'Lance ilegal: xx',
    );
    expect(() =>
      appendMove(db, game.id, { san: 'e4', by: 'imported' }),
    ).toThrow('Origem de lance inválida');
  });

  it('rejeita lance fora da vez de cada lado', () => {
    const game = newGame('w');
    expect(() => appendMove(db, game.id, { san: 'e4', by: 'engine' })).toThrow(
      'Não é a vez do motor',
    );
    appendMove(db, game.id, { san: 'e4', by: 'player' });
    expect(() => appendMove(db, game.id, { san: 'e5', by: 'player' })).toThrow(
      'Não é a vez do jogador',
    );
    expect(() => appendMove(db, game.id, { san: 'e5', by: 'engine' })).not.toThrow();
    expect(() => appendMove(db, game.id, { san: 'Nf3', by: 'engine' })).toThrow(
      'Não é a vez do motor',
    );
  });

  it('rejeita lances em partida importada e pede análise', () => {
    const { game } = importPgn(db, '1. e4 e5 *');
    expect(() =>
      appendMove(db, game.id, { san: 'Nf3', by: 'player' }),
    ).toThrow('apenas para análise');
  });

  it('detecta xeque-mate automático e bloqueia continuação', () => {
    const game = newGame('w');
    appendMove(db, game.id, { san: 'f3', by: 'player' });
    appendMove(db, game.id, { san: 'e5', by: 'engine' });
    appendMove(db, game.id, { san: 'g4', by: 'player' });
    const mate = appendMove(db, game.id, { san: 'Qh4', by: 'engine' });

    expect(mate.status.over).toBe(true);
    expect(mate.status.result).toBe('0-1');
    expect(mate.status.reason).toBe('checkmate');
    expect(mate.status.check).toBe(true);
    expect(mate.game.result).toBe('0-1');
    expect(mate.game.result_reason).toBe('checkmate');
    expect(() => appendMove(db, game.id, { san: 'e4', by: 'player' })).toThrow(
      'já foi encerrada',
    );
  });

  it('desfaz lances e restaura FEN', () => {
    const game = newGame('w');
    appendMove(db, game.id, { san: 'e4', by: 'player' });
    const second = appendMove(db, game.id, { san: 'e5', by: 'engine' });
    appendMove(db, game.id, { san: 'Nf3', by: 'player' });

    const afterUndo = undoPlies(db, game.id, 1);
    expect(afterUndo.moves.map((m) => m.san)).toEqual(['e4', 'e5']);
    expect(afterUndo.game.final_fen).toBe(second.move.fen_after);
    expect(afterUndo.game.move_count).toBe(2);

    const empty = undoPlies(db, game.id, 5);
    expect(empty.moves).toEqual([]);
    expect(empty.game.final_fen).toBe(START_FEN);
    expect(() => undoPlies(db, game.id, 1)).toThrow('Não há lances');
  });

  it('não permite desfazer partida encerrada', () => {
    const game = newGame('w');
    appendMove(db, game.id, { san: 'e4', by: 'player' });
    setResult(db, game.id, { result: '0-1', reason: 'resignation' });
    expect(() => undoPlies(db, game.id, 1)).toThrow('depois do fim');
  });
});

describe('resultado', () => {
  it('valida resultado e motivo', () => {
    const game = newGame('w');
    expect(() => setResult(db, game.id, { result: '2-0' as never, reason: 'resignation' })).toThrow(
      'Resultado inválido',
    );
    expect(() => setResult(db, game.id, { result: '1-0', reason: 'inventado' })).toThrow(
      'Motivo de término inválido',
    );
    const updated = setResult(db, game.id, { result: '1/2-1/2', reason: 'agreement' });
    expect(updated.result).toBe('1/2-1/2');
    expect(updated.result_reason).toBe('agreement');
  });

  it('é idempotente com o mesmo resultado e conflita com outro', () => {
    const game = newGame('w');
    setResult(db, game.id, { result: '1-0', reason: 'timeout' });
    const same = setResult(db, game.id, { result: '1-0', reason: 'timeout' });
    expect(same.result_reason).toBe('timeout');
    expect(() => setResult(db, game.id, { result: '0-1', reason: 'resignation' })).toThrow(
      'já foi encerrada',
    );
  });

  it('lista, remove e apaga lances em cascata', () => {
    const first = newGame('w');
    const second = newGame('b');
    appendMove(db, first.id, { san: 'e4', by: 'player' });
    expect(listGames(db)).toHaveLength(2);

    expect(deleteGame(db, first.id)).toBe(true);
    expect(deleteGame(db, first.id)).toBe(false);
    expect(getGame(db, first.id)).toBeNull();
    const orphans = db
      .prepare('SELECT COUNT(*) AS total FROM moves WHERE game_id = ?')
      .get(first.id) as { total: number };
    expect(orphans.total).toBe(0);
    expect(listGames(db, 1)).toHaveLength(1);
    expect(listGames(db, 1)[0]!.id).toBe(second.id);
  });
});

describe('PGN', () => {
  it('importa partida com roques e preserva o PGN original', () => {
    const pgn =
      '[Event "Teste"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 6. Bg5 O-O *';
    const { game, moves } = importPgn(db, pgn);
    expect(game.mode).toBe('imported');
    expect(moves).toHaveLength(12);
    expect(moves[6]!.san).toBe('O-O');
    expect(moves[11]!.san).toBe('O-O');
    expect(exportPgn(db, game.id)).toContain('O-O');
  });

  it('registra en passant', () => {
    const { moves } = importPgn(db, '1. e4 a6 2. e5 d5 3. exd6 *');
    expect(moves).toHaveLength(5);
    expect(moves[4]!.san).toBe('exd6');
    expect(moves[4]!.fen_after).toContain('p2P4');
  });

  it('registra promoção com UCI correto', () => {
    const { moves } = importPgn(
      db,
      '1. e4 d5 2. exd5 c6 3. dxc6 Qd6 4. cxb7 Qxh2 5. bxa8=Q *',
    );
    expect(moves).toHaveLength(9);
    const promo = moves[8]!;
    expect(promo.san).toContain('=Q');
    expect(promo.uci).toBe('b7a8q');
  });

  it('exporta partida jogada e reimporta com o mesmo FEN final', () => {
    const game = createGame(db, { playerColor: 'w', engineLevel: 400 });
    appendMove(db, game.id, { san: 'e4', by: 'player' });
    appendMove(db, game.id, { san: 'e5', by: 'engine' });
    appendMove(db, game.id, { san: 'Nf3', by: 'player' });
    const pgn = exportPgn(db, game.id);
    expect(pgn).toContain('[White "Você"]');
    expect(pgn).toContain('1. e4 e5 2. Nf3 *');

    const imported = importPgn(db, pgn);
    expect(imported.moves).toHaveLength(3);
    expect(imported.game.final_fen).toBe(getGame(db, game.id)!.game.final_fen);
  });

  it('rejeita PGN inválido ou sem lances', () => {
    expect(() => importPgn(db, '1. e4 e5 2. Ke3 *')).toThrow('PGN inválido');
    expect(() => importPgn(db, '[Event "vazio"]\n\n*')).toThrow('não contém lances');
  });
});

describe('computeStatus', () => {
  it('reconhece afogamento', () => {
    const chess = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    const status = computeStatus(chess, [chess.fen()]);
    expect(status).toMatchObject({ over: true, result: '1/2-1/2', reason: 'stalemate' });
  });

  it('reconhece material insuficiente', () => {
    const chess = new Chess('8/8/8/4k3/8/8/8/4K2B w - - 0 1');
    const status = computeStatus(chess, [chess.fen()]);
    expect(status).toMatchObject({
      over: true,
      result: '1/2-1/2',
      reason: 'insufficient-material',
    });
  });

  it('reconhece xeque-mate com prioridade sobre outras regras', () => {
    const chess = new Chess('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
    const status = computeStatus(chess, [chess.fen()]);
    expect(status).toMatchObject({ over: true, result: '1-0', reason: 'checkmate', check: true });
  });

  it('diferencia três repetições (reivindicável) de cinco (automática)', () => {
    const chess = new Chess();
    const fens = [chess.fen()];
    const cycle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
    const playCycle = () => {
      for (const san of cycle) {
        chess.move(san);
        fens.push(chess.fen());
      }
    };

    playCycle();
    expect(computeStatus(chess, fens)).toMatchObject({ over: false, canClaimDraw: false });

    playCycle();
    const threefold = computeStatus(chess, fens);
    expect(threefold.over).toBe(false);
    expect(threefold.canClaimDraw).toBe(true);
    expect(threefold.claimReasons).toContain('threefold');

    playCycle();
    expect(computeStatus(chess, fens).over).toBe(false);

    playCycle();
    expect(computeStatus(chess, fens)).toMatchObject({
      over: true,
      result: '1/2-1/2',
      reason: 'fivefold-repetition',
    });
  });

  it('marca 50 lances como reivindicável e 75 como automático', () => {
    const claim = new Chess('4k3/8/8/8/8/8/R7/4K3 w - - 100 60');
    expect(computeStatus(claim, [claim.fen()])).toMatchObject({
      over: false,
      canClaimDraw: true,
      claimReasons: ['fifty-move'],
    });

    const auto = new Chess('4k3/8/8/8/8/8/R7/4K3 w - - 150 80');
    expect(computeStatus(auto, [auto.fen()])).toMatchObject({
      over: true,
      result: '1/2-1/2',
      reason: 'seventy-five-move',
    });
  });
});
