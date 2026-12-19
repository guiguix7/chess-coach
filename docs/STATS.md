# Estatísticas — ChessCoach (Fase 5, primeira fatia)

Painel `/stats` e endpoint `GET /api/stats/overview`. Todos os valores saem do banco SQLite local
(`games`, `moves`, `analyses`, `puzzles`, `puzzle_attempts`); nada é estimado ou preenchido com
exemplo. Quando não há dado suficiente, o campo é `0`, `null` ou `[]` e a tela mostra um estado
vazio explicando o que fazer.

## 1. O que é calculado

| Bloco | Campos | Fonte / fórmula |
|---|---|---|
| Partidas | `total`, `finished`, `inProgress`, `wins`, `draws`, `losses` | `games.result`: finalizada = resultado diferente de nulo/`*`; vitória/empate/derrota do ponto de vista de `player_color` |
| Por cor | `byColor[]` (`w`/`b`) | contagens acima agrupadas por `player_color` |
| Por nível do adversário | `byLevel[]` (`elo` ou `null` para partidas importadas) | `engine_level`; `scorePct = (vitórias + 0,5 × empates) ÷ finalizadas do nível × 100`; `calibrated` vem de `ENGINE_LEVELS` |
| Análise | `analyzedGames`, `playerMoves`, `averageAccuracy`, `averageCpLoss` | última análise `done` de cada partida com relatório legível; usa `summary.white` ou `summary.black` conforme `player_color` |
| Por fase | `byPhase[]` (abertura, meio-jogo, final) | média da precisão e da perda (cp) dos lances do jogador em cada fase, a partir de `report.moves` |
| Erros | `inaccuracy`, `mistake`, `blunder`, `decisiveBlunder` | contagem das classes dos lances do jogador |
| Treino | `attempts`, `correct`, `wrong`, `accuracy`, `averageTimeMs`, `activeDays`, `currentStreakDays` | `puzzle_attempts` (`correct` 0/1; desistência conta erro); acurácia = acertos ÷ tentativas × 100; dias ativos = datas distintas; sequência = dias consecutivos terminando hoje ou ontem (data UTC) |
| Treino por tema | `byCategory[]` | junta `puzzle_attempts` com `puzzles.category` e rotula por `CATEGORY_LABELS` |
| Atividade | `activity[]` (8 semanas) | janelas de 7 dias terminando em “agora”, da mais antiga para a atual: partidas criadas, análises concluídas e tentativas de treino |
| Linha do tempo | `timeline[]` (até 12 partidas finalizadas) | id, título `brancas x pretas`, data, cor, nível, resultado do jogador, precisão do jogador (se houver análise) e `hasAnalysis` |

Arredondamentos: uma casa decimal; `scorePct` e tempos médios são `null` quando não há base de
cálculo.

## 2. Endpoint e tela

- `GET /api/stats/overview` → JSON com os blocos acima e `generatedAt`.
- Tela `/stats` (link “Estatísticas” no topo): cartões de resumo, tabelas por cor/nível, análise e
  treino com estados vazios, gráfico de barras simples das 8 semanas e lista das últimas partidas
  finalizadas com link para a análise. Botão “Atualizar” recarrega.

## 3. Limitações desta fatia

- A precisão média usa **a análise concluída mais recente de cada partida**; se a partida foi
  analisada de novo com outros parâmetros, vale a última.
- Sequência de dias usa data UTC; em UTC−3 um treino após 21h conta no dia seguinte.
- A atividade usa janelas móveis de 7 dias terminando em “agora”, não semanas de calendário.
- Ainda **não** existem: rating próprio, rating de treino, gráficos com filtros de período,
  radar de habilidades, relatório pós-partida, plano semanal, conquistas, diagnóstico de estilo e
  treino adaptativo. São os próximos itens da Fase 5 em `TASKS.md`.
