# Metodologia de análise — ChessCoach (Fase 2)

Este documento descreve como o ChessCoach gera, classifica e resume uma análise de partida.
Números e classificações são heurísticas explícitas desta plataforma — não são uma verdade
universal nem substituem a leitura de um treinador humano.

## 1. Fonte objetiva: Stockfish via UCI

- O Stockfish roda no servidor, em força máxima (`UCI_LimitStrength=false`, `Skill Level=20`).
- Para cada posição da partida é executado `go depth D movetime M` com `MultiPV = K`.
- Parâmetros aceitos (padrões entre parênteses):
  - `depth`: 4–18 (12)
  - `movetimeMs`: 20–2000 (300)
  - `multipv`: 1–5 (3)
- `depth` e `movetime` atuam como limites: o que ocorrer primeiro encerra a busca. Análises
  mais profundas e demoradas tendem a ser mais confiáveis.
- As posições são reconstruídas por replay dos lances em `chess.js`, a partir da posição inicial.
  A partida não é enviada ao motor como histórico de lances — apenas o FEN de cada posição.
  Consequência conhecida: o motor não considera repetições nem a regra dos 50 lances ao avaliar.
- Posições terminais não vão ao motor; recebem placar sintético:
  `terminal: 'white-mate' | 'black-mate' | 'draw'`.
- As avaliações são normalizadas para a perspectiva das **brancas** (`cp` ou `mate`).
  `mate` positivo: brancas dão mate em N; negativo: pretas dão mate em N.
- Valor numérico auxiliar: `cp`; mate positivo `10000 - 10×N`; mate negativo `-10000 - 10×mate`;
  terminal: ±10000 ou 0.

## 2. Fluxo, cache e cancelamento

- `POST /api/games/:id/analysis` → cria um trabalho (`queued`, HTTP 202) ou devolve uma
  análise `done` com o mesmo fingerprint (HTTP 200, `cached: true`), salvo `force: true`.
- O fingerprint é `sha256(versão_do_algoritmo + lances_uci + depth + movetimeMs + multipv)`.
  Mudar parâmetros ou lances gera nova análise.
- Trabalhos rodam em fila única no processo do servidor (um ao mesmo tempo); o motor já
  serializa chamadas. `GET /api/analyses/:id` acompanha `progress/total`.
- `POST /api/analyses/:id/cancel` marca o trabalho; o cancelamento tem efeito entre posições
  (latência de até um `movetime`).
- Ao iniciar o servidor, análises `queued`/`running` órfãs viram `error`.
- O relatório completo (JSON) fica em `analyses.result_json`.

## 3. Classificação de lances

A classificação usa a **perspectiva de quem jogou** e combina a perda de centipawns com o
contexto de resultado. `perda = max(0, avaliação_antes − avaliação_depois)` (perspectiva de quem jogou).

### 3.1 Classe base

| Classe (código) | Rótulo PT | Critério base |
|---|---|---|
| `best` | Melhor jogada | lance UCI igual ao `bestmove` do motor |
| `excellent` | Excelente | perda ≤ 10 cp |
| `very-good` | Muito boa | perda ≤ 30 cp |
| `good` | Boa | perda ≤ 65 cp |
| `acceptable` | Precisão aceitável | perda ≤ 110 cp |
| `inaccuracy` | Imprecisão | perda ≤ 180 cp |
| `mistake` | Erro | perda ≤ 320 cp |
| `blunder` | Erro grave | perda ≤ 580 cp |
| `decisive-blunder` | Lance decisivamente perdedor | perda > 580 cp |

Se o lance é a primeira escolha do motor (`best`), ele fica em `best` — exceto quando a
avaliação o contradiz de forma extrema: vitória do jogador antes e derrota depois (nesse caso
vale a classe por perda e os modificadores).

### 3.2 Limiares de contexto

- Vitória: avaliação ≥ +200 cp (2 peões) na perspectiva de quem jogou.
- Derrota: avaliação ≤ −200 cp.
- Demais casos: empate/equilíbrio.
- A avaliação de mate e terminal segue o valor numérico auxiliar (±10000).

### 3.3 Modificadores contextuais

| Situação (antes → depois) | Efeito |
|---|---|
| vitória → vitória | classe limitada a `inaccuracy` no máximo |
| vitória → empate | pelo menos `mistake` |
| vitória → derrota | `decisive-blunder` |
| derrota → derrota | classe limitada a `mistake` no máximo |
| empate → derrota | pelo menos `mistake`; `blunder` se perda ≥ 250 cp; `decisive-blunder` se avaliação posterior ≤ −700 cp |

Esses modificadores evitam punir excessivamente lances em posições já decididas e evitam
suavizar o lance que joga fora uma vitória.

## 4. Precisão ChessCoach

A precisão é uma métrica própria, inspirada na fórmula pública da Lichess, calculada por lance:

- `win% = 50 + 50 × (2 / (1 + e^(−0,00368208 × cp)) − 1)`, com `cp` limitado a ±1000.
- `precisão = clamp(0, 100, 103,1668 × e^(−0,04354 × max(0, win%_antes − win%_depois)) − 3,1669)`.
- Lance classificado como `best` recebe 100 (se reclassificado por contexto, usa a fórmula).
- A precisão da partida por cor é a média das precisões dos lances daquela cor.

Limitações: depende de profundidade/tempo (`depth`/`movetime`) e dos limiares de ±1000 cp;
por isso cada relatório registra os parâmetros usados. Comparações só fazem sentido com
parâmetros semelhantes. Não é uma métrica oficial FIDE nem de terceiros.

## 5. Fases da partida (heurística)

- `endgame`: material não-pesado de ambas as cores (C=3, B=3, T=5, D=9; ignorando peões e reis)
  somado ≤ 20 pontos na posição antes do lance.
- `opening`: `ply ≤ 20` (dez lances completos) e não é final.
- `middlegame`: restante.

Não confundir com tecnologia de abertura: ainda não há classificação ECO/teoria de aberturas.

## 6. Relatório (`result`)

- `evaluations[]`: `{ ply (0 = inicial), fen, evalWhite }` — série para gráfico.
- `moves[]`: lances com SAN/UCI, FEN antes/depois, `evalBefore`, `evalAfter`, `bestMove`,
  `alternatives[]` (linhas MultiPV após a melhor, com PV convertida em SAN e validada por
  `chess.js`, até 12 lances), `classification`, `centipawnLoss`, `accuracy`, `phase`,
  `tags{capture,check,castling,promotion,checkmate}` e `timeSpentMs`.
- `summary`: por cor (`accuracy`, `averageCpLoss`, `bestMoves`, contagens por classe, `moves`)
  e `criticalMoments` (até 5 lances com perda ≥ 100 cp ou classe erro/erro grave, ordenados
  por perda).
- Variantes com lance ilegal são truncadas antes do primeiro lance inválido; nunca são exibidas
  sem conversão/validação por `chess.js`.

## 7. Limitações conhecidas

- Sem histórico de repetições no UCI: avaliação não considera empates por repetição.
- Cancelamento não interrompe a busca em andamento; só entre posições.
- Classificação e precisão são heurísticas; não foram validadas contra avaliação humana.
- Posições de partidas personalizadas (FEN inicial diferente) ainda não são suportadas.
- A análise é feita em um único processo do servidor; o cache evita recomputação.
