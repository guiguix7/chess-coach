import { Chess } from 'chess.js';
import { afterAll, describe, expect, it } from 'vitest';
import { CALIBRATION_POSITIONS, calibrateLevels, playMatch } from '../src/engine/calibration.js';
import { ENGINE_LEVELS, stockfish } from '../src/engine/stockfish.js';

afterAll(() => {
  stockfish.dispose();
});

describe('configuração dos níveis do bot', () => {
  it('tem 7 níveis de 400 a 2800 em ordem crescente', () => {
    expect(ENGINE_LEVELS.map((level) => level.elo)).toEqual([400, 800, 1200, 1500, 1800, 2200, 2800]);
  });

  it('usa Skill Level abaixo de 1320 e UCI_Elo a partir de 1320', () => {
    for (const level of ENGINE_LEVELS) {
      if (level.elo < 1320) {
        expect(level.skill).not.toBeNull();
        expect(level.calibrated).toBe(false);
      } else {
        expect(level.skill).toBeNull();
        expect(level.calibrated).toBe(true);
      }
    }
  });

  it('cresce em força: Skill Level e tempo por lance aumentam com o nível', () => {
    const lowLevels = ENGINE_LEVELS.filter((level) => level.skill !== null);
    for (let index = 1; index < lowLevels.length; index++) {
      const previous = lowLevels[index - 1]!;
      const current = lowLevels[index]!;
      expect(current.skill!).toBeGreaterThan(previous.skill!);
    }
    for (let index = 1; index < ENGINE_LEVELS.length; index++) {
      const previous = ENGINE_LEVELS[index - 1]!;
      const current = ENGINE_LEVELS[index]!;
      expect(current.movetimeMs).toBeGreaterThan(previous.movetimeMs);
    }
  });

  it('a amostra de calibração tem pelo menos 10 posições legais e jogáveis', () => {
    expect(CALIBRATION_POSITIONS.length).toBeGreaterThanOrEqual(10);
    for (const position of CALIBRATION_POSITIONS) {
      const chess = new Chess(position.fen);
      expect(chess.moves().length).toBeGreaterThan(0);
    }
  });
});

describe.skipIf(process.env.ENGINE_CALIBRATION !== '1')(
  'calibração real com Stockfish (rodar com ENGINE_CALIBRATION=1)',
  () => {
    it('todos os níveis jogam lances legais e o Elite tem perda média menor que o Aprendiz', async () => {
      const report = await calibrateLevels();
      for (const result of report.results) {
        expect(result.positions).toBe(CALIBRATION_POSITIONS.length);
        expect(result.illegal).toBe(0);
      }
      const lowest = report.results[0]!;
      const highest = report.results[report.results.length - 1]!;
      expect(highest.averageLossCp).toBeLessThanOrEqual(lowest.averageLossCp);
      expect(highest.bestMoves).toBeGreaterThanOrEqual(lowest.bestMoves);
    }, 600000);

    it('em 2 partidas, o Elite soma mais pontos que o Aprendiz', async () => {
      const lowest = ENGINE_LEVELS[0]!;
      const highest = ENGINE_LEVELS[ENGINE_LEVELS.length - 1]!;
      const match = await playMatch(lowest, highest, { maxPlies: 40 });
      for (const game of match.games) {
        expect(game.reason).not.toBe('move-cap');
      }
      expect(match.bPoints).toBeGreaterThan(match.aPoints);
    }, 600000);
  },
);
