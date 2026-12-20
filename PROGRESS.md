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

## 2026-12-19 — Fase 4 concluída (treinamento: erros próprios, táticas, finais, aberturas, repetição espaçada)

**Feito**
- Banco: tabelas `puzzles`, `puzzle_progress`, `puzzle_attempts` (db.ts).
- Exercícios dos próprios erros (`src/training/puzzles.ts`): gerados ao concluir a análise (`mistake`/`blunder`/`decisive-blunder` do jogador), linha = PV do Stockfish (até 6 lances), dedupe por FEN+melhor lance, vínculo com partida/análise/ply; sync no boot para análises antigas.
- Repetição espaçada (`src/training/spaced.ts`): intervalos 1/3/7/14/30 dias, nível 0–5, erro zera e volta em 1 dia.
- Conteúdo curado (`src/training/content.ts`): 6 exercícios (mate em 1 ×2, garfo, cravada, oposição em rei e peão, peão passado com torre), 8 aberturas com ideias/planos/erros/armadilhas, 12 lições (8 estratégia + 4 finais).
- Serviço e rotas (`services/training.ts`, `routes/training.ts`): overview, listagem sem solução, resolução com sequência SAN normalizada por chess.js, desistência, biblioteca; validações por schema.
- Frontend: rota `/training` e link “Treinar”; `TrainingPage` (estatísticas, filtros, fila), `PuzzleTrainer` (tabuleiro com dica, desistência, tentar de novo, linha correta, próxima revisão, origem do erro próprio), `OpeningsTab` (tabuleiro navegável, linha principal/armadilha), `LessonsTab` (estratégia e finais).
- Docs: `docs/TRAINING.md`, decisões D-017 a D-021, README inicial.

**Verificação**
- `npm run typecheck` (server + web): verde.
- `npm test -w @chesscoach/server`: 10 arquivos, 101 testes verdes + 1 real opt-in pulado (novos: 3 de conteúdo curado — lances legais e primeiro lance = Stockfish real; 10 de API/serviço: biblioteca, overview, filtros, erro/solução/desistência, lances múltiplos, 1→3 dias, validações, idempotência, exercício gerado de análise real `f3 e5 g4 Qh4#`).
- `npm run build`: verde (web 440 kB / 134 kB gzip).
- Smoke no navegador (build servido em 127.0.0.1:3001): 3 abas; resolver mate em 1 por clique; errar de propósito e ver solução/conceito/próxima revisão; “Tentar de novo”; resolver dama em 1; exercício de garfo em 4 lances com respostas automáticas do adversário e confirmação da linha; overview atualizado (acertos 75%, 4 tentativas); aba Aberturas com tabuleiro e planos; aba Fundamentos com lições; dados de teste removidos (0 tentativas, 9 pendentes: 6 curados + 3 próprios gerados das análises reais existentes no banco).
- Bug encontrado e corrigido no smoke: linha que termina em resposta do adversário (nº par de lances) não era confirmada pelo cliente; agora o cliente reenvia a linha completa para o servidor fechar como `solved`.

**Limitações registradas**
- Só 3 temas táticos curados (mate em 1, garfo, cravada); demais temas do manual ficam para a evolução do banco. Linha exata: alternativa que também ganha conta como erro. Aberturas ainda não têm treino de memorização nem repertório pessoal.

**Próximo passo exato**
- Fase 5: estatísticas e evolução (painel com partidas, vitórias/derrotas/empates, precisão por fase, rating próprio, gráficos de evolução, radar de habilidades, histórico de treino, relatório pós-partida com resumo do treinador).

## 2026-12-19 — Ritmo do bot, sons, animação e calibração da dificuldade

**Feito**
- **Atraso do bot** (`apps/web/src/lib/botTiming.ts`, `useGame.ts`): espera de 450–1100 ms antes de pedir o lance (níveis mais altos esperam um pouco mais, variação de ±25 %), com “pensando…” visível e cancelamento por saída/desfazer.
- **Sons** (`apps/web/src/lib/sounds.ts`, `GameScreen.tsx`, `main.tsx`): sons sintetizados com Web Audio (lance, captura, roque, xeque, promoção, xeque-mate, vitória, derrota, empate), sem arquivos externos; caixa “Sons” no card Tabuleiro com preferência salva; áudio desbloqueado no primeiro gesto.
- **Animação**: tabuleiro com 220 ms de animação e transição suave nas casas.
- **Calibração dos bots** (`apps/server/src/engine/calibration.ts`, `calibrate-cli.ts`, `test/engine-levels.test.ts`, `docs/BOT-LEVELS.md`): modo posições (10 posições) e modo partidas entre níveis adjacentes (`--cap`, `--plies`, `--adj`); teste opt-in `ENGINE_CALIBRATION=1`; configuração dos níveis mantida.

**Verificação**
- `npm run typecheck` (server + web): verde; `npm run build`: verde (web 444 kB / 135 kB gzip).
- `npx tsx src/engine/calibrate-cli.ts` (decisões, 7 níveis × 10 posições): todos os lances legais; perda média de 0 a 31 cp; ordem não monotônica na amostra pequena (ver `docs/BOT-LEVELS.md`).
- Partidas com teto de 200 ms (60 lances, ±400 cp): 800 Casual 1,5×0,5 400 Aprendiz; 1200 Clube 1,5×0,5 800 Casual; 1500×1200 1×1; 1500 2×0 1800; 1800 2×0 2200; 2200×2800 1×1.
- Partidas com tempo real (40 lances, ±300 cp): 800×400 1×1; 1200 2×0 800; 1500 1,5×0,5 1200; 1500×1800 1×1; 1800×2200 1×1; 2200 1,5×0,5 2800. Conclusão: 1200 > 800 e 1500 > 1200 confirmados; níveis 1500–2800 não se separaram em partidas curtas; Elo nominal não verificado.
- Teste opt-in `ENGINE_CALIBRATION=1`: 6/6 verdes em 72 s (todos os lances legais; perda média do Elite ≤ Aprendiz; Elite soma mais pontos que o Aprendiz em 2 partidas).
- Smoke no navegador: “Sons” ligado cria osciladores no lance do jogador e no lance do bot; “Sons” desligado (persistido como `off`) não cria nenhum som no turno seguinte; bot levou ~1,2 s e ~0,7 s para responder (atraso + cálculo); sem erros no console; partida e preferência de teste limpas do banco.

**Limitações registradas**
- Sons só existem na tela de jogo; sem som de xeque-mate não testado manualmente (lógica `soundForSan` cobre `#`, `+`, `O-O`, `=`, `x`).
- Níveis altos (1500–2800) não tiveram ordem separada em partidas curtas; ver `docs/BOT-LEVELS.md` para o que seria preciso medir.

## 2026-12-19 — Mais temas táticos, soluções alternativas, chat do treinador, início da Fase 5 (estatísticas) e code review

**Feito**
- **Alternativas** (`puzzles.alternatives_json` + migração idempotente em `db.ts`): primeiro lance alternativo aceito como acerto (declarado nos curados, ex. `Rc2` no final de torre e peão; ou derivado do MultiPV da análise até 15 cp do melhor nos erros próprios, `alternativeMovesFor`, máx. 3). `alternatives` é devolvido em `solved`/`wrong`/`revealed`, nunca na listagem; a UI mostra “Também vale: …”. `continue` ganhou `final: boolean` e o `PuzzleTrainer` passou a usá-lo em vez de `solutionLength`.
- **5 novos exercícios curados verificados com Stockfish** (profundidade 14, até 700 ms): `mate-em-dois-dama-cavalo`, `espeto-coluna-dama`, `ataque-descoberto-xeque-duplo`, `desvio-dama-mate-fila-8` e `sacrificio-dama-afogado`; categorias novas `mate-em-2`, `espeto`, `ataque-descoberto`, `desvio`, `sacrificio` em `TRAINING_CATEGORIES`/`CATEGORY_LABELS` (lista da UI vem do overview). Total: 11 curados (8 temas táticos + finais). Candidato `Re8+` no desvio foi reprovado pelo teste (ilegal; dama em e2 bloqueia a torre).
- **Chat do treinador** (`chat_conversations`, `chat_messages`, `coach/chatPrompt.ts`, `services/chat.ts`, rotas `/api/coach/chat/conversations...`, tela `/coach` e link “Treinador”): conversa com partida opcional; o system prompt recebe lances (SAN) + última análise concluída (precisão, perda, erros e até 5 momentos críticos do jogador) ou aviso de ausência; histórico de até 16 mensagens; falha do Ollama (502/503/504/408) remove a mensagem pendente; título derivado da primeira mensagem; exclusão de conversa. Sem streaming.
- **Estatísticas — primeira fatia da Fase 5** (`services/stats.ts`, `GET /api/stats/overview`, tela `/stats`, `docs/STATS.md`): partidas/resultados por cor e nível do adversário (aproveitamento), análise pela última análise concluída de cada partida (precisão, perda, erros e por fase), treino (tentativas, acerto, tempo médio, dias ativos, sequência em UTC, por tema), atividade em 8 janelas de 7 dias e linha do tempo das últimas 12 partidas finalizadas; estados vazios sem números inventados.
- **Code review** (`docs/CODE-REVIEW.md`): 4 defeitos encontrados e corrigidos (alternativa ilegal `Re8+`; expectativa errada de `final` no mate em 2; teste de calibração fixo em 10 posições com amostra agora de 15; teste de conteúdo sem checagem de alternativas). `calibrate-cli.ts` deixou de fixar “6 curadas”; `docs/BOT-LEVELS.md` registra que a amostra mudou e não foi remedida.
- **Docs**: `TRAINING.md`, `COACH.md`, `STATS.md`, `CODE-REVIEW.md`, README, TASKS, DECISIONS (D-024 a D-027).

**Verificação**
- `npm run typecheck` (server + web): verde.
- `npm test -w @chesscoach/server`: 13 arquivos verdes + 1 opt-in pulado; 116 testes verdes | 3 pulados (novos: 6 de chat com Ollama simulado, 2 de estatísticas, 2 de treino para alternativas/novos temas, além das extensões nos testes de conteúdo e engine-levels).
- `npm run build`: verde (web 467 kB / 140 kB gzip).
- Smoke no navegador (build em 127.0.0.1:3001): `/stats` com dados reais (2 partidas, 1 analisada, precisão 85,8%, perda 75 cp, erros 1/2/1, fases, atividade 8 semanas, linha do tempo); `/coach` com conversa criada pela UI ligada à partida real analisada e resposta real do `gemma3:4b` em ~25 s (“pior lance foi o 19. d4 … 553 centipawns”, igual ao relatório do Stockfish); `/training` com 10 categorias no filtro, puzzle de final novo e painel de solução revelada mostrando “Também vale: Rc2”. Cliques sintéticos não acionaram o tabuleiro no painel do navegador, então a resolução por lance na UI não foi testada manualmente (coberta pelos testes de API); sem erros no console; conversa, tentativas e progresso de teste removidos (0 conversas, 0 tentativas, 14 pendentes).

**Limitações registradas**
- Temas táticos restantes sem banco curado: atração, sobrecarga, eliminação da defesa, táticas defensivas, redes de mate e xeques descobertos. Alternativas só no primeiro lance (curadas declaradas ou MultiPV até 15 cp).
- Chat sem streaming; histórico no prompt limitado às 16 últimas mensagens; streak em data UTC.
- Fase 5 ainda incompleta: faltam rating próprio/treino, gráficos com filtros, radar de habilidades, relatório pós-partida, plano semanal, conquistas, diagnóstico de estilo e treino adaptativo. Amostra de calibração dos bots agora tem 15 posições e não foi remedida.

**Próximo passo exato**
- Fase 5: rating próprio e de treino, evolução semanal/mensal com filtros e radar de habilidades a partir dos dados já agregados por `stats.ts`; depois relatório pós-partida (Ollama + fatos), plano semanal e conquistas.

## 2026-12-19 — Fase 5 concluída: rating Glicko-2, radar, relatório pós-partida, plano, conquistas e treino adaptativo

**Feito**
- **Rating interno (Glicko-2)** (`analytics/glicko2.ts`, `services/insights.ts`): rating de jogos com oponente = `engine_level` (RD 80 calibrado / 350 não calibrado) e rating de treino separado (alvo `800 + 300 × (dificuldade − 1)`, RD 100), ambos com RD, intervalo, confiança, provisório e histórico; `current` corta em `to` do período consultado e `history` filtra `[from, to]`.
- **Radar de 9 dimensões** (tática, cálculo, abertura, estratégia/meio-jogo, finais, defesa, ataque, conversão, gestão de tempo), com janela anterior de igual duração, delta só com os dois lados, observações, método e confiança; tática usa taxa de acerto dos exercícios nas duas janelas quando há treino em qualquer uma (fonte consistente; janela sem tentativas = amostra insuficiente) e só cai para lances táticos sem treino. Gestão de tempo é proporção de lances registrados entre 0,5 e 60 s (proxy; jogos reais ainda sem tempo até o relógio da Fase 6).
- **Estilo e tendências**: 6 traços observados (não personalidade); gráficos SVG de rating de jogos, rating de treino, precisão por partida, V/E/D acumulados, erros por fase, treino por semana e tabela por categoria; filtros 7/30/90 dias, 6 meses, 1 ano, todo o histórico e personalizado (datas civis).
- **Relatório pós-partida persistido** (`game_reports`, `services/reports.ts`, `ReportPanel` na análise): fatos e pedagogia determinísticos do Stockfish sempre disponíveis; Ollama local opcional em 4 blocos JSON validados (SAN só dos fatos, sem dígitos fora de SAN, até 2 tentativas com correção), cache estável para `generated`, retry para determinístico salvo, `force` e `aiError` com fallback `stockfish-deterministic`/`unavailable`.
- **Plano semanal persistido** (`training_plans`, 7 atividades seg–dom, status todo/done/skipped, reorganizar) e **treino adaptativo** (`/api/training/adaptive`: categoria com pior acerto com ≥ 2 tentativas, senão radar mais fraco, fallback `mate-em-1`; motivo explica se a categoria não tinha exercícios).
- **Conquistas e metas saudáveis** (`services/achievements.ts`): 8 marcos all-time e 4 metas opcionais da semana UTC, sem pontos, ranking, punição ou perda de progresso, com barras acessíveis.
- **Responsividade**: navbar do `AppShell` quebra em duas linhas em telas estreitas (corrigiu overflow horizontal de 572 px em 390 px); validado em 390×844 em `/stats`, `/training`, `/analysis/:id` e `/coach` (largura 380 = viewport, sem overflow).
- **Docs**: `docs/STATS.md` reescrito cobrindo endpoints, ratings, radar, estilo, gráficos, plano, adaptativo, relatório, conquistas e limitações.

**Verificação**
- `npm run typecheck` (server + web): verde.
- `npm run build`: verde (web 511,41 kB / 150,13 kB gzip; CSS 36,20 kB).
- Testes: `test/insights.test.ts` (5) e `test/report.test.ts` (2 novos: Ollama simulado com sucesso/cache/force e rejeição por número/SAN fora dos fatos com retry). Suíte completa: 123 testes verdes em 15 arquivos + 1 arquivo opt-in pulado (3 testes pulados), 60,34 s.
- Smoke no navegador real (build em 127.0.0.1:3001): `/stats` com 3 partidas/1 análise/9 tentativas reais — gráficos, radar de 9 dimensões, 4 de 8 marcos, semana de 14 a 20/12, filtros 7/90 dias e personalizado funcionando, console limpo; `/analysis` → gerar relatório da análise real com Ollama (`gemma3:4b`) demorou ~8 min (2 tentativas de 240 s) e salvou o determinístico em `game_reports` (1 linha) com fallback; `/training` carregou o treino adaptativo e os exercícios recomendados; `/coach` e mobile sem overflow.

**Limitações registradas**
- Rating interno não é Elo oficial e herda calibração parcial dos bots (1500–2800 ainda não separados); amostra real pequena → rating provisório/RD alto.
- Gestão de tempo é proxy e fica sem dados enquanto partidas reais não registram tempo por lance (Fase 6).
- Relatório com Ollama pode demorar até ~2 × `OLLAMA_TIMEOUT_MS` (240 s cada) antes de cair no determinístico; valida SAN e números fora de SAN, mas não garante toda afirmação semântica do modelo (fatos Stockfish permanecem separados).
- Conquistas/metas são derivadas a cada consulta (sem notificação/histórico de desbloqueio); plano semanal só é atualizado ao regenerar.
- `docs/REPORT.md` pré-existente não foi alterado.

**Próximo passo exato**
- Prioridade 2 (coach/treino): streaming do chat, temas táticos restantes (atração, sobrecarga, eliminação da defesa, táticas defensivas, redes de mate, xeques descobertos), repertório pessoal de aberturas e modo raciocínio; depois Fase 6 (relógio e tempo por lance, configurações/perfil, posição personalizada, modos de jogo, perfis de adversário, acessibilidade) e Fase 7.

## 2026-12-19 — Streaming do chat do treinador e seis temas táticos restantes

**Feito**
- **Streaming NDJSON do chat** (`ai/ollama.ts`, `services/chat.ts`, `routes/coach.ts`, `web/lib/api.ts`, `CoachChatPage.tsx`): `POST /api/coach/chat/conversations/:id/messages/stream` valida antes do hijack (400/404/503 continuam respostas HTTP normais), chama `streamChatWithOllama` (`stream: true`), emite `{type:'delta'|'done'|'error'}` e persiste a resposta completa ao final. Cancelar a conexão aborta o `AbortController` no servidor e remove a mensagem pendente; falha no meio do stream também faz rollback da mensagem/título. O cliente (`sendChatMessageStream`/`streamChatMessage`) mostra os deltas no balão com cursor, troca **Enviar** por **Parar** (aborta e devolve o texto ao campo com aviso) e limpa o stream ao trocar de conversa/desmontar. O endpoint antigo sem streaming permanece.
- **6 temas táticos restantes** curados e verificados (`training/content.ts`, `training/puzzles.ts`, `web/lib/api.ts`, `InsightsPanel.tsx`): `atracao` (Atração), `sobrecarga` (Sobrecarga), `eliminacao-defesa` (Eliminação da defesa), `defensivas` (Táticas defensivas), `redes-mate` (Redes de mate) e `xeques-descobertos` (Xeques descobertos). Banco curado passa a 17 exercícios em 15 categorias (14 táticas + finais):
  - `atracao-rainha-b8`: `Qxb8+ Kxb8 Rd8#`;
  - `sobrecarga-dama-b6`: `Qxb6 Qxb6 Re8#` (explicação registra que a melhor defesa preta evita capturar com xeques e perde a torre, ~+1,9 no Stockfish);
  - `eliminacao-defesa-bispo`: `Qxd8+ Bxd8 Re8#`;
  - `defensiva-estalque-dama`: `Qh3+ Kxh3`, 2 plies terminando em lance preto e empate por afogamento (teste verifica `isStalemate()` e não mate);
  - `rede-mate-dama-bispo`: `Qxf7+ Kh8 Bxg7#`;
  - `descoberto-cavalo-f6`: `Nf6+ Kc7 Nxe8+ Kc8`.
  Cada exercício tem primeiro lance = `bestmove` do Stockfish real (profundidade 14, 700 ms) e linha legal em `chess.js`; candidatos ambíguos/reprovados no Stockfish ficaram fora.
- **Docs**: `docs/COACH.md` (endpoint, streaming, Parar, rollback, 9 testes), `docs/TRAINING.md` (15 temas, 17 exercícios, descrição dos novos), `README.md` (chat com streaming, treino, limitações), `TASKS.md` (streaming do chat e temas táticos marcados; treino de aberturas/repertório e Lichess seguem pendentes), `DECISIONS.md` (D-033 streaming NDJSON; D-034 temas táticos).

**Verificação**
- `npm run typecheck` (server + web): verde.
- `npm run build`: verde (web 514,17 kB / 150,94 kB gzip; CSS 36,79 kB).
- Testes direcionados: `test/training-content.test.ts` (4, inclui afogamento), `test/training.test.ts` (13), `test/chat.test.ts` (9, inclui streaming com deltas + persistência, falha no meio com rollback e validação 400 vazia/>2000 sem chamar o Ollama) → 3 arquivos, 26 testes verdes, 3,21 s.
- Suíte completa do servidor: **15 arquivos verdes + 1 arquivo opt-in pulado; 127 testes verdes + 3 pulados; 44,66 s**.
- QA no navegador real (build em 127.0.0.1:3001, servidor reiniciado): `/training` exibiu os chips dos novos temas; filtro **Táticas defensivas** carregou o exercício de afogamento; largura 390×844 com `scrollWidth` 380 (sem overflow). `/coach` com Ollama real (`gemma3:4b`): primeira pergunta levou ~21 s e foi persistida com resposta em português; segunda respondeu rápido; terceira pergunta longa foi cancelada com **Parar** — o texto voltou ao campo, a mensagem pendente saiu da conversa, o aviso "Resposta cancelada. A mensagem voltou para o campo." apareceu e a conversa manteve as 4 mensagens anteriores. Conversa de QA removida via API (lista vazia).

**Limitações registradas**
- `sobrecarga-dama-b6`: a linha da solução é ilustrativa; a melhor defesa preta não recaptura em b6 e joga xeques, perdendo a torre (~+1,9) — a explicação deixa isso explícito.
- `defensiva-estalque-dama`: solução curta de 2 plies que termina em empate por afogamento, não em mate.
- Ollama local (`gemma3:4b`) tem qualidade pedagógica variável e a primeira resposta do chat leva ~21 s (inclui carga do modelo); sem geração em lote de explicações, sem treino de memorização de aberturas/repertório pessoal e sem medição de alucinações em 100 posições.
- Níveis 1500–2800 dos bots continuam sem separação medida; amostra real no banco segue pequena (3 partidas, 1 análise).

**Próximo passo exato**
- Prioridade 2 restante: treino de aberturas ("qual o próximo lance?") e repertório pessoal; modo raciocínio no treino; geração em lote das explicações com barra de progresso; melhorias de pedagogia/memória do coach; medir alucinações em 100 posições; separar níveis 1500–2800 dos bots; depois Fase 6 (relógio/tempo por lance, configurações/perfil, marcar casas/desfazer/dica/posição personalizada, coach ao vivo/partida cega, perfis adversário, acessibilidade/mobile) e Fase 7 (E2E/CI/segurança/cross-platform/backup/auditoria final).

## 2026-12-19 — Treino de aberturas ("qual é o próximo lance?") e repertório pessoal

**Feito**
- **Banco** (`db.ts`): `opening_repertoire(opening_id, color CHECK w/b, created_at, PK(opening_id,color))`, `opening_attempts(id, opening_id, color, ply, expected_san, played_san, correct CHECK 0/1, created_at)` e índice `(opening_id, color, created_at DESC)`; sem FK por serem linhas estáticas de `OPENINGS`.
- **Serviço e rotas** (`services/openings.ts`, `routes/training.ts`): `GET /api/training/openings/repertoire` (8 aberturas × 2 lados com `steps`, `selected`, tentativas, acertos e precisão), `PUT /api/training/openings/:id/repertoire` (`{color, selected}`; schema estrito), `GET /api/training/openings/:id/quiz?color=w|b` (primeiro ply do lado, FEN, `lastMoveUci`, passo/total, sem revelar a solução) e `POST /api/training/openings/:id/quiz/move` (`{color, ply, san}`; SAN normalizado por `chess.js`). Erro registra tentativa e devolve `expected` + mesma posição; acerto avança para o próximo ply do lado (FEN inclui a resposta do adversário) ou retorna `completed: true, next: null`. Rejeita abertura inexistente (404), cor inválida, ply fora da linha, lado errado e SAN ilegal sem registrar tentativa.
- **UI** (`web/lib/api.ts`, novo `OpeningTrainer.tsx`, `TrainingPage.tsx`): na aba **Aberturas**, seletor **Estudar / Praticar repertório**; treino lista cada abertura com lados Brancas/Pretas, passos da linha, acertos/tentativas/precisão e botões **Adicionar/No repertório** e **Treinar**; sessão com tabuleiro (orientação pelo lado, último lance, tema, coordenadas), contador de passo, feedback acessível (alerta em erro / status em acerto), estatísticas da sessão, repetir, próxima abertura e voltar ao repertório. O repertório e as estatísticas atualizam a cada tentativa. `OpeningsTab.tsx` não foi alterado.
- **Docs**: `docs/TRAINING.md` (§6 treino/repertório, API, limitações), `README.md`, `TASKS.md` (item marcado), `DECISIONS.md` D-035.

**Verificação**
- `npm run typecheck` (server + web): verde.
- Testes direcionados: `test/openings.test.ts` (7), `test/training.test.ts` (13), `test/training-content.test.ts` (4) → 3 arquivos, 24 testes verdes, 4,38 s. `openings.test.ts` cobre repertório vazio (16 itens; Italiana 3 lances brancas/2 pretas), seleção/remoção/persistência, 404/400, início sem vazamento da solução, fluxo Italiana brancas com erro `d4` → `e4`/`Nf3`/`Bc4` (estatísticas 4 tentativas, 3 acertos, 75%), validações e passeio completo das 8 aberturas × 2 lados até `completed`.
- Suíte completa do servidor: **16 arquivos verdes + 1 arquivo opt-in pulado; 134 testes verdes + 3 pulados; 45,77 s**.
- `npm run build`: verde (web 525,78 kB / 153,37 kB gzip; CSS 37,25 kB; aviso de chunk >500 kB já existente).
- QA no navegador real (build em 127.0.0.1:3001, servidor reiniciado): `/training` → Aberturas → **Praticar repertório** → **Adicionar** Italiana brancas (resumo passou a "1 lado escolhido"); **Praticar repertório (1)** abriu "Lance 1 de 3" com posição inicial; lance errado `d2-d4` mostrou "Não é esse: d4. Na linha, o lance é e4. Tente de novo." (sessão 0/1); `e2-e4` mostrou "Correto: e4…" e avançou com a resposta `e5` no tabuleiro (1/2, Lance 2 de 3); `g1-f3` incluiu `Nc6` (2/3); `f1-c4` concluiu com "Linha concluída", "3 de 4 tentativas corretas (75%)" e botões Voltar/Repetir. Repertório mostrou "3/4 acertos (75%)" e totais "4 tentativas registradas · 3 acertos (75%)"; após recarregar a página, seleção e estatísticas persistiram. Largura 390×844 (lista e sessão): `scrollWidth` 380, sem overflow. Console: apenas o 404 pré-existente de `/api/analyses/.../report`; nenhum erro novo. Linhas de QA removidas do banco local (`opening_attempts` 4→0, `opening_repertoire` 1→0) e API conferida zerada.

**Limitações registradas**
- O quiz cobre só a linha principal curada das 8 aberturas × 2 lados: sem ramificações fora da linha, sem importar repertório externo e sem avaliar a qualidade da linha com Stockfish; a precisão é de memorização (acertos/tentativas registradas, erros contam).
- Repertório e tentativas ficam apenas no SQLite local; não há sincronização nem exportação.

**Próximo passo exato**
- Prioridade 2 restante: modo raciocínio no treino; melhorias de pedagogia/memória do coach; medir alucinações em 100 posições; separar níveis 1500–2800 dos bots; puzzles externos Lichess CC0; depois Fase 6 (relógio/tempo por lance, configurações/perfil, marcar casas/desfazer/dica/posição personalizada, coach ao vivo/partida cega, perfis adversário, acessibilidade/mobile) e Fase 7 (E2E/CI/segurança/cross-platform/backup/auditoria final).

## 2026-12-20 — Geração em lote das explicações do treinador com barra de progresso

**Feito**
- **Serviço** (`apps/server/src/services/coach.ts`): jobs em lote em um `Map` na memória do processo (até 20 jobs, remove finalizados antigos), tipos exportados `BatchExplanationItem`, `BatchExplanationJob` e funções `startBatchExplanations(db, analysisId, {plies?, force?})`, `getBatchJob(id)`, `getLatestBatchJob(db, analysisId)`, `cancelBatchJob(id)`. Ordenação por prioridade real: `decisive-blunder` (0), `blunder`, `mistake`, `inaccuracy`, `acceptable`, `very-good`, `good`, `excellent`, `best` (8), empate por `ply`. Processamento em background chama `explainMove` com `AbortSignal`, mesmo contrato/retry/schema/cache; cada item `pending|generated|cached|failed`. Falha para o job em `failed` mantendo o cache parcial; cancelamento marca o lance atual pendente como `failed`, incrementa `processed/failed` na hora, muda para `cancelled` e aborta a chamada HTTP (sem continuar nos próximos itens).
- **Rotas** (`apps/server/src/routes/coach.ts`): `POST /api/analyses/:id/explanations/batch` (202, body estrito `{plies?: int[1..1000], force?: bool}`), `GET /api/analyses/:id/explanations/batch` (200 `{job}` ou `{job:null}`, valida análise 404/409), `GET /api/coach/explanations/batch/:id` (404 se não existir) e `POST /api/coach/explanations/batch/:id/cancel`. Segundo lote em andamento na mesma análise → 409; `plies` vazio/fora do intervalo/campos extras → 400. O `{job:null}` evita 404 esperado no console do navegador ao abrir a análise.
- **Cliente e UI** (`apps/web/src/lib/api.ts`, novo `features/analysis/BatchExplanationsPanel.tsx`, `AnalysisPage.tsx`): tipos `BatchExplanationItem`/`BatchExplanationJob` e métodos `startExplanationsBatch`, `getLatestExplanationsBatch` (desembrulha `{job}`), `getExplanationsBatch`, `cancelExplanationsBatch`. Painel entre `ReportPanel` e `CoachPanel`: carrega o último job ao montar, faz polling de 1 s enquanto `running` (limpa timer ao desmontar), barra `role="progressbar"` com `aria-valuemin=0`, `aria-valuemax=total`, `aria-valuenow=processed` e largura %, contagens de geradas/em cache/falhas, lance atual + classe (`CLASS_BADGE`), avisos de conclusão/cancelamento/falha com `role="status"`/`role="alert"`, botões **Gerar explicações em lote**, **Cancelar geração em lote**, **Continuar de onde parou** (sem `force`; após falha/cancelamento) e **Gerar de novo (refazer)** (`force:true`; após `done`). Textos registram a limitação do Ollama local e que o job fica na memória do servidor.
- **Docs**: `docs/COACH.md` (endpoints, §7 e nova §9), `README.md` (recurso, testes, limitações), `TASKS.md` (linha 53 marcada), `DECISIONS.md` (D-036).

**Verificação**
- `npm run typecheck` (server + web): verde.
- Testes direcionados: `test/coach-batch.test.ts` (4), `test/coach.test.ts`, `test/chat.test.ts` → 3 arquivos, 19 testes verdes, 10,88 s. `coach-batch.test.ts` cobre: validação 404/409/400 e `{job:null}`; lote de 7 lances com vacina de prioridade (itens na ordem esperada), 7 geradas, cache recuperado por `GET /explain/:ply`, segundo lote 100% cache sem chamada ao modelo e `force` regenerando; conflito 409 e cancelamento com 1 falha/6 pendentes; falha HTTP 500 para em 1 lance, cache preservado e retomada usa cache.
- Suíte completa do servidor: **17 arquivos verdes + 1 arquivo opt-in pulado; 138 testes verdes + 3 pulados; 51,53 s**.
- `npm run build`: verde (web 531,90 kB / 154,76 kB gzip; CSS 37,37 kB / 7,28 kB gzip; aviso de chunk >500 kB já existente).
- QA real no navegador (build novo em 127.0.0.1:3001; servidor produção PID 6868): viewport 390×844 em `/analysis/c2d0c93f-feb1-4fc8-8fbc-bba6319ab747`. Estado inicial do painel, `scrollWidth` 380 sem overflow e **console 0 erros/0 avisos** após `GET .../batch` retornar 200 `{job:null}`. Clique em **Gerar explicações em lote**: job `running`, barra `aria-valuenow=0`/`aria-valuemax=60`, texto “Gerando 19. d4… Erro grave”, botão Cancelar visível e Gerar desabilitado. Em execução real com `gemma3:4b`, o primeiro lance (`19. d4`, `blunder`) foi gerado em ~106 s; o polling da UI avançou para 1 de 60 (2%, Geradas: 1) e “Gerando 20. Qd3… Erro”, o cache correspondeu a `GET /api/analyses/.../explain/37` (`200`, `cached:true`, `model:gemma3:4b`, `classificacao:blunder`). Cancelamento: UI passou a 2 de 60 (3%, Geradas: 1, Falhas: 1) com aviso e botão **Continuar de onde parou**; API do lote `{job}` com `status:'cancelled'`, `processed:1`, `failed:1`, `currentPly:null`. Em seguida o segundo disparo real foi cancelado de imediato (1 de 60, Falhas: 1) para conferir o job; a explicação de QA foi removida do banco (`coach_explanations` 1→0) e a checagem final confirmou 0 linhas. Observação: o teste de cancelamento anterior à mudança de `{job:null}` mostrou que a UI antes ficava em 0 falhas até o próximo poll; o `cancelBatchJob` passou a contabilizar o item atual na hora, e a UI final confirma 1/60 e 1 falha imediatamente.

**Limitações registradas**
- Jobs em lote vivem só na memória do processo: reiniciar o servidor perde o progresso do job (o cache em `coach_explanations` permanece e **Continuar de onde parou** refaz só o que falta). Processamento sequencial, um lote por análise e falha em um lance interrompe o lote sem retry automático.
- Geração real com `gemma3:4b` é lenta (~106 s no primeiro lance); o lote cobre todos os lances da análise na UI (a API aceita `plies`, mas a UI ainda não oferece seleção parcial). Durante o lote o modelo local fica ocupado.

**Próximo passo exato**
- Prioridade 2 restante: modo raciocínio no treino; melhorias de pedagogia/memória do coach; medir alucinações em 100 posições; separar níveis 1500–2800 dos bots; puzzles externos Lichess CC0; depois Fase 6 e Fase 7.

