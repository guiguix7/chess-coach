# Níveis do bot — configuração, calibração e limites

Os níveis vivem em `apps/server/src/engine/stockfish.ts` (`ENGINE_LEVELS`). Este documento
registra como cada nível é configurado, como foi testado e o que os testes realmente mostram —
sem prometer Elo que não foi medido.

## 1. Configuração atual

| Elo exibido | Nome | Mecanismo no Stockfish | Tempo por lance | Rótulo na UI |
|---:|---|---|---:|---|
| 400 | Aprendiz | `Skill Level 0` | 120 ms | Força aproximada |
| 800 | Casual | `Skill Level 2` | 250 ms | Força aproximada |
| 1200 | Clube iniciante | `Skill Level 5` | 400 ms | Força aproximada |
| 1500 | Intermediário | `UCI_LimitStrength` + `UCI_Elo 1500` | 700 ms | Força calibrada |
| 1800 | Avançado | `UCI_Elo 1800` | 1000 ms | Força calibrada |
| 2200 | Especialista | `UCI_Elo 2200` | 1500 ms | Força calibrada |
| 2800 | Elite | `UCI_Elo 2800` | 2200 ms | Força calibrada |

- O Stockfish 19 oferece `UCI_Elo` só entre 1320 e 3190; abaixo disso o ChessCoach usa
  `Skill Level` (0–20) e marca o nível como **Força aproximada**.
- Em partidas, o cliente ainda aplica um **atraso humano** de 0,45–1,1 s antes de pedir o lance
  (`apps/web/src/lib/botTiming.ts`): níveis mais altos "pensam" um pouco mais e há variação de
  ±25 %. O tempo total do lance é o atraso + o cálculo do Stockfish.
- A análise de partidas (`stockfish.analyse`) sempre roda em força máxima, com
  `UCI_LimitStrength false` e `Skill Level 20`, independente dos níveis de jogo.

## 2. Como testar

Ferramenta: `apps/server/src/engine/calibration.ts`, com CLI em
`apps/server/src/engine/calibrate-cli.ts`.

```bash
cd apps/server
npx tsx src/engine/calibrate-cli.ts                      # decisões na amostra de posições
npx tsx src/engine/calibrate-cli.ts --match              # partidas entre níveis adjacentes
npx tsx src/engine/calibrate-cli.ts --match=1500,1800 --cap=2500 --plies=40 --adj=300
ENGINE_CALIBRATION=1 npx vitest run test/engine-levels.test.ts   # teste real opt-in
```

**Modo posições** (`calibrateLevels`): amostra com todos os exercícios curados, 3 posições reais
de meio-jogo e 1 tática de dama atacada. Os resultados da seção 3 foram medidos em 2026-12-19 com
10 posições (os 6 exercícios curados da época + 4 fixas); depois entraram mais 5 exercícios
curados, então a amostra atual tem 15 posições e **não foi remedida**. O Stockfish em força máxima (depth 16,
500 ms) define o melhor lance e a avaliação de referência. Cada nível joga com a configuração
real; o lance é conferido por `chess.js` e avaliado (depth 12, 150 ms). Perda = avaliação antes −
avaliação depois (centipawns, limitada a 1000 cp). Lance diferente do melhor pode ter perda 0
quando o motor avalia a posição como equivalente.

**Modo partidas** (`playMatch`): 2 partidas entre níveis (uma com cada cor). `--cap` limita o
tempo por lance (padrão 200 ms para o teste ficar rápido; `--cap=2500` usa o tempo real de todos
os níveis), `--plies` limita a duração (padrão 60) e `--adj` adjudica como vitória quando a
avaliação (depth 10, 100 ms) passa de N centipawns para um lado (padrão 400). Empates no limite
de lances contam 0,5 para cada lado.

O teste opt-in `ENGINE_CALIBRATION=1` roda o modo posições completo e uma partida dupla
Aprendiz × Elite, verificando legalidade e a ordem entre os extremos.

## 3. Resultados medidos (2026-12-19, Ryzen 7 5700U, Stockfish 19)

### 3.1 Decisões em 10 posições (tempo real de cada nível)

| Nível | Melhor lance | Perda média | Perda máxima | Tempo médio | Lances ilegais |
|---|---|---:|---:|---:|---:|
| 400 Aprendiz | 7/10 | 19 cp | 122 cp | 120 ms | 0 |
| 800 Casual | 9/10 | 0 cp | 0 cp | 250 ms | 0 |
| 1200 Clube iniciante | 6/10 | 18 cp | 112 cp | 401 ms | 0 |
| 1500 Intermediário | 7/10 | 10 cp | 103 cp | 701 ms | 0 |
| 1800 Avançado | 8/10 | 3 cp | 31 cp | 1000 ms | 0 |
| 2200 Especialista | 7/10 | 31 cp | 259 cp | 1501 ms | 0 |
| 2800 Elite | 8/10 | 10 cp | 104 cp | 2201 ms | 0 |

Leitura: todos os níveis jogam lances legais; nessa amostra pequena e fácil, a ordem não é
monotônica (o Casual acertou 9/10 e o Especialista errou um lance tático de 259 cp). Serve para
verificar legalidade e comportamento, não para estimar Elo.

### 3.2 Partidas curtas — teto de 200 ms por lance, 60 lances, adjudicação ±400 cp

| Confronto | Placar | Jogos |
|---|---|---|
| 800 Casual × 400 Aprendiz | **1,5 × 0,5** (Casual venceu) | 0-1 adjudicação · empate no limite |
| 1200 Clube × 800 Casual | **1,5 × 0,5** (Clube venceu) | empate no limite · 1-0 adjudicação |
| 1500 Intermediário × 1200 Clube | 1 × 1 | 2 empates no limite |
| 1500 Intermediário × 1800 Avançado | **2 × 0** (Intermediário venceu) | 2 adjudicações |
| 1800 Avançado × 2200 Especialista | **2 × 0** (Avançado venceu) | 2 adjudicações |
| 2200 Especialista × 2800 Elite | 1 × 1 | 2 adjudicações |

Leitura: com pouco tempo por lance, os níveis altos (UCI_Elo) ficam próximos e a ordem entre
1500–2200 inverteu em 2 partidas; os três níveis baixos ficaram na ordem esperada.

### 3.3 Partidas com o tempo real de cada nível — 40 lances, adjudicação ±300 cp

| Confronto | Placar | Jogos |
|---|---|---|
| 800 Casual × 400 Aprendiz | 1 × 1 | 2 empates no limite |
| 1200 Clube × 800 Casual | **2 × 0** (Clube venceu) | 2 adjudicações |
| 1500 Intermediário × 1200 Clube | **1,5 × 0,5** (Intermediário venceu) | 1 adjudicação · 1 empate |
| 1500 Intermediário × 1800 Avançado | 1 × 1 | 2 empates no limite |
| 1800 Avançado × 2200 Especialista | 1 × 1 | 2 empates no limite |
| 2200 Especialista × 2800 Elite | **1,5 × 0,5** (Especialista venceu) | 1 empate · 1 adjudicação |

Leitura: nesta amostra curta, 1200 > 800 e 1500 > 1200 foram confirmados; 800 × 400 e todos os
confrontos entre 1500 e 2800 terminaram empatados ou levemente invertidos no limite de 40 lances.
Nenhum lance ilegal foi produzido e nenhuma partida terminou por "move-cap" sendo contada como
vitória.

## 4. Conclusões e limites

- **Ordem confirmada**: Clube (1200) > Casual (800) e Intermediário (1500) > Clube (1200).
- **Sem evidência de ordem** entre 1500, 1800, 2200 e 2800 em partidas curtas: os quatro usam
  `UCI_LimitStrength` + `UCI_Elo` do Stockfish com 0,7–2,2 s por lance, são todos fortes e
  próximos nessa janela; 2 partidas por par não separam níveis vizinhos.
- **Elo nominal não verificado**: `UCI_Elo` do Stockfish é uma aproximação do próprio motor (e é
  calibrado para outro ritmo de jogo); os números 400–2800 na interface são rótulos de
  dificuldade, não Elo medido. Abaixo de 1320 a interface diz "Força aproximada"; os demais
  dizem "Força calibrada" porque usam o `UCI_Elo` oficial, mas isso não equivale a teste de Elo.
- **Nível 400**: contra o Casual, empatou duas partidas de 40 lances no tempo real; com teto de
  200 ms perdeu. É o nível mais fraco da amostra, mas com 2 jogos a diferença para o Casual não
  é estatisticamente firme.
- **Para separar melhor os níveis altos** seria preciso: partidas mais longas (80–120 lances) e
  mais jogos por par, ou adotar outro esquema de dificuldade (ex.: teto de profundidade) para os
  níveis acima de 1500. Nada disso foi alterado agora: a configuração atual segue o esquema
  documentado (Skill Level abaixo de 1320; UCI_Elo a partir de 1320) e é rotulada como
  aproximada.
