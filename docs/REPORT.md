# Relatório — testes, fuzz, simulação de usuário e diagnóstico (2026-12-19)

## 1. O que foi verificado

| Verificação | Resultado |
|---|---|
| `npm run typecheck` (server + web) | verde |
| `npm test -w @chesscoach/server` | 13 arquivos, 116 testes verdes, 3 pulados (opt-in reais) |
| `npm run build` | verde (web 466,96 kB / 140,15 kB gzip) |
| Fuzz de API contra servidor isolado (porta 3101, banco temporário, Ollama apontando para porta fechada) | 2 execuções de 118 requisições; **0 respostas 500**, **0 falhas inesperadas** |
| Logs do servidor de fuzz | só 503 esperados do chat offline; nenhum stack trace nem erro não tratado |
| Simulação de usuário no navegador (build servido em 3101) | todas as rotas visitadas; nenhum erro de console, nenhuma exceção não tratada, nenhuma requisição inesperada ≥ 400 |
| Banco real `data/chesscoach.db` | intacto: 2 partidas, 1 análise, 14 exercícios, 0 tentativas, 0 conversas/mensagens |
| Servidor de preview `http://127.0.0.1:3001` | reiniciado com o build novo; `/api/health` = 200; rótulo novo visível em `/analysis` |

Limpeza feita: scripts temporários `fuzz-tmp.mjs` e `seed-fuzz-tmp.mjs` removidos, banco temporário `chesscoach-fuzz.db*` apagado, servidor de fuzz (3101) e processos Stockfish órfãos encerrados.

## 2. Fuzz de API — o que foi atacado

- Métodos errados, corpo vazio, `null`, array, JSON malformado, campos extras, campos faltando, tipos errados, enums inválidos.
- IDs desconhecidos, IDs muito longos, query params inválidos (`limit`, `offset`, filtros), paginação absurda.
- Partida: lances ilegais, lance sem `by`, lance após o fim (409), desfazer após o fim (409), desistir duas vezes (idempotente), mudar resultado após o fim (409), resultado/motivo inválidos (400), desfazer mais lances do que existem, empate por tripla repetição/50 lances.
- Análise: partida vazia (400), partida inexistente (404), parâmetros inválidos, análise duplicada, cancelar análise inexistente.
- Importação de PGN: PGN inválido, lance ilegal, PGN com 1 MB, cabeçalhos estranhos, cor inválida.
- Treino: enviar jogada no lugar errado, linha par, linha errada, desistir duas vezes, puzzle inexistente, filtros inválidos.
- Chat: conversa inexistente, mensagem vazia/ gigante, Ollama offline (503), exclusão concorrente.
- Concorrência: dois lances iguais em paralelo (um 200, um 400); dois resultados em paralelo (200/200, idempotente); duas exclusões em paralelo.

Observação (não é falha): o Fastify/AJV converte tipos por padrão, então `engineLevel: "800"` (string) é aceito como número; `"abc"` devolve 400. Mantido o comportamento padrão do framework.

## 3. Simulação de usuário "burro" no navegador

Feita em servidor isolado (3101), com dados semeados via API (partidas em andamento, importada e analisada, conversas de chat) e depois apagados. Em cada tela: clicar em todos os botões habilitados (repetido), clicar em casas aleatórias do tabuleiro, digitar lixo, confirmar exclusões, abrir e cancelar confirmações.

| Tela | O que foi feito | Resultado |
|---|---|---|
| `/` (nova partida) | clicar cartões de cor, começar partida | ok, navegou para `/play/:id` |
| `/play/:id` (em andamento) | clicar todos os botões, desistir (confirmar em duas etapas), clicar casas aleatórias antes e depois do fim, trocar tema | ok; jogo encerrado como derrota por desistência; tabuleiro travado depois do fim; sem erros |
| `/analysis` (histórico) | importar PGN vazio (botão desabilitado), PGN inválido (mensagem clara), PGN válido com cabeçalhos esquisitos (importou e abriu a análise), cancelar exclusão, excluir todas as partidas, estado vazio | ok; estado vazio amigável; sem erros |
| `/analysis/:gameId` | analisar partida, navegar lances (`»`), pedir explicação ao treinador com Ollama offline | ok; análise concluída; aviso visível "Coach indisponível…"; sem erros |
| `/analysis/nao-existe`, `/play/nao-existe` | abrir ID inválido | ok; tela "OPS" com mensagem e botões de saída |
| `/play/:id` de partida importada | clicar tabuleiro e botões | ok; somente leitura (Desfazer/Desistir desabilitados) |
| `/training` | abas Praticar/Aberturas/Fundamentos, filtros, Ver dica, Ver solução, Próximo, Tentar de novo, casas aleatórias | ok; acerto/erro registrados; contadores e repetição espaçada atualizados |
| `/coach` | Começar conversa, Nova conversa repetidas vezes, excluir conversas, enviar mensagem com Ollama offline | ok; 503 tratado com aviso visível, mensagem devolvida ao campo, sem bolha "pendente" presa |
| `/stats` | Atualizar, com dados e sem dados | ok; sem `NaN`/`Infinity`; estados vazios corretos |
| `/rota-que-nao-existe` | abrir rota inexistente | ok; página 404 com links |

Limitação: o clique em casas do tabuleiro foi feito por `element.click()` programático (o clique sintético da ferramenta de preview não aciona os handlers do react-chessboard). Arrastar peças e o modal de promoção não foram exercitados nesta rodada.

## 4. Bugs encontrados e corrigidos

1. **Rótulo prometia análise que não acontecia** (`apps/web/src/features/analysis/HistoryPage.tsx`): o botão dizia "Importar e analisar", mas só importava e abria a página da partida, onde é preciso clicar em "Analisar partida". Rótulo corrigido para **"Importar partida"**.
2. **Partida importada aparecia com o adversário "Stockfish"** (`apps/web/src/features/play/GameScreen.tsx`): no cabeçalho do tabuleiro, partidas importadas mostravam "Stockfish" como adversário. Agora mostram **"Adversário"** quando `mode === 'imported'`.

Nenhum erro 500, nenhum crash, nenhuma exceção no console e nenhuma inconsistência de dados foi encontrada nas baterias de API e de navegador.

## 5. O que falta no projeto (backlog por fase)

### Fase 5 — Estatísticas e evolução
- Rating próprio e rating de treino.
- Gráficos de evolução (precisão, rating, erros por fase, V/E/D) com filtros de período.
- Radar de habilidades a partir de dados reais.
- Relatório pós-partida (resumo em 3 frases, lição principal, exercício recomendado).
- Plano de estudo semanal personalizado.
- Conquistas e metas saudáveis.
- Diagnóstico de estilo e treino adaptativo.

### Fase 4 e treino (evolução)
- Temas táticos restantes: atração, sobrecarga, eliminação da defesa, táticas defensivas, redes de mate, xeques descobertos.
- Treino de aberturas ("qual o próximo lance?") e repertório pessoal.
- Puzzles externos (base aberta Lichess CC0).

### Fase 3 — Coach
- Streaming das respostas do chat.
- Geração em lote das explicações com barra de progresso.
- Medir taxa de alucinações em 100 posições com o modelo padrão (precisa de modelo maior ou GPU).

### Fase 2 — Análise
- Variantes jogáveis na UI de análise (alternativas são exibidas, sem tabuleiro de exploração próprio).
- Revisão visual/UX do relatório com o coach.

### Fase 6 — Design, perfil e experiência
- Relógio de partida (3+2, 5+0, 10+0, 15+10) e tempo por lance.
- Tela de Configurações e Perfil (modelo Ollama, tema, som, coordenadas, assistência, idioma).
- Setas/marcações no tabuleiro, modo treino com desfazer/dica, posição personalizada.
- Sons na tela de análise (já existem no jogo).
- Modos de jogo: coach ao vivo, partida cega à análise.
- Perfis de adversário (agressivo, defensivo, posicional, tático, simplificador, adaptativo).
- Revisão de acessibilidade (ARIA do tabuleiro, leitor de tela), responsividade e polimento visual.
- Separar com confiança os níveis 1500–2800 (partidas mais longas ou outro esquema).

### Fase 7 — Auditoria final e entrega
- Testes E2E de UI (os testes de navegador desta rodada foram manuais/scripts temporários), revisão de segurança e desempenho.
- Calibração experimental dos níveis abaixo de 1320.
- Auditoria requisito × status com evidências e limitações.
- README final, guia de instalação/execução e checklist de licenças (Stockfish GPL, Lichess CC0).
