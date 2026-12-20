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

## D-017 — Exercícios gerados dos erros próprios ao concluir a análise

**Data:** 2026-12-19
**Contexto:** o manual pede puzzles gerados dos próprios erros como o treino mais eficaz, sem dados inventados.
**Decisão:** ao concluir uma análise, cada lance do jogador (`player_color`) classificado como `mistake`, `blunder` ou `decisive-blunder` vira um exercício com `fenBefore`, linha-solução = `bestMove.pvSan` (até 6 lances, já validada por chess.js na análise), explicação determinística com classe/perda/linha e vínculo com partida/análise/ply. Deduplicação por SHA-1 de `fen + melhor lance UCI`; `syncOwnErrorPuzzles` no boot cobre análises antigas. Idempotente.
**Consequência:** o treino nasce de fatos do Stockfish e de partidas reais do jogador; não depende de baixar bases externas.

## D-018 — Repetição espaçada 1/3/7/14/30 dias com nível 0–5

**Data:** 2026-12-19
**Contexto:** o manual define os intervalos 1, 3, 7, 14 e 30 dias para posições erradas.
**Decisão:** `puzzle_progress.level` = acertos consecutivos (0–5). Acerto sobe o nível (máx. 5) e agenda pelo intervalo do novo nível; erro ou desistência zera o nível e agenda para 1 dia; exercício novo vence na criação. Toda tentativa (certa/errada, tempo, lances) fica em `puzzle_attempts`. Praticar antes do prazo é permitido e também move o nível.
**Consequência:** o comportamento é determinístico e testável; a fila pendente ordena por prazo.

## D-019 — Banco curado verificado por teste com Stockfish e chess.js

**Data:** 2026-12-19
**Contexto:** o prompt proíbe posições, soluções ou explicações não verificadas.
**Decisão:** exercícios táticos e de finais vivem em `src/training/content.ts`; `test/training-content.test.ts` exige que a linha-solução seja legal em chess.js e que o primeiro lance seja exatamente o `bestmove` do Stockfish (profundidade 14, até 700 ms). Aberturas e armadilhas têm todos os lances validados por chess.js no mesmo teste. Lições são texto curto, sem números ou afirmações inventadas.
**Consequência:** mudar um lance ou FEN sem passar no teste quebra a suíte; exercícios curados são poucos (6), mas confiáveis.

## D-020 — Resolução no servidor com sequência SAN e confirmação de linha par

**Data:** 2026-12-19
**Contexto:** o cliente não deve receber a solução antes de tentar, e lances alternativos legais precisam ser distinguidos da linha correta.
**Decisão:** a listagem omite a solução; o cliente envia a sequência SAN completa (lances do jogador + respostas do adversário) a `POST /api/training/puzzles/:id/move`; o servidor normaliza por chess.js, compara prefixos e devolve `continue` (com a resposta do adversário), `wrong` (revela solução) ou `solved`. Quando a linha termina em resposta do adversário (número par de lances), o cliente reenvia a linha completa para confirmar.
**Consequência:** a validação é autoritativa e única no servidor; a UI só desenha o estado. Limitação: lance legal diferente da linha do motor conta como erro.

## D-021 — Teste de UI do treino feito no navegador com dados de teste removidos

**Data:** 2026-12-19
**Contexto:** o smoke manual de exercícios grava tentativas e progresso no banco local.
**Decisão:** após validar no navegador (erro, repetição, linha de vários lances, estatísticas), as tentativas de teste foram apagadas e o progresso dos exercícios voltou ao estado inicial (9 pendentes, 0 tentativas), preservando partida/análise e exercícios próprios gerados dos dados reais já existentes.
**Consequência:** o usuário começa o treino do zero, com os 3 exercícios próprios derivados das análises reais que já estavam no banco.

## D-022 — Ritmo humano do bot, sons sintetizados e animação do tabuleiro

**Data:** 2026-12-19
**Contexto:** o bot respondia quase instantaneamente; o jogo não tinha sons; a animação das peças era de 180 ms.
**Decisão:** (1) o cliente espera um atraso `botDelayMs(nivel)` de 450–1100 ms antes de pedir o lance ao motor: base 450 ms + até 550 ms conforme o nível, com variação aleatória de ±25 %; o estado “pensando…” aparece durante a espera e o atraso é cancelado se a partida sair da tela/for desfeita (`seqRef`). (2) Sons curtos gerados com a Web Audio API (`apps/web/src/lib/sounds.ts`), sem arquivos externos: lance, captura, roque, xeque, promoção, xeque-mate, vitória, derrota e empate; preferência “Sons” no card Tabuleiro salva em `localStorage` (`chesscoach:sound`), padrão ligado; o contexto de áudio é desbloqueado no primeiro clique/tecla. (3) Animação do tabuleiro em 220 ms, transição suave nas casas e no destaque visual.
**Consequência:** o jogo fica mais natural e legível; sons e mudo foram verificados no navegador. Limitação: sons não tocam antes do primeiro gesto do usuário (política dos navegadores) e não existem na tela de análise.

## D-023 — Calibração prática dos níveis do bot: ferramenta, resultados e rótulos honestos

**Data:** 2026-12-19
**Contexto:** o usuário pediu verificar e testar a dificuldade dos bots; não havia medição registrada.
**Decisão:** criar `src/engine/calibration.ts` + CLI (`calibrate-cli.ts`) com dois modos: decisões em 10 posições (perda em centipawns em relação ao melhor lance do Stockfish) e partidas de 2 jogos entre níveis adjacentes com adjudicação por avaliação (`--cap`, `--plies`, `--adj`). Adicionar teste opt-in `ENGINE_CALIBRATION=1` (`test/engine-levels.test.ts`) com calibração completa e dupla Aprendiz × Elite. Manter a configuração dos níveis (Skill Level < 1320, UCI_Elo ≥ 1320) e os rótulos atuais (“Força aproximada” / “Força calibrada”), documentando os resultados em `docs/BOT-LEVELS.md`.
**Medido:** todos os níveis jogam lances legais. Ordem confirmada: 1200 > 800 (vitórias claras) e 1500 > 1200. Nível 800 × 400: Casual venceu com teto de 200 ms; empates de 40 lances no tempo real. Entre 1500, 1800, 2200 e 2800, partidas curtas (2 jogos, 40–60 lances) não separaram os níveis (empates ou inversões leves).
**Consequência:** a dificuldade é documentada como aproximada, não como Elo medido; separar os níveis altos exigiria partidas mais longas/mais jogos ou outro esquema de dificuldade (ex.: teto de profundidade). Nada foi ajustado nos níveis nesta rodada.

## D-024 — Soluções alternativas no treino (primeiro lance, verificadas)

**Data:** 2026-12-19
**Contexto:** o usuário pediu para aceitar soluções alternativas; antes, qualquer lance diferente da linha do motor contava como erro, mesmo quando também ganhava.
**Decisão:** nova coluna `puzzles.alternatives_json` (migração idempotente em `openDatabase`). Alternativas são **lances iniciais alternativos** em SAN: nos exercícios curados são declaradas em `content.ts` (ex.: `Rc2` no final de torre e peão); nos erros próprios são derivadas das linhas MultiPV da análise, do mesmo lado do jogador, com avaliação para quem joga até 15 cp abaixo do melhor (`alternativeMovesFor`, máximo 3). Se o primeiro lance normalizado está nas alternativas, o exercício é `solved` imediatamente. `alternatives` é devolvido em `solved`, `wrong` e `revealed` (nunca na listagem) e a UI mostra “Também vale: …”. A resposta `continue` ganhou `final: boolean` (a resposta do adversário é o último lance da linha); o cliente usa esse sinal em vez de `solutionLength` para reenviar a linha completa.
**Consequência:** alternativas verificadas deixam de gerar erro; linhas alternativas mais longas continuam fora do escopo. O teste de conteúdo exige que toda alternativa seja SAN legal, diferente do primeiro lance, sem repetição e com no máximo 3.

## D-025 — Cinco novos temas táticos curados e verificados com Stockfish

**Data:** 2026-12-19
**Contexto:** o banco curado tinha só mate em 1, garfo, cravada e finais; o manual pede mais temas táticos.
**Decisão:** adicionar 5 exercícios verificados com Stockfish real (profundidade 14, até 700 ms; primeiro lance = `bestmove`): `mate-em-dois-dama-cavalo` (mate em 2), `espeto-coluna-dama` (espeto), `ataque-descoberto-xeque-duplo` (xeque duplo com ataque descoberto), `desvio-dama-mate-fila-8` (desvio) e `sacrificio-dama-afogado` (sacrifício de dama para mate afogado). Candidatos reprovados ou sem lance único foram descartados (ex.: `Re8+` no desvio é ilegal — a dama em e2 bloqueia a torre — e o MultiPV confirmou `Qe8+` como único mate em 2). Categorias novas em `TRAINING_CATEGORIES`/`CATEGORY_LABELS`; a listagem de categorias do treino é dinâmica.
**Consequência:** 11 exercícios curados em 8 temas táticos + finais; faltam atração, sobrecarga, eliminação da defesa, táticas defensivas, redes de mate e xeques descobertos.

## D-026 — Chat livre com o treinador local (sem streaming)

**Data:** 2026-12-19
**Contexto:** o usuário pediu chat com o treinador; o coach só tinha explicação estruturada por lance.
**Decisão:** tabelas `chat_conversations` (com `game_id` opcional, `ON DELETE SET NULL`) e `chat_messages` (`ON DELETE CASCADE`). O chat usa `chatWithOllama` sem schema, com `history` (últimas 16 mensagens) entre o system e a nova mensagem. O system prompt (`coach/chatPrompt.ts`) recebe como CONTEXTO os dados reais da partida (lances em SAN, cor, nível, resultado) e da última análise concluída (precisão, perda, erros, até 5 momentos críticos do jogador) ou um aviso explícito de que não há análise/partida. A mensagem do usuário é gravada antes da chamada e removida se a geração falhar (502/503/504/408); o título padrão “Nova conversa” vira o início da primeira mensagem. Tela `/coach` e rotas `/api/coach/chat/conversations...`. Sem streaming nesta versão.
**Consequência:** conversas ficam no SQLite local; respostas demoram o tempo do Ollama (65–102 s com `gemma3:4b`). Testado com Ollama simulado (6 testes), não com o modelo real nesta rodada.

## D-027 — Estatísticas da Fase 5: primeira fatia somente com dados reais

**Data:** 2026-12-19
**Contexto:** o usuário pediu para iniciar a Fase 5 (estatísticas).
**Decisão:** `GET /api/stats/overview` (`services/stats.ts`) e tela `/stats` com: partidas e resultados por cor e nível do adversário (aproveitamento = (V + 0,5E) ÷ finalizadas), análise pela última análise concluída de cada partida (precisão, perda, erros e por fase), treino (tentativas, acerto, tempo médio, dias ativos, sequência em UTC, por tema), atividade em 8 janelas móveis de 7 dias e linha do tempo das últimas 12 partidas finalizadas. Sem dados, campos são `0`/`null`/`[]` e a tela mostra estado vazio. Documentado em `docs/STATS.md`.
**Consequência:** rating próprio, rating de treino, gráficos com filtro de período, radar de habilidades, relatório pós-partida, plano semanal, conquistas e diagnóstico de estilo continuam pendentes na Fase 5.

## D-028 — Ratings internos com Glicko-2 (jogos e treino separados)

**Data:** 2026-12-19
**Contexto:** fechar a Fase 5 sem inventar Elo oficial a partir de poucos jogos contra bots de calibração parcial.
**Decisão:** `analytics/glicko2.ts` implementa Glicko-2; escala `glicko2-internal` e aviso explícito de "não oficial". Rating de jogos: estado inicial 1200/RD 350/vol 0.06, oponente = `engine_level` (ou 1200), RD 80 para níveis calibrados e 350 para não calibrados. Rating de treino separado: cada `puzzle_attempts` tem alvo `800 + 300 × (dificuldade − 1)` e RD 100. Ambos expõem `rd`, intervalo, amostra, confiança (alta ≥ 20, média ≥ 8, baixa abaixo) e `provisional` (RD > 100); `current` processa eventos só até `to` e `history` mostra apenas `[from, to]`.
**Consequência:** ratings são provisórios com amostra pequena e herdam a separação imperfeita dos bots 1500–2800; não são comparáveis a Elo oficial. Testes unitários e de fluxo real em `test/insights.test.ts`.

## D-029 — Radar de 9 dimensões, estilo e tendências com janela anterior

**Data:** 2026-12-19
**Contexto:** transformar análises e treino já existentes em pontos fortes/fracos sem misturar fontes.
**Decisão:** `getInsights` calcula 9 dimensões (tática, cálculo, abertura, estratégia/meio-jogo, finais, defesa, ataque, conversão, gestão de tempo) sobre a precisão dos lances do jogador (`evalBeforeMover` em cp para defesa/ataque/conversão; PV ≥ 4 para cálculo; validade da análise para fases) e compara com a janela anterior de igual duração. Tática usa taxa de acerto de exercícios nas duas janelas se houver qualquer tentativa no período ou na anterior; janela sem tentativas fica `null` com amostra insuficiente, evitando comparar puzzles com lances táticos. Gestão de tempo é proporção de lances com `time_spent_ms` entre 0,5 e 60 s (proxy). Estilo são 6 traços observados, com disclaimer de que não é personalidade. Tendências: histórico de rating, precisão por partida, erros por fase, treino por semana UTC e por categoria.
**Consequência:** partidas sem análise não alimentam radar/erros; gestão de tempo fica vazia até existir tempo por lance nos jogos (Fase 6). A UI `/stats` renderiza gráficos SVG com tooltip, filtros de 7/30/90/180/365 dias, todo o histórico e personalizado.

## D-030 — Relatório pós-partida determinístico + narrativa Ollama validada

**Data:** 2026-12-19
**Contexto:** o manual pede resumo, lição principal e exercício recomendado após cada partida; o Ollama local é lento e pode falhar ou alucinar.
**Decisão:** `services/reports.ts` sempre gera fatos, pedagogia e plano de ação determinísticos da análise Stockfish e persiste em `game_reports` (único por `analysis_id`). Se o Ollama estiver disponível, tenta narrativa JSON com 4 campos (`resumoGeral`, `diagnosticoPrincipal`, `explicacaoPedagogica`, `planoAcao`, 20–700 caracteres), sem dígitos fora de SAN e citando apenas SAN verificados; até 2 tentativas com correção. Sucesso salva `stockfish+ollama`/`aiStatus:'generated'` e vira cache estável; falha salva `stockfish-deterministic`/`unavailable` com `aiError`, e um POST sem `force` pode tentar o modelo de novo. `force` ignora o cache. `ReportPanel` integra geração, cancelamento da espera, retry e regeneração.
**Consequência:** o relatório é sempre útil mesmo offline; o formato são 4 blocos estruturados (não literalmente 3 frases). Com `gemma3:4b`, a geração pode levar até ~2 × 240 s antes do fallback; a validação barra SAN/números não verificados, não toda afirmação semântica. Coberto por `test/insights.test.ts` (fallback) e `test/report.test.ts` (sucesso, cache, force, rejeição e retry com Ollama simulado).

## D-031 — Plano de estudo semanal persistido por semana UTC

**Data:** 2026-12-19
**Contexto:** o plano semanal precisa sobreviver a recarregamentos e permitir marcar o que foi feito.
**Decisão:** tabela `training_plans` com `week_start` (segunda-feira UTC) único e `activities_json`. Geração determinística de 7 atividades (seg–dom) a partir dos insights de todo o histórico até agora: radar mais fraco, fase com mais erros, categoria de treino com pior acerto, além de revisão e partida. Status `todo|done|skipped` via `PATCH`; `POST /api/stats/plan/regenerate` recria e reseta os status.
**Consequência:** o plano não se adapta sozinho no meio da semana; é preciso regenerar. Documentado em `docs/STATS.md`.

## D-032 — Treino adaptativo, conquistas e metas saudáveis sem gamificação artificial

**Data:** 2026-12-19
**Contexto:** recomendar treino com base em evidências reais e motivar sem pontos, ranking ou punição.
**Decisão:** `GET /api/training/adaptive` prioriza categoria de treino com ≥ 2 tentativas e acerto < 75% (menor acerto), depois radar mais fraco mapeado para categoria, depois `mate-em-1`; se a categoria escolhida não tiver puzzles, cai para `mate-em-1` com `due:false` e explica a troca no motivo. `services/achievements.ts` deriva 8 conquistas all-time (partidas, análises, acertos, temas, relatórios, marcos de volume) e 4 metas semanais opcionais (2 partidas, 1 análise, 5 exercícios, 1 relatório) dos dados até `now`, com avisos de que não há pontos, ranking, recompensa artificial, punição ou perda de progresso. Ambos são calculados sob demanda, sem tabelas próprias.
**Consequência:** conquistas não têm notificação nem data de desbloqueio; metas são um retrato da semana corrente em UTC. UI `/training` carrega os recomendados; `/stats` mostra conquistas e metas com barras acessíveis.

## D-033 — Streaming NDJSON do chat do treinador com cancelamento

**Data:** 2026-12-19
**Contexto:** o chat livre só respondia depois de o Ollama terminar (25–102 s nesta máquina), sem feedback progressivo nem cancelamento.
**Decisão:** `POST /api/coach/chat/conversations/:id/messages/stream` mantém o mesmo schema/validações antes do hijack e abre NDJSON (`delta`, `done`, `error`). O servidor chama `streamChatWithOllama` (`stream: true`, lê NDJSON do Ollama, trata erro no meio) e persiste a resposta completa via `persistAssistantReply`; fechamento da conexão aborta o `AbortController` (408/erro no stream) e remove a mensagem pendente. No cliente, `sendChatMessageStream` lê os eventos incrementalmente; `CoachChatPage` mostra os deltas com cursor, oferece **Parar** (aborta e devolve o texto ao campo) e limpa o stream ao trocar de conversa/desmontar. O endpoint antigo sem streaming permanece.
**Consequência:** feedback imediato e cancelamento real; `gemma3:4b` continua lento para gerar o texto completo. 9 testes simulados em `test/chat.test.ts`; QA real no navegador registrado em `PROGRESS.md`.

## D-034 — Temas táticos restantes curados e verificados com Stockfish

**Data:** 2026-12-19
**Contexto:** o banco curado cobria 9 temas; faltavam seis temas do manual.
**Decisão:** adicionar às categorias `'atracao'`, `'sobrecarga'`, `'eliminacao-defesa'`, `'defensivas'`, `'redes-mate'` e `'xeques-descobertos'` (enum da API incluso) e um exercício curado por tema, todos com primeiro lance = `bestmove` do Stockfish (profundidade 14, 700 ms) e linha legal em `chess.js`: `atracao-rainha-b8` (`Qxb8+ Kxb8 Rd8#`), `sobrecarga-dama-b6` (`Qxb6 Qxb6 Re8#`, com a explicação registrando que a melhor defesa preta evita capturar e perde material — ~+1,9), `eliminacao-defesa-bispo` (`Qxd8+ Bxd8 Re8#`), `defensiva-estalque-dama` (`Qh3+ Kxh3`, 2 plies terminando em lance preto e empate por afogamento), `rede-mate-dama-bispo` (`Qxf7+ Kh8 Bxg7#`) e `descoberto-cavalo-f6` (`Nf6+ Kc7 Nxe8+ Kc8`). O fluxo `final: true` já reenvia a linha quando a solução termina em resposta do adversário; a UI sinônimo `solved` cobre o empate. `training-content.test.ts` ganhou cobertura dos 15 temas e asserção de stalemate (não mate) do exercício defensivo.
**Consequência:** 17 exercícios curados; candidatos reprovados/ambíguos no Stockfish continuam fora.

## D-035 — Treino de aberturas com repertório pessoal e quiz validado por chess.js

**Data:** 2026-12-19
**Contexto:** a biblioteca de aberturas era só informativa; o manual pede treino "qual é o próximo lance?" com repertório pessoal e dificuldade adaptativa (a adaptação por tema já existe no treino de táticas).
**Decisão:** persistir o repertório em `opening_repertoire(opening_id, color, created_at)` (sem FK para conteúdo estático) e as tentativas em `opening_attempts(id, opening_id, color, ply, expected_san, played_san, correct, created_at)`. O quiz (`services/openings.ts` + rotas em `routes/training.ts`) usa a linha principal curada de `OPENINGS`: começa no primeiro `ply` do lado escolhido (`w` em plies pares, `b` ímpares), devolve FEN e último lance sem a solução, aplica as respostas do adversário automaticamente e confere o SAN com `chess.js`. Erro registra tentativa e repete a posição revelando o esperado; acerto avança ou conclui (`completed: true`, `next: null`). A UI (`OpeningTrainer.tsx`) alterna com a biblioteca via **Estudar / Praticar repertório** na aba Aberturas, sem alterar `OpeningsTab.tsx`; precisão = acertos / tentativas registradas, exibida como memorização (não avaliação Stockfish).
**Consequência:** repertório local por lado com estatísticas reais e quiz das 8 aberturas × 2 lados; cobre apenas as linhas curadas, sem ramificações, importação externa ou julgamento Stockfish da linha. 7 testes em `test/openings.test.ts`.

## D-036 — Geração em lote das explicações do treinador com job em memória e barra de progresso

**Data:** 2026-12-20
**Contexto:** o manual (seção 6.5) pede fila em background para gerar explicações priorizando erros e imprecisões, com barra de progresso; hoje a explicação é sob demanda por lance e o Ollama local leva ~1–2 min por lance.
**Decisão:** adicionar ao serviço do treinador jobs assíncronos mantidos em um `Map` na memória do processo (sem tabela nova), com até 20 jobs de histórico. `POST /api/analyses/:id/explanations/batch` (`{plies?, force?}`, schema estrito) valida a análise (404/409) e `plies` (400), recusa segundo job `running` na mesma análise (409) e responde 202 com o snapshot; o processamento é sequencial em background chamando o mesmo `explainMove` (mesmo contrato/schema/retry/cache SQLite), ordenado por prioridade `decisive-blunder` → `blunder` → `mistake` → `inaccuracy` → `acceptable` → `very-good` → `good` → `excellent` → `best` e `ply` crescente (não existe classe `brilliant` no classificador real). Cada item registra `pending/generated/cached/failed`; falha interrompe o job (`status:'failed'`) preservando o cache. `cancelBatchJob` marca o lance atual como `failed`, contabiliza `processed/failed`, muda para `cancelled` e aborta a chamada HTTP. `GET /api/analyses/:id/explanations/batch` devolve `{job}` (200, `job:null` quando não há lote) para retomar o polling sem 404 esperado no console; `GET /api/coach/explanations/batch/:id` e `POST .../cancel` completam a API. A UI (`BatchExplanationsPanel.tsx`, entre o relatório e o `CoachPanel` na análise) faz polling de 1 s enquanto `running`, exibe barra `role="progressbar"` com `aria-valuenow/max`, contagens, lance/classe atual, e botões Gerar/Cancelar/Continuar de onde parou (sem `force`, usando cache) e Gerar de novo (com `force`).
**Consequência:** cobre todos os lances (ou subconjunto via API) com progresso real e cancelamento; job não sobrevive a reiniciar o servidor (cache permanece e a retomada só gera o que falta); um lote por análise por vez; a UI ainda não permite escolher subconjunto de lances. 4 testes em `test/coach-batch.test.ts`; suíte completa 17 arquivos verdes + 1 pulado, 138 testes verdes + 3 pulados; QA real em 390 px com `gemma3:4b` gerou 1 explicação em ~106 s antes do cancelamento, console 0 erros após o ajuste `{job:null}` e cache de QA removido.
