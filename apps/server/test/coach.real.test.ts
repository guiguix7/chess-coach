import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db.js';
import { stockfish } from '../src/engine/stockfish.js';
import { waitForAnalysisIdle } from '../src/services/analysis.js';

/**
 * Teste de integração real com o Ollama local (lento: ~30–120 s por explicação).
 * Rode somente sob demanda: OLLAMA_REAL_TEST=1 npx vitest run test/coach.real.test.ts
 * Requer o Ollama ativo (127.0.0.1:11434) e um modelo instalado (ex.: gemma3:4b).
 */
const describeReal = process.env.OLLAMA_REAL_TEST === '1' ? describe : describe.skip;

describeReal('coach com Ollama real', () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let analysisId = '';
  let report: any;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    app = await buildApp(db, { logger: false });
    await app.ready();
    const created = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: { playerColor: 'w', engineLevel: 800 },
    });
    const gameId = created.json().id as string;
    const sequence = [
      { san: 'e4', by: 'player' },
      { san: 'e5', by: 'engine' },
      { san: 'Qh5', by: 'player' },
      { san: 'Nc6', by: 'engine' },
      { san: 'Bc4', by: 'player' },
      { san: 'Nf6', by: 'engine' },
      { san: 'Qxf7#', by: 'player' },
    ];
    for (const move of sequence) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/games/${gameId}/moves`,
        payload: move,
      });
      expect(response.statusCode, response.body).toBe(200);
    }
    const started = await app.inject({
      method: 'POST',
      url: `/api/games/${gameId}/analysis`,
      payload: { depth: 8, movetimeMs: 120, multipv: 3 },
    });
    expect(started.statusCode).toBe(202);
    analysisId = started.json().id as string;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const detail = (
        await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}` })
      ).json();
      if (detail.status === 'done') {
        report = detail.result;
        break;
      }
      if (detail.status === 'error') throw new Error(`Análise falhou: ${detail.error}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(report, 'análise não concluiu').toBeTruthy();
  }, 90000);

  afterAll(async () => {
    await waitForAnalysisIdle();
    await app.close();
    stockfish.dispose();
    db.close();
  });

  it(
    'gera explicação validada com o modelo local e devolve do cache',
    async () => {
      const status = (await app.inject({ method: 'GET', url: '/api/coach/status' })).json();
      expect(status.available, status.error ?? 'Ollama indisponível').toBe(true);
      expect(status.selectedModel, status.error ?? 'sem modelo').toBeTruthy();

      const move = report.moves[5];
      expect(move.classification).toBe('decisive-blunder');
      const response = await app.inject({
        method: 'POST',
        url: `/api/analyses/${analysisId}/explain`,
        payload: { ply: 6 },
      });
      expect(response.statusCode, response.body).toBe(200);
      const body = response.json();
      expect(body.cached).toBe(false);
      expect(body.model).toBe(status.selectedModel);
      expect(body.explanation.classificacao).toBe(move.classification);
      const allowed = [move.bestMove.san, ...move.alternatives.map((alt: any) => alt.san)];
      expect(allowed).toContain(body.explanation.melhorAlternativa.lance);
      expect(body.explanation.erroRaciocinio).not.toMatch(/^nenhum erro relevante/i);
      expect(body.explanation.explicacaoLance.length).toBeGreaterThan(20);
      expect(body.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      const started = Date.now();
      const cached = await app.inject({
        method: 'POST',
        url: `/api/analyses/${analysisId}/explain`,
        payload: { ply: 6 },
      });
      expect(cached.statusCode).toBe(200);
      expect(cached.json().cached).toBe(true);
      expect(cached.json().explanation).toEqual(body.explanation);
      expect(Date.now() - started).toBeLessThan(2000);
    },
    300000,
  );
});
