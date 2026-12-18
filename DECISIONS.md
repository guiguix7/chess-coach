# DECISIONS — ChessCoach

Registro de decisões técnicas. Cada decisão tem contexto, escolha e consequência.

## D-001 — Aplicação web local

**Data:** 2026-12-18
**Contexto:** o manual recomenda React + TypeScript + Tailwind e oferece web, desktop ou mobile.
**Decisão:** web local (Vite + React), servida em `127.0.0.1`.
**Consequência:** iteração rápida; Ollama acessível em `localhost:11434`; empacotamento desktop fica para fase futura.

## D-002 — Stockfish nativo no servidor

**Data:** 2026-12-18
**Contexto:** o manual sugere Stockfish WASM no navegador, mas também admite binário UCI; o pipeline de análise, cache e fila vive no backend.
**Decisão:** binário oficial do Stockfish no servidor, uma instância serializada por fila.
**Consequência:** uma única integração UCI; mais força e velocidade; UI depende de `/api/engine/move`. Licença GPL deve ser respeitada.

## D-003 — SQLite via `node:sqlite`

**Data:** 2026-12-18
**Contexto:** SQLite é o banco inicial recomendado; `better-sqlite3` exige build nativo.
**Decisão:** usar `node:sqlite` (Node 25).
**Consequência:** zero dependência nativa; API marcada experimental pelo Node. Camada de acesso isolada em `db.ts` para permitir migração.

## D-004 — Níveis de motor honestos

**Data:** 2026-12-18
**Contexto:** `UCI_Elo` do Stockfish vai de 1320 a 3190; o manual pede 400–2800.
**Decisão:** níveis ≥1320 usam `UCI_LimitStrength` + `UCI_Elo`; níveis abaixo usam `Skill Level` + tempo curto e são rotulados como **não calibrados**.
**Consequência:** nenhuma promessa de Elo exato sem calibração experimental.

## D-005 — Fonte da verdade do estado da partida

**Data:** 2026-12-18
**Contexto:** cliente e servidor precisam concordar sobre lances legais e resultado.
**Decisão:** o servidor revalida cada lance por replay completo da partida com chess.js antes de persistir.
**Consequência:** lances ilegais nunca entram no banco; custo O(n) por lance, irrelevante para partidas locais.

## D-006 — Ollama só na Fase 3

**Data:** 2026-12-18
**Contexto:** apenas `gemma3:4b` está instalado; o manual recomenda `qwen2.5:7b`.
**Decisão:** não baixar modelos durante a Fase 1; validar `gemma3:4b` e recomendar `qwen2.5:7b` na Fase 3.
**Consequência:** Fase 1 não depende de IA generativa.

## D-007 — `GameDetail` inclui `status`

**Data:** 2026-12-18
**Contexto:** o cliente precisa saber turno, xeque, fim e empates reivindicáveis ao carregar, desfazer e após cada lance.
**Decisão:** `getGame` e `undoPlies` retornam `{ game, moves, status }`; `POST /moves` retorna `{ game, move, status }`.
**Consequência:** o cliente não recalcula regras de término; servidor segue como fonte da verdade.

## D-008 — Orquestração do motor pelo cliente

**Data:** 2026-12-18
**Contexto:** o backend tem `POST /api/engine/move` (UCI) e `POST /api/games/:id/moves` (revalida SAN).
**Decisão:** o cliente solicita o lance do motor com o FEN local, converte UCI→SAN com chess.js e envia como `by: 'engine'`; o servidor revalida pela replay.
**Consequência:** um único caminho de persistência validado; lances do motor nunca entram sem validação. Se o motor falhar, o cliente mostra erro e permite tentar de novo sem loop automático.

## D-009 — Tabuleiro e promoção no frontend

**Data:** 2026-12-18
**Contexto:** react-chessboard 5.12.4 não expõe callback de seleção de promoção.
**Decisão:** promoção é detectada localmente; `onPieceDrop` retorna `false` e um modal próprio coleta a peça; cliques também passam pelo mesmo caminho. Estilos de casa via `squareStyles`.
**Consequência:** nenhuma promoção automática silenciosa; regras continuam validadas no servidor.

## D-010 — Responsividade do tabuleiro em altura

**Data:** 2026-12-18
**Contexto:** em notebooks (700 px de altura) um tabuleiro de 680 px empurrava o painel para fora da tela.
**Decisão:** largura máxima do tabuleiro `min(100%, 680px, 100vh - 250px)`.
**Consequência:** tabuleiro sempre cabe na tela com tiras de jogador visíveis; em telas largas mantém 680 px.

## D-011 — Análise persistida como relatório JSON em fila única

**Data:** 2026-12-18
**Contexto:** o manual pede análise incremental, cache, cancelamento e limites de recursos.
**Decisão:** cada análise é um registro em `analyses` (fingerprint, status, progresso, parâmetros, `result_json`); execução em fila única no processo usando o Stockfish como está; cache por fingerprint inclui versão do algoritmo e parâmetros; `force` força recálculo; cancelamento efetivo entre posições; trabalhos órfãos viram `error` no boot.
**Consequência:** simples e confiável para app local; sem paralelismo entre análises; cancelar não interrompe a busca UCI em curso.

## D-012 — Classificação e precisão explícitas (próprias)

**Data:** 2026-12-18
**Contexto:** o manual proíbe depender só de thresholds fixos e exige metodologia documentada.
**Decisão:** classificação combina classes base por perda (10/30/65/110/180/320/580 cp) com modificadores de estágio de resultado (±200 cp, perspectiva de quem jogou). Precisão própria inspirada na fórmula pública da Lichess, com clamp ±1000 cp, best = 100. Fases por material não-pesado e ply. Tudo em `docs/ANALYSIS.md`.
**Consequência:** métricas reproduzíveis e comparáveis apenas com parâmetros semelhantes; não são vendidas como padrão universal.

## D-013 — Error handler antes dos plugins no Fastify

**Data:** 2026-12-18
**Contexto:** um teste de rota mostrou `{statusCode,error:"Bad Request",message}` do handler padrão em vez de `{error: mensagem}`.
**Decisão:** registrar `app.setErrorHandler` logo após criar o Fastify, antes de `register(cors)` e das rotas.
**Consequência:** todas as rotas expõem a mensagem amigável de `AppError`; 500 continuam genéricos.

## D-014 — Explicações do coach em JSON estrito com fatos determinísticos e validação de SAN

**Data:** 2026-12-18
**Contexto:** o manual exige Ollama local, pacote de fatos JSON, contrato validado, validação de todo lance citado e fallback.
**Decisão:** o usuário do Ollama é um JSON de fatos com `fatos_chave` determinísticos; o modelo responde no schema estrito; todo SAN citado nos textos é extraído e conferido contra o conjunto de lances verificados pelo Stockfish; `erroRaciocinio` é fixo por enum quando `best` e tem regra dinâmica no system prompt; falha de contrato tenta de novo uma vez com correção no system prompt; cache em `coach_explanations` por (análise, ply, modelo), servido mesmo com Ollama offline; indisponibilidade -> 503 com “Coach indisponível, tentando de novo.”.
**Consequência:** nenhum lance fora dos fatos é exibido; respostas inválidas não são cacheadas; a qualidade semântica do texto ainda depende do modelo local (limitação documentada em `docs/COACH.md`).

## D-015 — AppError 5xx expõe mensagem pública; erro inesperado continua genérico

**Data:** 2026-12-18
**Contexto:** o handler mascarava todos os status ≥500 como “Erro interno do servidor.”, escondendo mensagens úteis de 502/503/504 do coach.
**Decisão:** se o erro for `AppError`, responder com `error.message` em qualquer status; caso contrário manter mensagem genérica para ≥500 e detalhes apenas para 4xx de validação do Fastify.
**Consequência:** o cliente recebe o motivo de indisponibilidade/timeout/contrato sem stack ou detalhes internos.

## D-016 — Teste real do Ollama é opt-in; `gemma3:4b` é o modelo padrão local atual

**Data:** 2026-12-18
**Contexto:** geração real leva ~65–102 s por explicação nesta máquina, inviável no `npm test` padrão; só `gemma3:4b` está instalado.
**Decisão:** testes simulados rodam sempre; o teste real (`test/coach.real.test.ts`) roda com `OLLAMA_REAL_TEST=1`. O cliente mantém ordem de preferência por modelos melhores (qwen3/qwen2.5/llama3.1/gemma3) e usa `gemma3:4b` enquanto for o único instalado, sem baixar modelos automaticamente.
**Consequência:** CI/local rápidos e prova real reproduzível sob demanda; documentar que `gemma3:4b` é o gargalo de qualidade e latência e recomendar `ollama pull qwen2.5:7b`.
