import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  evalNumberFor,
  evalNumberWhite,
  moveAccuracy,
  resultStage,
  whitePerspective,
  winPercent,
  type ClassifyInput,
} from '../src/analysis/metrics.js';
import { parseInfoLine } from '../src/engine/stockfish.js';

function classify(overrides: Partial<ClassifyInput> & Pick<ClassifyInput, 'loss'>): string {
  return classifyMove({ isBest: false, before: 100, after: 100 - overrides.loss, ...overrides });
}

describe('conversão de avaliações', () => {
  it('inverte a perspectiva para as pretas e preserva terminais', () => {
    expect(whitePerspective({ cp: 35 }, 'w')).toEqual({ cp: 35 });
    expect(whitePerspective({ cp: 35 }, 'b')).toEqual({ cp: -35 });
    expect(whitePerspective({ mate: 2 }, 'b')).toEqual({ mate: -2 });
    expect(whitePerspective({ terminal: 'white-mate' }, 'b')).toEqual({ terminal: 'white-mate' });
  });

  it('converte placar de mate e terminal em número', () => {
    expect(evalNumberWhite({ cp: 50 })).toBe(50);
    expect(evalNumberWhite({ mate: 2 })).toBe(9980);
    expect(evalNumberWhite({ mate: -1 })).toBe(-9990);
    expect(evalNumberWhite({ terminal: 'white-mate' })).toBe(10000);
    expect(evalNumberWhite({ terminal: 'black-mate' })).toBe(-10000);
    expect(evalNumberWhite({ terminal: 'draw' })).toBe(0);
    expect(evalNumberFor({ cp: 50 }, 'b')).toBe(-50);
  });

  it('define estágios de resultado em ±2 peões', () => {
    expect(resultStage(200)).toBe('win');
    expect(resultStage(199)).toBe('draw');
    expect(resultStage(-199)).toBe('draw');
    expect(resultStage(-200)).toBe('loss');
  });
});

describe('classificação por perda e contexto', () => {
  it.each([
    [10, 'excellent'],
    [11, 'very-good'],
    [30, 'very-good'],
    [31, 'good'],
    [65, 'good'],
    [66, 'acceptable'],
    [110, 'acceptable'],
    [111, 'inaccuracy'],
    [180, 'inaccuracy'],
    [181, 'mistake'],
    [320, 'mistake'],
    [321, 'blunder'],
    [580, 'blunder'],
    [581, 'decisive-blunder'],
  ])('perda %i → %s', (loss, expected) => {
    expect(classify({ loss, before: 150, after: 150 - loss })).toBe(expected);
  });

  it('a melhor jogada do motor recebe best quando não muda o resultado', () => {
    expect(classify({ loss: 25, isBest: true, before: 0, after: -25 })).toBe('best');
    expect(classify({ loss: 5, isBest: true, before: 500, after: 495 })).toBe('best');
  });

  it('a melhor jogada que transforma vitória em derrota não é absolvida', () => {
    expect(classify({ loss: 600, isBest: true, before: 300, after: -300 })).toBe('decisive-blunder');
  });

  it('vitória → vitória limita a imprecisão', () => {
    expect(classify({ loss: 250, before: 500, after: 250 })).toBe('inaccuracy');
    expect(classify({ loss: 30, before: 500, after: 420 })).toBe('very-good');
  });

  it('derrota → derrota limita a erro', () => {
    expect(classify({ loss: 400, before: -300, after: -700 })).toBe('mistake');
    expect(classify({ loss: 20, before: -300, after: -320 })).toBe('very-good');
  });

  it('vitória → empate é pelo menos erro', () => {
    expect(classify({ loss: 200, before: 300, after: 100 })).toBe('mistake');
    expect(classify({ loss: 400, before: 500, after: 100 })).toBe('blunder');
  });

  it('vitória → derrota é lance decisivamente perdedor', () => {
    expect(classify({ loss: 600, before: 300, after: -300 })).toBe('decisive-blunder');
    expect(classify({ loss: 1000, before: 200, after: -800 })).toBe('decisive-blunder');
  });

  it('empate → derrota é pelo menos erro e escala com a gravidade', () => {
    expect(classify({ loss: 200, before: 0, after: -200 })).toBe('mistake');
    expect(classify({ loss: 250, before: 0, after: -250 })).toBe('blunder');
    expect(classify({ loss: 600, before: 0, after: -600 })).toBe('decisive-blunder');
  });

  it('empate → empate usa a classe base sem modificador', () => {
    expect(classify({ loss: 180, before: 100, after: -80 })).toBe('inaccuracy');
    expect(classify({ loss: 200, before: 100, after: -100 })).toBe('mistake');
  });

  it('melhorar de posição perdida não piora a classe base', () => {
    expect(classify({ loss: 0, before: -300, after: -300 })).toBe('excellent');
    expect(classify({ loss: 20, isBest: true, before: -300, after: -320 })).toBe('best');
  });
});

describe('precisão ChessCoach', () => {
  it('winPercent é simétrica, monotônica e limitada', () => {
    expect(winPercent(0)).toBeCloseTo(50, 6);
    expect(winPercent(1000)).toBeGreaterThan(96);
    expect(winPercent(-1000)).toBeLessThan(4);
    expect(winPercent(5000)).toBe(winPercent(1000));
    expect(winPercent(-5000)).toBe(winPercent(-1000));
    expect(winPercent(200)).toBeGreaterThan(winPercent(100));
  });

  it('melhor jogada tem precisão 100 e quedas reduzem a precisão', () => {
    expect(moveAccuracy(0, -500, true)).toBe(100);
    expect(moveAccuracy(0, 0)).toBe(100);
    const smallDrop = moveAccuracy(0, -50);
    const mediumDrop = moveAccuracy(0, -200);
    const bigDrop = moveAccuracy(0, -800);
    expect(smallDrop).toBeLessThan(100);
    expect(smallDrop).toBeGreaterThan(mediumDrop);
    expect(mediumDrop).toBeGreaterThan(bigDrop);
    expect(bigDrop).toBeGreaterThanOrEqual(0);
    expect(moveAccuracy(10000, -10000)).toBe(0);
  });
});

describe('parser de linhas info do Stockfish', () => {
  it('extrai multipv, profundidade, placar e PV', () => {
    const line =
      'info depth 12 seldepth 16 multipv 2 score cp -34 nodes 123 nps 456 hashfull 0 tbhits 0 time 300 pv d2d4 d7d5 c2c4';
    expect(parseInfoLine(line)).toEqual({
      multipv: 2,
      depth: 12,
      score: { cp: -34 },
      pv: ['d2d4', 'd7d5', 'c2c4'],
    });
  });

  it('interpreta mate e multipv padrão 1', () => {
    const line = 'info depth 6 score mate 2 nodes 10 nps 100 pv h5f7 e8f7';
    expect(parseInfoLine(line)).toEqual({
      multipv: 1,
      depth: 6,
      score: { mate: 2 },
      pv: ['h5f7', 'e8f7'],
    });
  });

  it('ignora linhas sem PV, sem placar ou que não são info', () => {
    expect(parseInfoLine('info depth 3 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfoLine('info string NNUE evaluation using nn-abc.nnue')).toBeNull();
    expect(parseInfoLine('bestmove e2e4 ponder e7e5')).toBeNull();
    expect(parseInfoLine('info depth 3 score cp 12 pv notamove')).toBeNull();
  });
});
