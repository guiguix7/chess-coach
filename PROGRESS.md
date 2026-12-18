# PROGRESS — ChessCoach

## 2026-12-18 — Fase 0 concluída
- Manual de 421 linhas lido integralmente; relatório em `docs/PHASE-0-REPORT.md`.
- Ambiente: Node 25.0.0, npm 11.6.2, Ryzen 7 5700U (8c/16t), 16 GB RAM.
- Ollama 0.40.13 instalado, serviço ativo, único modelo `gemma3:4b` (será validado na Fase 3).
- Stockfish oficial extraído em `engines/stockfish/stockfish-windows-x86-64-universal.exe`.

## 2026-12-18 — Fase 1 concluída (fundação jogável)
**Feito**
- Backend `apps/server` (Fastify 5, node:sqlite, chess.js 1.4): jogos, lances com validação por replay, PGN import/export, undo, resultado, motor UCI, health.
- Stockfish: fila serializada, níveis (3 não calibrados por Skill Level + 4 calibrados por UCI_Elo), timeout, restart.
- Frontend `apps/web` (React 19, Vite 8, Tailwind 4, react-router 7, react-chessboard 5): setup de partida, tabuleiro com clique/arraste, destaques de lances legais/último lance/xeque, modal de promoção, lista de lances, temas de tabuleiro, desfazer/desistir/empate, retomada da última partida, layout escuro responsivo.

**Verificação**
- `npm run typecheck` (server + web): verde.
- `npm test -w @chesscoach/server`: 4 arquivos, 37 testes (regras, API, Stockfish real, perft 5 posições): verde.
- `npm run build`: verde (bundles web ~389 kB / 122 kB gzip).
- Smoke no navegador (build servido em 127.0.0.1:3001): criar partida (brancas e pretas), clique-a-clique, motor respondendo (c5, e4 com pretas), seleção/destaques, promoção bxa8=Q com modal e resposta do motor, desfazer 2 plies, desistir com confirmação em duas etapas, reivindicar empate por tripla repetição, tela de retomada; console sem erros.
- Dados de teste apagados (`/api/games` vazio).

**Próximo passo exato**
- Iniciar Fase 2: serviço de análise Stockfish (avaliação por lance, variantes, classificação contextual) com cache, endpoints e testes; depois UI de análise.

**Bloqueios**
- Nenhum. Ollama não é necessário até a Fase 3.

## 2026-12-18 — Fase 2 concluída (análise Stockfish — backend)
**Feito**
- `StockfishEngine.analyse` (MultiPV 1–5, `go depth D movetime M`, parser de `info`, reset de MultiPV).
- `src/analysis/metrics.ts`: conversão de avaliações, classificação contextual (base + estágios vitória/empate/derrota), precisão ChessCoach, `winPercent`.
- `src/services/analysis.ts`: tabela `analyses`, fila serializada, cache por fingerprint (SHA-256 de lances + parâmetros + versão), cancelamento entre posições, recuperação de análises órfãs, relatório completo (avaliações, melhor jogada, alternativas validadas por chess.js, tags, fases, resumo por cor, momentos críticos).
- `src/routes/analysis.ts`: `POST /api/games/:id/analysis` (202/200 cache), `GET /api/analyses/:id`, `POST /api/analyses/:id/cancel`, `GET /api/games/:id/analyses`.
- Metodologia documentada em `docs/ANALYSIS.md`; decisões D-011 a D-013.
- Corrigido no `app.ts`: o `setErrorHandler` precisava ser registrado antes dos plugins/rotas (no Fastify 5, registrar depois de um plugin deixava as rotas anteriores com o handler padrão, que não expõe a mensagem amigável).

**Verificação**
- `npm run typecheck -w @chesscoach/server`: verde.
- `npm test -w @chesscoach/server`: 6 arquivos, 73 testes verdes (métricas, análise real com Stockfish em mate do pastor, cache/force/parâmetros, cancelamento, validações 400/404/409; regras/API/motor/perft anteriores).
- Teste real observou: `Nf6??` classificado `decisive-blunder`; `Qxf7#` como `best`, precisão 100, `tags.checkmate`, `evalAfter.white-mate`; precisão branca > preta.

**Próximo passo exato**
- Fase 3: cliente Ollama local + coleta de fatos do lance + contrato JSON validado + endpoints de explicação + testes; depois UI de análise/coach.

**Bloqueios**
- Nenhum.

## 2026-12-18 — Fase 3 concluída (backend de explicações com Ollama local)

**Feito**
- `src/ai/ollama.ts`: cliente HTTP local (`/api/tags`, `/api/chat`), seleção de modelo por preferência, timeout, aborto, erros amigáveis e extração de JSON.
- `src/coach/contract.ts`: contrato estrito da explicação (10 campos, sem extras, limites de tamanho), schema dinâmico (`erroRaciocinio` fixo por enum quando `best`) e validação de todo SAN citado nos textos contra `lances_citaveis_no_texto`.
- `src/coach/prompt.ts`: pacote de fatos em JSON (contexto, lance, avaliações, melhor lance, alternativas, linhas, lances permitidos/citáveis e `fatos_chave` determinísticos), com regra dinâmica de `erroRaciocinio`.
- `src/services/coach.ts`: geração com retry único corrigindo no system prompt, cache em `coach_explanations` por (análise, ply, modelo), `force`, explicações em cache servidas com Ollama offline, fallback 503 “Coach indisponível, tentando de novo.”.
- `src/routes/coach.ts` e registro em `app.ts`: `GET /api/coach/status`, `POST /api/analyses/:id/explain`, `GET /api/analyses/:id/explain/:ply`.
- `app.ts`: `AppError` 5xx (502/503/504) agora expõe a mensagem pública; erros inesperados continuam genéricos.
- `docs/COACH.md`, decisões D-014 a D-016.

**Verificação**
- `npm run typecheck -w @chesscoach/server`: verde.
- `npm test -w @chesscoach/server`: 8 arquivos, 88 testes verdes + 1 arquivo real skip por padrão.
- Teste real opt-in (`test/coach.real.test.ts`) com `gemma3:4b` e Stockfish real: verde em ~79 s; explicação validada para `Nf6??` (pretas) reconhecendo que permitiu mate em 1 das brancas; cache em ~3 ms.
- Limitação registrada: `gemma3:4b` ainda produz texto pedagógico impreciso em detalhes (“posição inicial”, conceito genérico) apesar dos fatos corretos; lentidão de 65–102 s por explicação nesta máquina.

**Próximo passo exato**
- UI de análise de partida + painel do treinador (Fase 5 antecipada): rota `/analysis/:id` ou tela de histórico com importar PGN, analisar, navegar lances, gráfico e gerar explicação; depois Fase 4 (treinamento).

**Bloqueios**
- Nenhum.
