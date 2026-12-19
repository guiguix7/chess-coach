// Fuzzing de API: entradas estranhas, ações repetidas e concorrência.
// Roda contra o servidor isolado em http://127.0.0.1:3101.
const BASE = 'http://127.0.0.1:3101';

const results = [];
const failures = [];

async function call(method, path, body, opts = {}) {
  const headers = { ...(opts.headers ?? {}) };
  let payload;
  if (opts.raw !== undefined) {
    payload = opts.raw;
    if (!('Content-Type' in headers)) headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  let res;
  let text = '';
  let json = null;
  try {
    res = await fetch(BASE + path, { method, headers, body: payload });
    text = await res.text();
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
  } catch (error) {
    results.push({ method, path, status: 'FETCH_ERROR', error: String(error) });
    failures.push({ method, path, why: 'fetch error', error: String(error) });
    return null;
  }
  return { status: res.status, text, json, method, path };
}

function expectStatus(res, allowed, label) {
  if (!res) return;
  const ok = allowed.includes(res.status);
  const entry = `${label ?? ''} ${res.method} ${res.path} -> ${res.status}`;
  if (!ok) {
    failures.push({ label, method: res.method, path: res.path, status: res.status, allowed, body: res.text.slice(0, 200) });
    console.log('UNEXPECTED', entry, 'expected', allowed.join('/'), '|', res.text.slice(0, 160));
  }
  results.push({ entry, status: res.status, ok });
  return res;
}

function checkErrorShape(res, label) {
  if (!res) return;
  if (res.status >= 400 && res.json && typeof res.json.error === 'string') return;
  failures.push({ label, method: res.method, path: res.path, status: res.status, body: res.text.slice(0, 200), why: 'missing error string' });
  console.log('BAD_ERROR_SHAPE', label, res.status, res.text.slice(0, 160));
}

async function isAlive() {
  const res = await call('GET', '/api/health');
  if (!res) throw new Error('Servidor de fuzz fora do ar');
  return res;
}

async function main() {
  for (let i = 0; i < 30; i++) {
    try {
      await isAlive();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  // 1. Entradas malformadas genéricas.
  let r = await call('POST', '/api/games', undefined, { raw: '{bad json' });
  expectStatus(r, [400], 'json malformado');
  r = await call('POST', '/api/games', undefined, { raw: '' });
  expectStatus(r, [400], 'corpo vazio');
  r = await call('POST', '/api/games', undefined, { raw: 'null' });
  expectStatus(r, [400], 'corpo null');
  r = await call('POST', '/api/games', undefined, { raw: '[]' });
  expectStatus(r, [400], 'corpo array');
  r = await call('POST', '/api/games', {}, { headers: { 'Content-Type': 'text/plain' } });
  expectStatus(r, [400, 415], 'content-type texto');
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 800, extra: 1 });
  expectStatus(r, [400], 'campo extra');
  r = await call('POST', '/api/games', { playerColor: 'x', engineLevel: 800 });
  expectStatus(r, [400], 'cor inválida');
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 900 });
  expectStatus(r, [400], 'nível inexistente');
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 'abc' });
  expectStatus(r, [400], 'nível texto inválido');
  // AJV do Fastify converte número em string; aceitável, mas o registro vale como observação.
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: '800' });
  console.log('coerção nível string ->', r.status);
  if (r.status === 201) await call('DELETE', `/api/games/${r.json.id}`);
  r = await call('POST', '/api/games', { playerColor: 'w' });
  expectStatus(r, [400], 'sem nível');
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 800, clockInitialMs: 1 });
  expectStatus(r, [400], 'relógio abaixo do mínimo');

  const gamePath = '/api/games/nao-existe';
  for (const [method, path, body] of [
    ['GET', gamePath],
    ['GET', `${gamePath}/pgn`],
    ['DELETE', gamePath],
    ['GET', `${gamePath}/analyses`],
    ['POST', `${gamePath}/moves`, { san: 'e4', by: 'player' }],
    ['POST', `${gamePath}/undo`, { plies: 1 }],
    ['PATCH', `${gamePath}/result`, { result: '1-0', reason: 'resignation' }],
    ['POST', `${gamePath}/analysis`, {}],
  ]) {
    r = await call(method, path, body);
    expectStatus(r, [404], `partida inexistente ${method} ${path}`);
    checkErrorShape(r, 'partida inexistente');
  }

  // ID gigante e com caracteres estranhos.
  r = await call('GET', `/api/games/${'a'.repeat(300)}`);
  expectStatus(r, [404], 'id gigante');
  r = await call('GET', `/api/games/%00`);
  expectStatus(r, [400, 404], 'id nulo');
  r = await call('GET', '/api/games?limit=abc');
  expectStatus(r, [400], 'limit inválido');
  r = await call('GET', '/api/games?limit=0');
  expectStatus(r, [400], 'limit zero');
  r = await call('GET', '/api/games?limit=99999');
  expectStatus(r, [400], 'limit enorme');
  r = await call('GET', '/api/games?foo=bar');
  expectStatus(r, [400], 'query extra');

  // 2. Fluxo de partida com cliques errados.
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 800 });
  expectStatus(r, [201], 'criar partida');
  const game = r.json;
  if (!game?.id) throw new Error('partida não criada: ' + r.text);

  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'e9', by: 'player' });
  expectStatus(r, [400], 'lance ilegal');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'e4', by: 'engine' });
  expectStatus(r, [400, 409], 'motor joga pelo jogador');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'e4', by: 'player', extra: 1 });
  expectStatus(r, [400], 'lance com campo extra');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'x'.repeat(50), by: 'player' });
  expectStatus(r, [400], 'lance gigante');
  r = await call('POST', `/api/games/${game.id}/undo`, { plies: 1 });
  expectStatus(r, [400, 409], 'desfazer no início');
  r = await call('POST', `/api/games/${game.id}/undo`, { plies: 0 });
  expectStatus(r, [400], 'desfazer zero');
  r = await call('POST', `/api/games/${game.id}/undo`, { plies: 21 });
  expectStatus(r, [400], 'desfazer demais');
  r = await call('PATCH', `/api/games/${game.id}/result`, { result: '1-0', reason: 'inventado' });
  expectStatus(r, [400], 'motivo inválido');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'e4', by: 'player' });
  expectStatus(r, [200], 'lance válido');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'd4', by: 'player' });
  expectStatus(r, [400, 409], 'jogar duas vezes seguidas');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'e5', by: 'engine' });
  expectStatus(r, [200], 'lance do motor');
  r = await call('POST', `/api/games/${game.id}/undo`, { plies: 2 });
  expectStatus(r, [200], 'desfazer 2');
  r = await call('POST', `/api/games/${game.id}/undo`, { plies: 2 });
  expectStatus(r, [400, 409], 'desfazer de novo além do início');

  // Desistir e tentar agir depois.
  r = await call('PATCH', `/api/games/${game.id}/result`, { result: '0-1', reason: 'resignation' });
  expectStatus(r, [200], 'desistir');
  r = await call('PATCH', `/api/games/${game.id}/result`, { result: '0-1', reason: 'resignation' });
  expectStatus(r, [200, 409], 'desistir de novo');
  r = await call('PATCH', `/api/games/${game.id}/result`, { result: '1-0', reason: 'resignation' });
  expectStatus(r, [409], 'mudar resultado');
  r = await call('POST', `/api/games/${game.id}/moves`, { san: 'e4', by: 'player' });
  expectStatus(r, [400, 409], 'mover após fim');
  r = await call('POST', `/api/games/${game.id}/undo`, { plies: 1 });
  expectStatus(r, [200, 400, 409], 'desfazer após fim');
  r = await call('DELETE', `/api/game/${game.id}`);
  r = await call('DELETE', `/api/games/${game.id}`);
  expectStatus(r, [204], 'apagar partida');
  r = await call('DELETE', `/api/games/${game.id}`);
  expectStatus(r, [404], 'apagar de novo');

  // 3. Concorrência: dois cliques iguais ao mesmo tempo.
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 800 });
  const g2 = r.json;
  const [m1, m2] = await Promise.all([
    call('POST', `/api/games/${g2.id}/moves`, { san: 'e4', by: 'player' }),
    call('POST', `/api/games/${g2.id}/moves`, { san: 'e4', by: 'player' }),
  ]);
  const okCount = [m1, m2].filter((x) => x.status === 200).length;
  console.log('concorrência mover 2x:', m1.status, m2.status);
  if (okCount !== 1) {
    failures.push({ label: 'concorrência lance duplicado', statuses: [m1.status, m2.status], body: m1.text.slice(0, 100) + ' | ' + m2.text.slice(0, 100) });
    console.log('BUG concorrência: esperado 1 sucesso, veio', m1.status, m2.status);
  }
  const [u1, u2] = await Promise.all([
    call('PATCH', `/api/games/${g2.id}/result`, { result: '0-1', reason: 'resignation' }),
    call('PATCH', `/api/games/${g2.id}/result`, { result: '0-1', reason: 'resignation' }),
  ]);
  console.log('concorrência resultado 2x:', u1.status, u2.status);
  if ([u1.status, u2.status].filter((s) => s === 200).length !== 2 && [u1.status, u2.status].some((s) => s >= 500)) {
    failures.push({ label: 'concorrência resultado', statuses: [u1.status, u2.status] });
  }
  const [d1, d2] = await Promise.all([
    call('DELETE', `/api/games/${g2.id}`),
    call('DELETE', `/api/games/${g2.id}`),
  ]);
  expectStatus(d1, [204, 404], 'apagar concorrente 1');
  expectStatus(d2, [204, 404], 'apagar concorrente 2');

  // 4. Importação de PGN.
  const badPgns = [
    '',
    '   ',
    '1. e4 e9',
    'nada de xadrez aqui',
    '1. e4 e5 2. Ke7',
    '[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
    '[White "' + 'x'.repeat(500) + '"]\n\n1. e4 *',
    '[Result "7-8"]\n\n1. e4 e5 *',
    '1. e4 e5 2. ' + 'Nf3 '.repeat(200) + '*',
  ];
  for (const pgn of badPgns.slice(0, 6)) {
    r = await call('POST', '/api/import/pgn', { pgn });
    if (r.status >= 500) {
      failures.push({ label: 'import/ovos pgn', status: r.status, body: r.text.slice(0, 160), pgn: pgn.slice(0, 40) });
      console.log('5XX import pgn', r.status, r.text.slice(0, 160));
    } else {
      results.push({ entry: `import pgn (${pgn.slice(0, 20).replace(/\n/g, ' ')}) -> ${r.status}`, status: r.status, ok: true });
      if (r.status === 201) await call('DELETE', `/api/games/${r.json.game.id}`);
    }
  }
  r = await call('POST', '/api/import/pgn', { pgn: '1. e4 e5' });
  expectStatus(r, [201], 'importar pgn simples');
  if (r.json?.game?.id) {
    const aid = r.json.game.id;
    await call('DELETE', `/api/games/${aid}`);
  }
  r = await call('POST', '/api/import/pgn', { pgn: 'x'.repeat(1_000_001) });
  expectStatus(r, [400, 413], 'pgn gigante');

  // 5. Análise.
  r = await call('POST', '/api/games', { playerColor: 'w', engineLevel: 800 });
  const g3 = r.json;
  for (const body of [
    { depth: 0 },
    { depth: 999 },
    { depth: 3.5 },
    { depth: '5' },
    { movetimeMs: -1 },
    { multipv: 99 },
    { force: 'sim' },
    { extra: true },
  ]) {
    r = await call('POST', `/api/games/${g3.id}/analysis`, body);
    expectStatus(r, [400], `análise parâmetro inválido ${JSON.stringify(body)}`);
  }
  r = await call('POST', `/api/games/${g3.id}/analysis`, {});
  expectStatus(r, [400], 'analisar partida vazia');
  r = await call('POST', '/api/analyses/nao-existe/cancel', {});
  expectStatus(r, [404, 409], 'cancelar análise inexistente');
  r = await call('GET', '/api/analyses/nao-existe');
  expectStatus(r, [404], 'análise inexistente');
  r = await call('GET', '/api/analyses/nao-existe/explain/1');
  expectStatus(r, [400, 404, 409], 'explicação inexistente');
  r = await call('POST', '/api/analyses/nao-existe/explain', { ply: 1 });
  expectStatus(r, [400, 404, 409], 'gerar explicação inexistente');
  for (const ply of [0, -1, 1001, 'abc', 1.5]) {
    r = await call('POST', '/api/analyses/nao-existe/explain', { ply });
    expectStatus(r, [400], `ply inválido ${ply}`);
  }
  r = await call('GET', '/api/analyses/nao-existe/explain/abc');
  expectStatus(r, [400], 'ply não numérico na URL');
  await call('DELETE', `/api/games/${g3.id}`);

  // 6. Motor.
  for (const body of [
    { fen: 'invalida', level: 800 },
    { fen: '8/8/8/8/8/8/8/8 w - - 0 1', level: 800 },
    { fen: '8/8/8/8/8/8/8/8 w - - 0 1', level: 999 },
    { fen: 'x'.repeat(300), level: 800 },
  ]) {
    r = await call('POST', '/api/engine/move', body);
    if (r.status >= 500) {
      failures.push({ label: 'engine move', status: r.status, body: r.text.slice(0, 160), req: body.fen.slice(0, 30) });
      console.log('5XX engine move', r.status, r.text.slice(0, 160));
    } else {
      expectStatus(r, [400], `motor inválido ${body.fen.slice(0, 20)}`);
    }
  }
  r = await call('POST', '/api/engine/move', { fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', level: 800 });
  expectStatus(r, [200], 'motor posição válida');
  r = await call('GET', '/api/engine/status');
  expectStatus(r, [200], 'status motor');

  // 7. Treino.
  const puzzles = await call('GET', '/api/training/puzzles?limit=200');
  expectStatus(puzzles, [200], 'listar exercícios');
  for (const p of [
    '/api/training/puzzles?category=inventada',
    '/api/training/puzzles?source=inventada',
    '/api/training/puzzles?due=talvez',
    '/api/training/puzzles?limit=0',
    '/api/training/puzzles?limit=abc',
    '/api/training/puzzles?extra=1',
  ]) {
    r = await call('GET', p);
    expectStatus(r, [400], `filtro inválido ${p}`);
  }
  for (const [method, path, body] of [
    ['POST', '/api/training/puzzles/nao-existe/move', { moves: ['e4'] }],
    ['POST', '/api/training/puzzles/nao-existe/give-up', {}],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: [] }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: ['e9'] }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: [123] }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: ['Ra8#'], extra: 1 }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: Array(41).fill('e4') }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: ['Ra8#'], timeMs: -5 }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/give-up', { timeMs: -5 }],
    ['POST', '/api/training/puzzles/curated:mate-torre-fila-8/give-up', { extra: 1 }],
  ]) {
    r = await call(method, path, body);
    expectStatus(r, [400, 404], `treino inválido ${path.split('/').slice(-2).join('/')} ${JSON.stringify(body).slice(0, 40)}`);
    checkErrorShape(r, 'treino inválido');
  }
  // Cliques repetidos em desistência e solução.
  r = await call('POST', '/api/training/puzzles/curated:mate-torre-fila-8/give-up', {});
  expectStatus(r, [200], 'desistir exercício');
  r = await call('POST', '/api/training/puzzles/curated:mate-torre-fila-8/move', { moves: ['Ra8#'] });
  expectStatus(r, [200], 'resolver depois de desistir (permitido)');
  r = await call('POST', '/api/training/puzzles/curated:garfo-cavalo/move', { moves: ['Nc7+'] });
  expectStatus(r, [200], 'iniciar garfo');
  r = await call('POST', '/api/training/puzzles/curated:garfo-cavalo/move', { moves: ['Nc7+', 'Kd7'] });
  expectStatus(r, [400], 'enviar linha par (aguardando jogador)');
  r = await call('GET', '/api/training/library');
  expectStatus(r, [200], 'biblioteca');

  // 8. Chat com Ollama fora (porta 9).
  r = await call('POST', '/api/coach/chat/conversations', { gameId: 'nao-existe' });
  expectStatus(r, [404], 'chat partida inexistente');
  r = await call('POST', '/api/coach/chat/conversations', { extra: 1 });
  expectStatus(r, [400], 'chat campo extra');
  r = await call('POST', '/api/coach/chat/conversations', { title: 'x'.repeat(100) });
  expectStatus(r, [400], 'chat título longo');
  r = await call('POST', '/api/coach/chat/conversations', {});
  expectStatus(r, [201], 'chat criar conversa');
  const conv = r.json;
  r = await call('DELETE', '/api/coach/chat/conversations/nao-existe');
  expectStatus(r, [404], 'chat apagar inexistente');
  r = await call('GET', '/api/coach/chat/conversations/nao-existe');
  expectStatus(r, [404], 'chat abrir inexistente');
  r = await call('POST', `/api/coach/chat/conversations/${conv.id}/messages`, { content: '   ' });
  expectStatus(r, [400], 'chat mensagem em branco');
  r = await call('POST', `/api/coach/chat/conversations/${conv.id}/messages`, { content: 'x'.repeat(2001) });
  expectStatus(r, [400], 'chat mensagem longa');
  r = await call('POST', `/api/coach/chat/conversations/${conv.id}/messages`, { content: 'oi', extra: 1 });
  expectStatus(r, [400], 'chat mensagem campo extra');
  r = await call('POST', `/api/coach/chat/conversations/${conv.id}/messages`, { content: 'oi' });
  expectStatus(r, [503, 504, 502], 'chat com Ollama fora');
  checkErrorShape(r, 'chat Ollama fora');
  if (r.json?.error && !/Ollama|Coach/i.test(r.json.error)) {
    failures.push({ label: 'mensagem de erro do chat pouco clara', body: r.json.error });
  }
  r = await call('GET', `/api/coach/chat/conversations/${conv.id}`);
  expectStatus(r, [200], 'chat ler conversa');
  if (r.json?.messages?.length !== 0) failures.push({ label: 'chat deixou mensagem pendente após falha', count: r.json?.messages?.length });
  await call('DELETE', `/api/coach/chat/conversations/${conv.id}`);

  // 9. Status e estatísticas, rotas desconhecidas.
  r = await call('GET', '/api/nada');
  expectStatus(r, [404], 'rota desconhecida');
  r = await call('GET', '/api/stats/overview?extra=1');
  expectStatus(r, [200], 'stats com query extra');
  r = await call('POST', '/api/stats/overview', {});
  expectStatus(r, [404], 'stats método errado');
  r = await call('GET', '/api/coach/status');
  expectStatus(r, [200], 'coach status offline');

  // 10. Rajada: 30 requisições aleatórias a rotas existentes.
  const paths = [
    '/api/health',
    '/api/games',
    '/api/games/nao-existe',
    '/api/training/overview',
    '/api/training/library',
    '/api/stats/overview',
    '/api/coach/status',
    '/api/engine/status',
    '/api/coach/chat/conversations',
    '/api/analyses/x',
  ];
  for (let round = 0; round < 3; round++) {
    const burst = await Promise.all(
      paths.map((p) => call('GET', p + (p.includes('?') ? '&' : '?') + 'lixo=' + round)),
    );
    for (const b of burst) {
      if (b && b.status >= 500) {
        failures.push({ label: 'rajada GET 5xx', path: b.path, status: b.status, body: b.text.slice(0, 120) });
        console.log('5XX rajada', b.path, b.status, b.text.slice(0, 120));
      }
    }
  }

  console.log('\n===== RESUMO =====');
  console.log('Requisições registradas:', results.length);
  console.log('Falhas encontradas:', failures.length);
  for (const f of failures) console.log(' -', JSON.stringify(f).slice(0, 320));
  if (failures.length === 0) console.log('Nenhuma falha inesperada: todo erro veio em 4xx/5xx previstos com JSON de erro.');
}

main().catch((error) => {
  console.error('FUZZ CRASH', error);
  process.exit(1);
});
