# TASKS — ChessCoach

## Fase 1 — Fundação jogável (concluída; pendências remanejadas)

- [x] Ler o manual integralmente
- [x] Inspecionar ambiente (Node, Ollama, CPU, RAM, rede)
- [x] Baixar Stockfish oficial
- [x] Definir arquitetura e decisões (DECISIONS.md)
- [x] Scaffold npm workspaces (server + web)
- [x] Banco SQLite (games, moves)
- [x] Serviço de jogo com replay/validação (chess.js)
- [x] Integração UCI do Stockfish (fila, níveis, timeout, restart)
- [x] API REST (partidas, lances, PGN, undo, resultado, motor, health)
- [x] Testes de regras (perft, casos especiais, 37 testes verdes)
- [x] Testes de API e motor (Stockfish real)
- [x] UI Fase 1: shell, tela de nova partida, tela de jogo
- [x] Tabuleiro com arrastar/clique, destaques, xeque, promoção, temas
- [x] Partida completa vs. Stockfish (brancas e pretas, retomada)
- [x] Desfazer, desistir, reivindicar empate (tripla repetição / 50 lances)
- [x] PGN import/export na API (UI na Fase 5 — análise)
- [x] Smoke test no navegador (cliques, promoção, undo, resign, draw, pretas)
- [x] `typecheck`, `test`, `build` verdes
- [x] Auditoria da Fase 1 (smoke + testes + limpeza dos dados de teste)
- [ ] Relógio de partida — remanejado para Fase 6 (UI/experiência)
- [ ] Tela Histórico — remanejada para Fase 5 (concluída na UI de análise)
- [ ] Tela Configurações/Perfil — remanejada para Fase 6
- [ ] Testes automatizados de UI (E2E) — entram junto com a Fase 7

## Fase 2 — Análise Stockfish (concluída)

- [x] `StockfishEngine.analyse` (MultiPV, profundidade, `go depth … movetime`, parser de `info`)
- [x] Metodologia de classificação contextual e precisão ChessCoach (docs/ANALYSIS.md)
- [x] Tabela `analyses`, fila serializada, cache por fingerprint, cancelamento entre posições
- [x] Relatório: avaliações, melhor jogada, alternativas, tags, fases, resumo por cor, momentos críticos
- [x] Endpoints REST (`POST /api/games/:id/analysis`, `GET /api/analyses/:id`, cancelar, listar)
- [x] Testes unitários de métricas + teste de integração com Stockfish real (73 testes verdes)
- [x] UI de análise de partida (tabuleiro navegável, gráfico, lista de lances, momentos críticos)
- [ ] Variantes jogáveis na UI de análise (alternativas exibidas; sem tabuleiro de exploração próprio)
- [ ] Revisão visual/UX do relatório com o coach (pendente de validação com usuários)

## Fase 3 — Coach Ollama (backend concluído; lote pendente)

- [x] Cliente Ollama local (status/modelos, timeout, cancelamento, erros)
- [x] Pacote de fatos do lance em JSON (FEN, SAN/UCI, avaliações, melhor lance, alternativas, linhas, fase, nível, fatos-chave determinísticos)
- [x] Contrato JSON validado (10 campos) + validação de todo SAN citado contra os lances dos fatos + schema dinâmico
- [x] Endpoints de explicação e persistência (`coach_explanations`, cache por análise/ply/modelo, `force`, retry com correção, fallback 503 “Coach indisponível, tentando de novo.”)
- [x] Testes simulados e teste real opt-in com `gemma3:4b` (88 verdes + 1 real opt-in na época)
- [x] Documentação em `docs/COACH.md`
- [x] UI do painel do treinador integrada à análise (CoachPanel com fallback visual e cancelamento)
- [x] Tela de histórico com importação/exportação PGN e exclusão
- [x] Chat livre do treinador sem streaming (2026-12-19): histórico de conversas no SQLite, contexto de partida + última análise, exclusão, tratamento de falha do Ollama
- [x] Streaming das respostas do chat (2026-12-19): rota `/messages/stream` em NDJSON, deltas no balão, botão Parar/cancelamento, rollback em falha no meio; 9 testes em `test/chat.test.ts`
- [x] Geração em lote das explicações com barra de progresso (2026-12-20): job assíncrono em memória com prioridade para erros/imprecisões, polling 1 s, cancelamento, repetição usando cache, `force`, barra `role="progressbar"`, 4 testes em `test/coach-batch.test.ts`
- [ ] Medir taxa de alucinações em 100 posições com o modelo padrão (meta do manual) — quando houver modelo maior ou GPU

## Fase 4 — Treinamento (concluída; evolução do banco pendente)

- [x] Tabelas `puzzles`, `puzzle_progress`, `puzzle_attempts`
- [x] Exercícios gerados dos erros próprios ao concluir a análise (dedupe, vínculo com partida/análise/ply, sync no boot)
- [x] Repetição espaçada 1/3/7/14/30 dias (nível 0–5; erro zera e volta em 1 dia)
- [x] Banco curado: 17 exercícios em 14 temas táticos + finais — verificados com Stockfish real + chess.js (atualizado em 2026-12-19)
- [x] Biblioteca: 8 aberturas (ideias, planos, erros, armadilhas) e 12 lições (8 estratégia + 4 finais)
- [x] API: overview, listagem sem solução, resolução por sequência SAN, desistência, biblioteca (com validação por schema)
- [x] UI `/training`: Praticar (estatísticas, filtros, tabuleiro, dica, tentar de novo, próxima revisão), Aberturas (tabuleiro navegável + armadilha), Fundamentos
- [x] 13 testes novos (conteúdo + fluxo completo, incluindo exercício de análise real); `typecheck`, `test` (101) e `build` verdes
- [x] Smoke no navegador com dados de teste removidos ao final
- [x] Documentação `docs/TRAINING.md` e decisões D-017 a D-021
- [x] Mais temas táticos (2026-12-19): mate em 2, espeto, ataque descoberto (xeque duplo), desvio e sacrifício, verificados com Stockfish
- [x] Temas táticos restantes (2026-12-19): atração, sobrecarga, eliminação da defesa, táticas defensivas (empate por afogamento), redes de mate e xeques descobertos, verificados com Stockfish real
- [x] Treino de aberturas (“qual o próximo lance?”) e repertório pessoal (2026-12-19): quiz lance a lance com repertório local por lado, tentativas e acertos; 7 testes em `test/openings.test.ts`
- [ ] Puzzles externos (base aberta Lichess CC0)
- [x] Soluções alternativas de primeiro lance (declaradas nos curados ou MultiPV da análise até 15 cp do melhor), mostradas no desfecho (2026-12-19)

## Melhorias de jogo e calibração dos bots (2026-12-19)

- [x] Atraso humanizado do bot (0,45–1,1 s + cálculo, cancelável, “pensando…” visível)
- [x] Sons sintetizados (lance, captura, roque, xeque, promoção, mate, vitória, derrota, empate) com caixa “Sons” persistida
- [x] Animação do tabuleiro em 220 ms e transição suave dos destaques
- [x] Ferramenta de calibração dos níveis (`calibrate-cli.ts`: posições e partidas) + teste opt-in `ENGINE_CALIBRATION=1`
- [x] Resultados documentados em `docs/BOT-LEVELS.md`
- [ ] Separar com confiança os níveis 1500–2800 (partidas mais longas/mais jogos ou outro esquema de dificuldade)

## Fase 5 — Estatísticas e evolução (concluída em 2026-12-19; ver limitações em `docs/STATS.md`)

- [x] Painel de estatísticas com dados reais — primeira fatia (2026-12-19): partidas por cor/nível, resultados, precisão/erros/fases da última análise de cada partida, treino por tema, 8 semanas de atividade, linha do tempo (`/stats`, `docs/STATS.md`)
- [x] Sequência de dias (streak), dias ativos e tempo médio de treino (2026-12-19; streak em data UTC)
- [x] Rating próprio (Glicko-2 interno, não oficial) e rating de treino separado (Glicko-2 a partir das tentativas)
- [x] Gráficos de evolução (precisão, rating de jogos e treino, erros por fase, vitórias/empates/derrotas, treino por semana) com filtros de período (7/30/90 dias, 6 meses, 1 ano, todo o histórico e personalizado)
- [x] Radar de habilidades em 9 dimensões (tática, cálculo, abertura, estratégia/meio-jogo, finais, defesa, ataque, conversão e gestão de tempo como proxy) a partir de dados reais, com janela anterior e confiança
- [x] Relatório pós-partida persistido com fatos determinísticos do Stockfish + narrativa Ollama opcional validada em 4 blocos (resumo, diagnóstico, pedagogia e plano de ação) e fallback determinístico
- [x] Plano de estudo semanal personalizado persistido (7 atividades, status todo/done/skipped, reorganizar)
- [x] Conquistas (8 marcos derivados dos dados) e metas semanais saudáveis opcionais, sem pontos nem punição
- [x] Diagnóstico de estilo (6 tendências observadas, não personalidade) e treino adaptativo (categoria por acertos/erros reais com motivo e evidências)

## Fase 6 — Design, perfil e experiência

- [ ] Relógio de partida (3+2, 5+0, 10+0, 15+10) e registro de tempo por lance
- [ ] Tela Configurações e Perfil (modelo Ollama, tema, som, coordenadas, nível de assistência, idioma)
- [x] Setas no tabuleiro com o botão direito (arrastar entre duas casas; arrastar de novo apaga; limpa ao trocar de posição)
- [x] Navegação por setas do teclado (← volta, → avança) na análise e nas aberturas
- [ ] Marcações de casa no tabuleiro, modo treino com desfazer/dica, posição personalizada
- [x] Sons dos lances e do fim de jogo com opção de desligar (feito no jogo; falta na análise)
- [ ] Modos de jogo: coach ao vivo, partida cega à análise (só análise no final)
- [ ] Perfis de adversário (agressivo, defensivo, posicional, tático, simplificador, adaptativo)
- [ ] Revisão de acessibilidade (ARIA do tabuleiro, leitor de tela para lances), responsividade e polimento visual

## Fase 7 — Auditoria final e entrega

- [ ] Testes E2E de UI, revisão de segurança e desempenho
- [ ] Calibração experimental dos níveis de motor < 1320
- [ ] Auditoria requisito × status com evidências e limitações
- [ ] README final, guia de instalação/execução e checklist de licenças (Stockfish GPL, Lichess CC0)
