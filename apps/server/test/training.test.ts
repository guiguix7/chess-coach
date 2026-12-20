import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { seedTrainingContent } from '../src/services/training.js';
import { CURATED_PUZZLES } from '../src/training/content.js';

let app: FastifyInstance;
let db: Db;

beforeAll(async () => {
  db = openDatabase(':memory:');
  app = await buildApp(db, { logger: false });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  stockfish.dispose();
  db.close();
});

async function get(url: string) {
  return app.inject({ method: 'GET', url });
}

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

function hoursFromNow(iso: string): number {
  return (new Date(iso).getTime() - Date.now()) / 3600000;
}

async function waitForAnalysis(id: string, timeoutMs = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const response = await get(`/api/analyses/${id}`);
    const body = response.json();
    if (body.status === 'done') return body;
    if (body.status === 'error') throw new Error(`Análise falhou: ${body.error}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error('Tempo esgotado aguardando análise.');
}

describe('treinamento: biblioteca e exercícios curados', () => {
  it('serve a biblioteca com aberturas e lições', async () => {
    const response = await get('/api/training/library');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.openings.length).toBeGreaterThanOrEqual(8);
    expect(body.lessons.length).toBeGreaterThanOrEqual(10);
    const italiana = body.openings.find((item: { id: string }) => item.id === 'italiana');
    expect(italiana.moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    expect(italiana.trap.moves.length).toBeGreaterThan(3);
    expect(body.lessons.some((item: { area: string }) => item.area === 'final')).toBe(true);
  });

  it('semeia os exercícios curados e apresenta a visão geral sem dados fictícios', async () => {
    const overview = await get('/api/training/overview');
    expect(overview.statusCode).toBe(200);
    const body = overview.json();
    expect(body.totals.curated).toBe(CURATED_PUZZLES.length);
    expect(body.totals.ownErrors).toBe(0);
    expect(body.totals.dueNow).toBe(CURATED_PUZZLES.length);
    expect(body.attempts.total).toBe(0);
    expect(body.attempts.accuracy).toBeNull();
    expect(body.recent).toEqual([]);
    const categories = body.categories.map((item: { category: string }) => item.category).sort();
    expect(categories).toEqual([
      'ataque-descoberto',
      'atracao',
      'cravada',
      'defensivas',
      'desvio',
      'eliminacao-defesa',
      'espeto',
      'final',
      'garfo',
      'mate-em-1',
      'mate-em-2',
      'redes-mate',
      'sacrificio',
      'sobrecarga',
      'xeques-descobertos',
    ]);
  });

  it('lista exercícios por categoria e nunca expõe a solução', async () => {
    const all = await get('/api/training/puzzles?due=true');
    expect(all.statusCode).toBe(200);
    const list = all.json();
    expect(list).toHaveLength(CURATED_PUZZLES.length);
    for (const puzzle of list) {
      expect(puzzle).not.toHaveProperty('solution');
      expect(puzzle).not.toHaveProperty('solution_json');
      expect(puzzle.objective.length).toBeGreaterThan(5);
      expect(puzzle.progress.due).toBe(true);
      expect(puzzle.progress.level).toBe(0);
      expect(['w', 'b']).toContain(puzzle.sideToMove);
    }

    const mates = await get('/api/training/puzzles?category=mate-em-1');
    expect(mates.json()).toHaveLength(2);
    expect(mates.json().every((item: { category: string }) => item.category === 'mate-em-1')).toBe(true);

    const curated = await get('/api/training/puzzles?source=curated&limit=2');
    expect(curated.json()).toHaveLength(2);

    const invalid = await get('/api/training/puzzles?category=inventada');
    expect(invalid.statusCode).toBe(400);
  });
});

describe('treinamento: tentativa, repetição espaçada e solução', () => {
  const MATE_TORRE = 'curated:mate-torre-fila-8';
  const MATE_DAMA = 'curated:mate-dama-fila-8';
  const GARFO = 'curated:garfo-cavalo';

  it('marca lance errado, revela a solução e agenda revisão para 1 dia', async () => {
    const response = await post(`/api/training/puzzles/${MATE_TORRE}/move`, {
      moves: ['Ra7'],
      timeMs: 4200,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe('wrong');
    expect(body.solution).toEqual(['Ra8#']);
    expect(body.explanation).toContain('oitava linha');
    expect(body.progress).toMatchObject({ level: 0, intervalDays: 1, lastResult: 'wrong', correctCount: 0, wrongCount: 1 });
    expect(hoursFromNow(body.progress.dueAt)).toBeGreaterThan(23);
    expect(hoursFromNow(body.progress.dueAt)).toBeLessThan(25);

    const overview = (await get('/api/training/overview')).json();
    expect(overview.totals.dueNow).toBe(CURATED_PUZZLES.length - 1);
    expect(overview.attempts).toMatchObject({ total: 1, correct: 0, wrong: 1, accuracy: 0, last24h: 1 });
    expect(overview.recent[0]).toMatchObject({ puzzleId: MATE_TORRE, correct: false, timeMs: 4200 });

    const due = (await get('/api/training/puzzles?due=true')).json();
    expect(due.some((item: { id: string }) => item.id === MATE_TORRE)).toBe(false);
  });

  it('registra desistência com solução e progresso zerado', async () => {
    const response = await post(`/api/training/puzzles/${MATE_DAMA}/give-up`, { timeMs: 900 });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe('revealed');
    expect(body.solution).toEqual(['Qd8#']);
    expect(body.progress).toMatchObject({ level: 0, intervalDays: 1, lastResult: 'wrong', wrongCount: 1 });
  });

  it('resposta correta avança o nível e os intervalos 1 → 3 dias', async () => {
    const first = await post(`/api/training/puzzles/${MATE_TORRE}/move`, { moves: ['Ra8#'], timeMs: 1500 });
    expect(first.statusCode).toBe(200);
    expect(first.json().status).toBe('solved');
    expect(first.json().progress).toMatchObject({
      level: 1,
      intervalDays: 1,
      lastResult: 'correct',
      correctCount: 1,
      wrongCount: 1,
    });
    expect(hoursFromNow(first.json().progress.dueAt)).toBeLessThan(25);

    // Praticar de novo é permitido pela API e avança o intervalo.
    const second = await post(`/api/training/puzzles/${MATE_TORRE}/move`, { moves: ['Ra8#'] });
    expect(second.json().status).toBe('solved');
    expect(second.json().progress).toMatchObject({ level: 2, intervalDays: 3, correctCount: 2 });
    expect(hoursFromNow(second.json().progress.dueAt)).toBeGreaterThan(71);
    expect(hoursFromNow(second.json().progress.dueAt)).toBeLessThan(73);

    const overview = (await get('/api/training/overview')).json();
    expect(overview.attempts.total).toBe(4);
    expect(overview.attempts.correct).toBe(2);
    expect(overview.attempts.accuracy).toBe(50);
    const category = overview.categories.find((item: { category: string }) => item.category === 'mate-em-1');
    // Ambos os mates já foram revistos e estão agendados para o futuro.
    expect(category).toMatchObject({ total: 2, due: 0, correct: 2 });
  });

  it('aceita solução em vários lances, devolve a resposta e só pontua no final', async () => {
    const before = (await get('/api/training/overview')).json().attempts.total;

    const first = await post(`/api/training/puzzles/${GARFO}/move`, { moves: ['Nc7+'] });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ status: 'continue', reply: 'Kd7', final: false });
    expect((await get('/api/training/overview')).json().attempts.total).toBe(before);

    const second = await post(`/api/training/puzzles/${GARFO}/move`, { moves: ['Nc7+', 'Kd7', 'Nxa8'] });
    expect(second.json()).toEqual({ status: 'continue', reply: 'Rxa8', final: true });

    // Erro no meio da linha encerra com a solução completa.
    const wrong = await post(`/api/training/puzzles/${GARFO}/move`, {
      moves: ['Nc7+', 'Kd7', 'Nb5'],
    });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json().status).toBe('wrong');
    expect(wrong.json().solution).toEqual(['Nc7+', 'Kd7', 'Nxa8', 'Rxa8']);
    expect(wrong.json().progress).toMatchObject({ level: 0, lastResult: 'wrong' });

    const solved = await post(`/api/training/puzzles/${GARFO}/move`, {
      moves: ['Nc7+', 'Kd7', 'Nxa8', 'Rxa8'],
      timeMs: 12000,
    });
    expect(solved.json().status).toBe('solved');
    expect(solved.json().progress).toMatchObject({ level: 1, intervalDays: 1, lastResult: 'correct' });
    expect((await get('/api/training/overview')).json().attempts.total).toBe(before + 2);
  });

  it('aceita solução alternativa verificada e a informa no resultado', async () => {
    const FINAL = 'curated:final-torre-peao';
    const solved = await post(`/api/training/puzzles/${FINAL}/move`, { moves: ['Rc2'], timeMs: 3000 });
    expect(solved.statusCode).toBe(200);
    const body = solved.json();
    expect(body.status).toBe('solved');
    expect(body.solution[0]).toBe('b4');
    expect(body.alternatives).toEqual(['Rc2']);
    expect(body.progress).toMatchObject({ level: 1, lastResult: 'correct' });

    // A linha principal continua valendo e devolve as alternativas junto do resultado.
    const main = await post(`/api/training/puzzles/${FINAL}/move`, {
      moves: ['b4', 'Kh1', 'b5', 'Kg1', 'b6', 'Kf1', 'b7', 'Ke1', 'b8=Q', 'Kf1', 'Qb1#'],
    });
    expect(main.json()).toMatchObject({ status: 'solved', alternatives: ['Rc2'] });
  });

  it('resolve exercícios dos novos temas e sinaliza o último lance da linha', async () => {
    const MATE2 = 'curated:mate-em-dois-dama-cavalo';
    const SAC = 'curated:sacrificio-dama-afogado';
    const ESPETO = 'curated:espeto-coluna-dama';
    const DESCOBERTO = 'curated:ataque-descoberto-xeque-duplo';

    const first = await post(`/api/training/puzzles/${MATE2}/move`, { moves: ['Qxf7+'] });
    expect(first.json()).toEqual({ status: 'continue', reply: 'Kh8', final: false });
    const solvedMate = await post(`/api/training/puzzles/${MATE2}/move`, {
      moves: ['Qxf7+', 'Kh8', 'Qe8#'],
    });
    expect(solvedMate.json()).toMatchObject({
      status: 'solved',
      solution: ['Qxf7+', 'Kh8', 'Qe8#'],
      alternatives: [],
      progress: { level: 1 },
    });

    const sac = await post(`/api/training/puzzles/${SAC}/move`, { moves: ['Qg8+', 'Rxg8', 'Nf7#'] });
    expect(sac.json()).toMatchObject({ status: 'solved', solution: ['Qg8+', 'Rxg8', 'Nf7#'] });

    const espetoFirst = await post(`/api/training/puzzles/${ESPETO}/move`, { moves: ['Rd1+'] });
    expect(espetoFirst.json()).toEqual({ status: 'continue', reply: 'Kc5', final: false });
    const espeto = await post(`/api/training/puzzles/${ESPETO}/move`, {
      moves: ['Rd1+', 'Kc5', 'Rxd8'],
    });
    expect(espeto.json().status).toBe('solved');

    const discoverFirst = await post(`/api/training/puzzles/${DESCOBERTO}/move`, { moves: ['Nd6+'] });
    expect(discoverFirst.json()).toEqual({ status: 'continue', reply: 'Kd7', final: false });
    const discoverSecond = await post(`/api/training/puzzles/${DESCOBERTO}/move`, {
      moves: ['Nd6+', 'Kd7', 'Nxc8'],
    });
    expect(discoverSecond.json()).toEqual({ status: 'continue', reply: 'Kxc8', final: true });
    const discover = await post(`/api/training/puzzles/${DESCOBERTO}/move`, {
      moves: ['Nd6+', 'Kd7', 'Nxc8', 'Kxc8'],
    });
    expect(discover.json().status).toBe('solved');
  });

  it('explica lance alternativo não aceito e mostra alternativas na desistência', async () => {
    const DESVIO = 'curated:desvio-dama-mate-fila-8';
    const wrong = await post(`/api/training/puzzles/${DESVIO}/move`, { moves: ['Qe7'] });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json()).toMatchObject({
      status: 'wrong',
      solution: ['Qe8+', 'Qxe8', 'Rxe8#'],
      alternatives: [],
    });
    const giveUp = await post('/api/training/puzzles/curated:final-torre-peao/give-up', {});
    expect(giveUp.json().alternatives).toEqual(['Rc2']);
  });

  it('rejeita entradas inválidas sem registrar tentativa', async () => {
    const before = (await get('/api/training/overview')).json().attempts.total;

    const missing = await post('/api/training/puzzles/nao-existe/move', { moves: ['e4'] });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe('Exercício não encontrado.');
    const missingGiveUp = await post('/api/training/puzzles/nao-existe/give-up', {});
    expect(missingGiveUp.statusCode).toBe(404);

    const illegal = await post(`/api/training/puzzles/${GARFO}/move`, { moves: ['Qa9'] });
    expect(illegal.statusCode).toBe(400);
    expect(illegal.json().error).toContain('Lance inválido');

    const empty = await post(`/api/training/puzzles/${GARFO}/move`, { moves: [] });
    expect(empty.statusCode).toBe(400);

    const extra = await post(`/api/training/puzzles/${GARFO}/move`, { moves: ['Nc7+'], hack: true });
    expect(extra.statusCode).toBe(400);

    const waiting = await post(`/api/training/puzzles/${GARFO}/move`, { moves: ['Nc7+', 'Kd7'] });
    expect(waiting.statusCode).toBe(400);
    expect(waiting.json().error).toContain('Aguardando o lance do jogador');

    expect((await get('/api/training/overview')).json().attempts.total).toBe(before);
  });

  it('a semeadura é idempotente e preserva o progresso', async () => {
    const before = (await get('/api/training/overview')).json();
    seedTrainingContent(db);
    const after = (await get('/api/training/overview')).json();
    expect(after.totals.puzzles).toBe(before.totals.puzzles);
    expect(after.totals.curated).toBe(CURATED_PUZZLES.length);
    expect(after.attempts.total).toBe(before.attempts.total);

    const list = (await get('/api/training/puzzles?source=curated&limit=200')).json();
    const mateTorre = list.find((item: { id: string }) => item.id === MATE_TORRE);
    expect(mateTorre.progress).toMatchObject({ level: 2, correctCount: 2, wrongCount: 1 });
  });
});

describe('treinamento: exercícios gerados dos erros do jogador', () => {
  it('converte um erro do jogador em exercício ao concluir a análise', async () => {
    const imported = await post('/api/import/pgn', {
      pgn: '1. f3 e5 2. g4 Qh4#',
      playerColor: 'w',
    });
    expect(imported.statusCode).toBe(201);
    const gameId = imported.json().game.id as string;

    const started = await post(`/api/games/${gameId}/analysis`, { depth: 6, movetimeMs: 80, multipv: 1 });
    expect(started.statusCode).toBe(202);
    const analysis = await waitForAnalysis(started.json().id);
    const blunder = analysis.result.moves.find(
      (move: { san: string; side: string }) => move.san === 'g4' && move.side === 'w',
    );
    expect(blunder).toBeTruthy();
    expect(['blunder', 'decisive-blunder']).toContain(blunder.classification);

    const own = await get('/api/training/puzzles?source=own-error');
    expect(own.statusCode).toBe(200);
    const puzzles = own.json() as Array<Record<string, unknown>>;
    expect(puzzles.length).toBeGreaterThanOrEqual(1);
    const fenBeforeG4 = new Chess();
    fenBeforeG4.move('f3');
    fenBeforeG4.move('e5');
    const puzzle = puzzles.find((item) => item.fen === fenBeforeG4.fen());
    expect(puzzle, 'exercício da posição antes de g4').toBeTruthy();
    expect(puzzle).toMatchObject({
      source: 'own-error',
      category: 'erro-proprio',
      sideToMove: 'w',
      originGameId: gameId,
      originPly: 3,
    });
    expect(String(puzzle!.title)).toContain('g4');
    expect(puzzle!.solutionLength).toBeGreaterThanOrEqual(1);
    expect(puzzle).not.toHaveProperty('solution');

    // A solução do exercício é a linha principal do Stockfish no relatório.
    const solution: string[] = [blunder.bestMove.san];
    const pv = blunder.bestMove.pvSan as string[];
    if (pv[0] === blunder.bestMove.san) solution.splice(0, solution.length, ...pv.slice(0, 6));

    // Todos os lances da linha precisam ser legais a partir do FEN do exercício.
    const replay = new Chess(String(puzzle!.fen));
    for (const san of solution) {
      expect(replay.move(san), `solução ${san}`).toBeTruthy();
    }

    const solved = await post(`/api/training/puzzles/${String(puzzle!.id)}/move`, { moves: solution });
    expect(solved.statusCode).toBe(200);
    expect(solved.json().status).toBe('solved');
    expect(solved.json().solution).toEqual(solution);

    const overview = (await get('/api/training/overview')).json();
    expect(overview.totals.ownErrors).toBeGreaterThanOrEqual(1);
    const category = overview.categories.find((item: { category: string }) => item.category === 'erro-proprio');
    expect(category).toMatchObject({ label: 'Seus erros', total: puzzles.length, correct: 1 });
  }, 60000);
});
