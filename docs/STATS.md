# Estatísticas e evolução — ChessCoach (Fase 5)

Painel `/stats` (`InsightsPanel` + resumo legado) e endpoints `/api/stats/*`, `/api/training/adaptive` e
`/api/analyses/:id/report`. Todos os valores saem do SQLite local (`data/chesscoach.db`: `games`,
`moves`, `analyses`, `puzzles`, `puzzle_attempts`, `game_reports`, `training_plans`). Nada é estimado,
sorteado ou preenchido com exemplo: sem amostra, o campo é `0`, `null` ou `[]` e a tela mostra um estado
vazio explicando o que falta.

## 1. Endpoints

| Método e rota | Função |
|---|---|
| `GET /api/stats/overview` | Resumo legado: partidas e resultados por cor/nível, análise pela última análise concluída de cada partida, erros e fases, treino (tentativas, acerto, tempo médio, dias ativos, sequência em UTC, por tema), atividade em 8 semanas e linha do tempo das últimas 12 partidas finalizadas |
| `GET /api/stats/insights?from=&to=` | Período + rating de jogos e de treino, radar de 9 dimensões, estilo, tendências, conquistas e metas saudáveis. `from`/`to` são ISO 8601; datas inválidas ou `from > to` retornam `400`. Sem parâmetros, usa 90 dias até agora |
| `GET /api/stats/plan` | Plano de estudo da semana corrente (cria sob demanda se ainda não existir) |
| `POST /api/stats/plan/regenerate` | Recria as 7 atividades da semana a partir dos insights atuais (status voltam a `todo`) |
| `PATCH /api/stats/plan/activities/:activityId` | Corpo `{ "status": "todo" \| "done" \| "skipped" }`; `400` para status inválido, `404` para atividade/plano inexistente |
| `GET /api/training/adaptive` | Recomendação de treino adaptativo com motivo, evidências, filtro e puzzles |
| `POST /api/analyses/:id/report` | Corpo opcional `{ "force": true }`; gera/retorna o relatório pós-partida (`404` análise inexistente, `409` análise não concluída) |
| `GET /api/analyses/:id/report` | Relatório salvo; `404` se ainda não foi gerado |

## 2. Filtro de período

Presets na tela: 7 dias, 30 dias, 90 dias, 6 meses (180 dias), 1 ano (365 dias), todo o histórico e
personalizado (datas civis `De`/`Até`, interpretadas em horário local e enviadas em ISO). O período
efetivo aparece na tela com `from`, `to`, dias e amostra (partidas, partidas analisadas, lances do
jogador, tentativas de treino). A janela anterior para comparação tem a mesma duração e termina
imediatamente antes de `from`.

O estado "atual" do rating de jogos e do rating de treino é calculado com todos os eventos até `to`
(portanto reflete o fim do período consultado, sem partidas futuras); o histórico dos gráficos lista
apenas os pontos dentro de `[from, to]`.

## 3. Ratings internos (Glicko-2)

Implementação própria em `apps/server/src/analytics/glicko2.ts` (testes unitários). O selo é
`scale: "glicko2-internal"` e o texto na tela deixa explícito que **não é Elo oficial**.

| Rating | Fonte | Oponente / alvo | Observações |
|---|---|---|---|
| Jogos | Partidas finalizadas com resultado para o jogador (`games.result` diferente de nulo/`*`) | `engine_level` do bot (ou `1200` para partida sem nível). RD do oponente: `80` em níveis marcados como calibrados, `350` nos não calibrados | Estado inicial `1200`, RD `350`, volatilidade `0.06`. `history[]` traz rating, RD, delta, intervalo, resultado, rótulo/nível do oponente e `opponentCalibrated` |
| Treinamento | `puzzle_attempts` (acerto = 1, erro = 0) | Rating-alvo `800 + 300 × (dificuldade − 1)`, RD `100` | Separado do rating de jogos; nunca são misturados. `history[]` traz data, rating, RD, delta, acerto, categoria e dificuldade |

Cada rating atual informa `rd`, intervalo (`rating ± 2×RD`), quantidade de eventos, `confidence`
(`alta` com amostra ≥ 20, `media` ≥ 8, `baixa` abaixo) e `provisional` (RD > 100). Com poucas partidas
ou tentativas o intervalo é largo e a UI mostra "provisório" — não há precisão de Elo oficial.

## 4. Radar de habilidades (9 dimensões)

Cada entrada (`RadarEntry`) traz `dimension`, `label`, `value` (0–100 ou `null`), `previous` (janela
anterior de igual duração), `delta` (só quando os dois lados existem), `observations`, `games`,
`confidence`, `weakness`, `method` e `period { from, to }`. Valor é a precisão média (0–100%) da fonte.

| Dimensão | Fonte / método |
|---|---|
| `tatica` (Tática) | Se houver tentativas de treino no período **ou** na janela anterior, usa a taxa de acerto dos exercícios nas duas janelas (fonte única; janela sem tentativas fica `null`/amostra insuficiente). Caso contrário, precisão nos lances do jogador com captura, xeque, promoção ou mate |
| `calculo` (Cálculo) | Precisão nos lances cuja linha principal verificada do Stockfish tem 4 ou mais lances (`bestMove.pvSan.length >= 4`) |
| `abertura` (Abertura) | Precisão nos lances classificados na fase de abertura |
| `meioJogo` (Estratégia) | Precisão nos lances classificados no meio-jogo |
| `final` (Finais) | Precisão nos lances classificados no final |
| `defesa` (Defesa) | Precisão quando a avaliação antes do lance favorecia o adversário em pelo menos 100 cp (`evalBeforeMover <= -100`) |
| `ataque` (Ataque) | Precisão quando a avaliação antes do lance favorecia quem jogou em pelo menos 100 cp (`>= +100`) |
| `conversao` (Conversão) | Precisão quando a avaliação antes do lance era vantajosa em pelo menos 200 cp (`>= +200`) |
| `gestaoTempo` (Gestão de tempo) | Proporção de lances com tempo registrado entre 0,5 e 60 s (`moves.time_spent_ms`); é um proxy de ritmo, não analisa apuro de relógio |

O radar é desenhado em SVG com 9 eixos; cada cartão abaixo mostra valor, método, observações,
confiança, janela anterior e delta.

## 5. Estilo, tendências e gráficos

- **Diagnóstico de estilo**: 6 traços observados deterministicamente nos lances do período
  (`agressividade`, `iniciativa`, `defesa`, `conversao`, `ataquesPrematuros`, `consistencia`), com
  descrição, valor e aviso explícito de que é tendência observada — não personalidade nem rótulo fixo.
- **Gráficos** (SVG com `<title>`/tooltip e estados vazios): evolução do rating de jogos, evolução do
  rating de treino, radar, precisão por partida, vitórias/empates/derrotas acumulados, erros por fase
  (abertura/meio-jogo/final), tentativas e acertos por semana (semana começando na segunda-feira UTC) e
  tabela de acertos por categoria de treino.
- **Amostras**: partidas sem análise concluída contam no rating e no resumo de partidas, mas não
  entram em precisão, erros, fases ou radar de lances.

## 6. Plano de estudo semanal

Persistido em `training_plans` (uma linha por `week_start`, a segunda-feira da semana UTC, com
`activities_json`). O plano tem 7 atividades fixas, uma por dia (segunda a domingo), dos tipos
`puzzles`, `lesson`, `review` e `game`, cada uma com título, descrição, categoria (quando aplicável),
duração sugerida, motivo e status (`todo`, `done`, `skipped`). A geração usa os insights de todo o
histórico até o momento: habilidades mais fracas do radar, fase com mais erros e categoria de treino
com pior acerto, além de revisão/jogo. `PATCH` altera o status; `regenerate` recria as atividades e
zera os status. O plano não é recalculado sozinho no meio da semana — use "Reorganizar" para atualizar.

## 7. Treino adaptativo

`GET /api/training/adaptive` devolve `generatedAt`, `category`, `reason`, `evidence`
(`weakestSkills` e `categoryAccuracy`), `filter { category, due, limit }` e `puzzles`. Prioridade:

1. Categoria de treino com pelo menos 2 tentativas e acerto abaixo de 75% (a de menor acerto);
2. senão, o radar mais fraco (mapeado para uma categoria de treino);
3. senão, `mate-em-1`.

Se a categoria escolhida não tiver exercícios disponíveis, o filtro cai para `mate-em-1` (`due: false`)
e o motivo diz qual categoria estava sem exercícios. Na tela `/training`, o chip "Treino adaptativo"
mostra o motivo/evidências e o botão "Praticar recomendados" carrega esses puzzles.

## 8. Relatório pós-partida

Persistido em `game_reports` (um por `analysis_id`). A parte **determinística** é sempre gerada a partir
da análise do Stockfish: fatos da partida (resultado, precisão, perda média em cp, melhor lance, erro
principal, forças, oportunidades, erros por fase e fraqueza), pedagogia (o que deveria ter pensado,
conceito, reconhecimento do padrão, habilidade a desenvolver) e plano de ação.

Com Ollama local disponível (`OLLAMA_URL`), o relatório tenta enriquecer a narrativa em 4 blocos
JSON (`resumoGeral`, `diagnosticoPrincipal`, `explicacaoPedagogica`, `planoAcao`), cada um com 20–700
caracteres, sem algarismos fora de notação SAN e citando apenas lances presentes nos fatos
verificados. A validação rejeita chaves extras/ausentes, campos vazios/longos, números não verificados
e SAN fora da lista de lances citáveis; em caso de rejeição há até 2 tentativas com prompt de correção.

- Sucesso: `source: "stockfish+ollama"`, `aiStatus: "generated"`, `model` e narrativa nos 4 campos.
  O relatório gerado fica em cache: um novo `POST` sem `force` devolve o salvo sem chamar o modelo.
- Falha/indisponibilidade (Ollama desligado, erro HTTP, timeout ou contrato inválido nas 2 tentativas):
  salva o determinístico com `source: "stockfish-deterministic"`, `aiStatus: "unavailable"`, `model: null`
  e `aiError`. Um `POST` posterior sem `force` tenta o modelo de novo; `{ "force": true }` descarta o
  cache e regenera.
- Na análise (`AnalysisPage`), o `ReportPanel` busca o relatório salvo (404 tratado como "ainda não
  gerado"), permite gerar, cancelar a espera na interface (a requisição no servidor pode concluir em
  segundo plano), tentar a narrativa novamente e regenerar. O formato são 4 blocos estruturados (não
  literalmente "3 frases").

## 9. Conquistas e metas saudáveis

Calculadas sob demanda (sem pontuação, ranking ou recompensa artificial e sem perda de progresso):

- **Conquistas (8 marcos all-time, até `now`)**: primeira partida finalizada, primeira análise
  concluída, primeiro exercício resolvido, três temas praticados, primeiro relatório pós-partida, cinco
  análises concluídas, dez partidas finalizadas e vinte exercícios praticados. Cada item tem
  `progress`, `target` e `unlocked`; a UI mostra barra acessível (`role="progressbar"`).
- **Metas saudáveis da semana (segunda a domingo, UTC)**: jogar 2 partidas, analisar 1 partida,
  praticar 5 exercícios e gerar 1 relatório. São opcionais, sem punição, cobrança ou perda de progresso;
  a semana zerada aparece com aviso, não como falha.

## 10. Limitações conhecidas

- **Rating interno não é Elo oficial** e herda a calibração parcial dos bots: os níveis de 1500 a 2800
  não se separam com confiança em partidas curtas (`docs/BOT-LEVELS.md`). Com amostra pequena o
  rating é provisório (RD alto) e o intervalo é largo.
- **Gestão de tempo**: os lances de partidas reais ainda não registram `time_spent_ms` (o relógio de
  partida é da Fase 6), então `gestaoTempo` fica `null`/amostra insuficiente em jogos reais; lances
  importados ou com tempo registrado são usados como proxy de ritmo (0,5–60 s), não como análise de
  pressão de relógio.
- **Amostra esparsa**: sem análises concluídas, precisão, erros, radar de lances e relatório não têm
  dados; treino só aparece após tentativas registradas. Estilo, radar e plano são tão bons quanto os
  dados disponíveis e a cobertura das análises.
- **Relatório com Ollama**: `gemma3:4b` local é lento (65–102 s; cada tentativa pode aguardar até
  `OLLAMA_TIMEOUT_MS`, padrão 240 s, e são até 2 tentativas), então a geração pode demorar e cair no
  determinístico. A validação impede SAN inexistente e números inventados fora de SAN, mas não
  garante que toda afirmação semântica do modelo seja verdadeira; os fatos determinísticos do
  Stockfish permanecem a autoridade e sempre aparecem separados.
- **Plano e conquistas**: o plano semanal é estático até regenerar; conquistas e metas são derivadas
  dos dados a cada consulta, não há notificação nem histórico de quando um marco foi alcançado.
- **Testes**: `test/insights.test.ts` (Glicko-2, sem dados, período inválido, fluxo real com análise
  Stockfish, radar, plano, adaptativo e fallback do relatório) e `test/report.test.ts` (Ollama
  simulado: sucesso, cache, `force`, rejeição por número/SAN fora dos fatos e nova tentativa).
