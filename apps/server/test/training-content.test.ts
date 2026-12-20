import { afterAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { stockfish } from '../src/engine/stockfish.js';
import { CURATED_PUZZLES, LESSONS, OPENINGS } from '../src/training/content.js';
import { CATEGORY_LABELS } from '../src/training/puzzles.js';

afterAll(() => {
  stockfish.dispose();
});

describe('conteúdo curado de treinamento', () => {
  it('aberturas têm lances legais, ids únicos e conteúdo didático', () => {
    const ids = new Set<string>();
    for (const opening of OPENINGS) {
      expect(ids.has(opening.id), opening.id).toBe(false);
      ids.add(opening.id);
      expect(opening.name.length).toBeGreaterThan(2);
      expect(opening.ideas.length).toBeGreaterThanOrEqual(2);
      expect(opening.plans.length).toBeGreaterThanOrEqual(2);
      expect(opening.commonMistakes.length).toBeGreaterThanOrEqual(1);
      expect(['aberta', 'semiaberta', 'fechada']).toContain(opening.family);

      for (const line of [opening.moves, ...(opening.trap ? [opening.trap.moves] : [])]) {
        const chess = new Chess();
        for (const san of line) {
          const move = chess.move(san);
          expect(move, `${opening.id}: ${san}`).toBeTruthy();
        }
      }
    }
    expect(OPENINGS.length).toBeGreaterThanOrEqual(8);
  });

  it('lições têm ids únicos, áreas válidas e FENs de exemplo válidos', () => {
    const ids = new Set<string>();
    for (const lesson of LESSONS) {
      expect(ids.has(lesson.id), lesson.id).toBe(false);
      ids.add(lesson.id);
      expect(['estrategia', 'final']).toContain(lesson.area);
      expect(lesson.summary.length).toBeGreaterThan(10);
      expect(lesson.points.length).toBeGreaterThanOrEqual(3);
      if (lesson.exampleFen) {
        const chess = new Chess(lesson.exampleFen);
        expect(chess.moves().length).toBeGreaterThan(0);
      }
    }
    expect(LESSONS.some((lesson) => lesson.area === 'estrategia')).toBe(true);
    expect(LESSONS.some((lesson) => lesson.area === 'final')).toBe(true);
  });

  it('exercícios curados são legais e o primeiro lance é o melhor lance do Stockfish', async () => {
    const keys = new Set<string>();
    for (const puzzle of CURATED_PUZZLES) {
      expect(keys.has(puzzle.key), puzzle.key).toBe(false);
      keys.add(puzzle.key);
      expect(puzzle.difficulty).toBeGreaterThanOrEqual(1);
      expect(puzzle.difficulty).toBeLessThanOrEqual(5);
      expect(puzzle.solution.length).toBeGreaterThanOrEqual(1);
      expect(Object.keys(CATEGORY_LABELS), `${puzzle.key}: categoria`).toContain(puzzle.category);
      expect(puzzle.category).not.toBe('erro-proprio');

      const chess = new Chess(puzzle.fen);
      expect(chess.moves().length, `${puzzle.key}: posição sem lances`).toBeGreaterThan(0);
      let firstUci = '';
      let firstSan = '';
      puzzle.solution.forEach((san, index) => {
        const move = chess.move(san);
        expect(move, `${puzzle.key}: lance inválido ${san}`).toBeTruthy();
        if (index === 0) {
          firstUci = `${move.from}${move.to}${move.promotion ?? ''}`;
          firstSan = move.san;
        }
      });

      // Alternativas: lances legais, diferentes do primeiro lance da linha principal.
      const alternatives = puzzle.alternatives ?? [];
      expect(new Set(alternatives).size, `${puzzle.key}: alternativas repetidas`).toBe(alternatives.length);
      expect(alternatives.length, `${puzzle.key}: alternativas demais`).toBeLessThanOrEqual(3);
      for (const san of alternatives) {
        const altChess = new Chess(puzzle.fen);
        const altMove = altChess.move(san);
        expect(altMove, `${puzzle.key}: alternativa inválida ${san}`).toBeTruthy();
        expect(altMove.san, `${puzzle.key}: alternativa igual à principal`).not.toBe(firstSan);
      }

      const analysis = await stockfish.analyse(puzzle.fen, { depth: 14, movetimeMs: 700, multipv: 1 });
      expect(analysis.bestMove, `${puzzle.key}: melhor lance do motor`).toBe(firstUci);
    }
    const categories = new Set(CURATED_PUZZLES.map((puzzle) => puzzle.category));
    for (const category of [
      'mate-em-1',
      'mate-em-2',
      'garfo',
      'cravada',
      'espeto',
      'ataque-descoberto',
      'desvio',
      'sacrificio',
      'atracao',
      'sobrecarga',
      'eliminacao-defesa',
      'defensivas',
      'redes-mate',
      'xeques-descobertos',
      'final',
    ]) {
      expect(categories.has(category as never), `tema sem exercício curado: ${category}`).toBe(true);
    }
  }, 120000);

  it('exercício defensivo termina em afogamento (empate) e não em mate', () => {
    const puzzle = CURATED_PUZZLES.find((item) => item.key === 'defensiva-estalque-dama');
    expect(puzzle).toBeDefined();
    const chess = new Chess(puzzle!.fen);
    for (const san of puzzle!.solution) chess.move(san);
    expect(chess.isStalemate()).toBe(true);
    expect(chess.isCheckmate()).toBe(false);
    expect(puzzle!.solution.length % 2).toBe(0);
  });
});
