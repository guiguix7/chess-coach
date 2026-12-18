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
- [x] PGN import/export na API (UI entra na Fase 5 — análise)
- [x] Smoke test no navegador (cliques, promoção, undo, resign, draw, pretas)
- [x] `typecheck`, `test`, `build` verdes
- [x] Auditoria da Fase 1 (smoke + testes + limpeza dos dados de teste)
- [ ] Relógio de partida — remanejado para Fase 6 (UI/experiência)
- [ ] Tela Histórico — remanejada para Fase 5 (junto com análise)
- [ ] Tela Configurações/Perfil — remanejada para Fase 6
- [ ] Testes automatizados de UI (E2E) — entram junto com a Fase 7

## Fase 2 — Análise Stockfish (backend concluído; UI na Fase 5)

- [x] `StockfishEngine.analyse` (MultiPV, profundidade, `go depth … movetime`, parser de `info`)
- [x] Metodologia de classificação contextual e precisão ChessCoach (docs/ANALYSIS.md)
- [x] Tabela `analyses`, fila serializada, cache por fingerprint, cancelamento entre posições
- [x] Relatório: avaliações, melhor jogada, alternativas, tags, fases, resumo por cor, momentos críticos
- [x] Endpoints REST (`POST /api/games/:id/analysis`, `GET /api/analyses/:id`, cancelar, listar)
- [x] Testes unitários de métricas + teste de integração com Stockfish real (73 testes verdes)
- [ ] UI de análise de partida (tabuleiro navegável, variantes, gráfico, painel do coach) — Fase 5 (junto com histórico/estatísticas)
- [ ] Revisão visual/UX do relatório com o coach (Fase 3/5)

## Fase 3 — Coach Ollama (backend de explicações concluído; chat/UI pendentes)

- [x] Cliente Ollama local (status/modelos, timeout, cancelamento, erros)
- [x] Pacote de fatos do lance em JSON (FEN, SAN/UCI, avaliações, melhor lance, alternativas, linhas, fase, nível, fatos-chave determinísticos)
- [x] Contrato JSON validado (resumo, classificação, explicação, alternativa, consequências, conceito, erro, pergunta, exercício, confiança) + validação de todo SAN citado contra os lances dos fatos + schema dinâmico
- [x] Endpoints de explicação e persistência (`coach_explanations`, cache por análise/ply/modelo, `force`, retry com correção, fallback 503 “Coach indisponível, tentando de novo.”)
- [x] Testes simulados (contrato, cache, retry, JSON inválido, HTTP, timeout, indisponibilidade) e teste real opt-in com `gemma3:4b` (15 + 1 testes; 88 verdes + 1 real opt-in)
- [x] Documentação em `docs/COACH.md` (limitações do modelo local e latência real registradas)
- [ ] Chat do treinador (streaming, histórico de conversas) — junto com a UI
- [ ] UI do treinador integrada ao tabuleiro e à análise + fallback visual “Coach indisponível, tentando de novo.” — Fase 5
- [ ] Medir taxa de alucinações em 100 posições com o modelo padrão (meta do manual) — quando houver modelo maior ou GPU

## Fases futuras

- Fase 4: táticas, estratégia, aberturas, finais, repetição espaçada, trilha de progressão
- Fase 5: estatísticas, relatórios, gráficos, diagnóstico de estilo, histórico, análise de partidas na UI
- Fase 6: design, temas, acessibilidade, responsividade, relógio, configurações, perfil
- Fase 7: auditoria final, testes completos (E2E), documentação e README
