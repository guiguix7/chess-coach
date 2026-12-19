// Semeia o servidor isolado (3101) com dados para o teste de navegador.
const BASE = 'http://127.0.0.1:3101';

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

// Limpa partidas e conversas de fuzz anteriores.
const games = await api('GET', '/api/games?limit=500');
for (const game of games.json ?? []) await api('DELETE', `/api/games/${game.id}`);
const convs = await api('GET', '/api/coach/chat/conversations');
for (const conv of convs.json ?? []) await api('DELETE', `/api/coach/chat/conversations/${conv.id}`);

// Partida 1: vs motor, 2 lances.
const created = await api('POST', '/api/games', { playerColor: 'w', engineLevel: 800 });
const g1 = created.json.id;
await api('POST', `/api/games/${g1}/moves`, { san: 'e4', by: 'player', timeSpentMs: 500 });
await api('POST', `/api/games/${g1}/moves`, { san: 'e5', by: 'engine' });

// Partida 2: importada, finalizada e analisada.
const imported = await api('POST', '/api/import/pgn', {
  pgn: '[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
  playerColor: 'w',
});
const g2 = imported.json.game.id;
const analysis = await api('POST', `/api/games/${g2}/analysis`, { depth: 4, movetimeMs: 20, multipv: 2 });
for (let i = 0; i < 100; i++) {
  const st = await api('GET', `/api/analyses/${analysis.json.id}`);
  if (st.json?.status === 'done' || st.json?.status === 'error') break;
  await new Promise((r) => setTimeout(r, 100));
}

// Conversa de chat vazia (com partida e sem partida).
await api('POST', '/api/coach/chat/conversations', { title: 'Conversa de teste' });
await api('POST', '/api/coach/chat/conversations', { gameId: g2 });

console.log(JSON.stringify({ games: [g1, g2], analysis: analysis.json?.id }));
