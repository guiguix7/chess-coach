# ChessCoach

Plataforma local de xadrez para **jogar, aprender e evoluir**: tabuleiro completo contra o
Stockfish, análise de partidas com classificação de lances, treinador pedagógico com Ollama local
e treino com exercícios gerados dos seus próprios erros.

> Estado atual: **Fases 0 a 5 concluídas** (fundação, análise Stockfish, coach Ollama + chat,
> treinamento e estatísticas/evolução com rating interno, radar, relatório pós-partida, plano
> semanal, conquistas e treino adaptativo). A Fase 6 (relógio e tempo por lance,
> perfil/configurações, posição personalizada, modos de jogo e perfis de adversário) e a Fase 7
> (E2E, auditoria final) estão em `TASKS.md`; nada é apresentado como concluído sem teste. Veja
> “Limitações conhecidas”."

## O que já funciona

- **Jogar**: partidas contra o Stockfish em 7 níveis (Aprendiz 400 a Elite 2800; níveis ≥ 1320
  usam `UCI_Elo`, níveis menores usam `Skill Level` e são rotulados como não calibrados).
  Arrastar ou clicar, destaques de lances legais/último lance/xeque, promoção, roque, en passant,
  xeque-mate, afogamento, repetição (3× reivindicável, 5× automática), regra dos 50/75 lances,
  material insuficiente, desfazer, desistir, temas de tabuleiro, coordenadas, PGN import/export.
- **Ritmo, som e animação**: o bot espera 0,45–1,1 s (“pensando…”) antes de jogar, com mais
  calma nos níveis altos; sons sintetizados (lance, captura, roque, xeque, promoção, mate,
  vitória, derrota, empate) com opção “Sons” no card Tabuleiro; peças animadas em 220 ms.
- **Analisar**: análise Stockfish em fila única com progresso, cache por fingerprint e
  cancelamento; avaliação antes/depois, melhor lance, alternativas validadas por chess.js,
  classificação contextual (9 classes), precisão própria, fases (abertura/meio-jogo/final),
  gráfico de expectativa de vitória clicável, momentos críticos, histórico e importação de PGN.
- **Treinador (Ollama local)**: explicação pedagógica estruturada por lance (JSON validado,
  todo lance citado conferido contra os fatos do Stockfish), cache por análise/lance/modelo,
  retry com correção, cancelamento e fallback quando o Ollama está fora do ar. Geração **em lote**
  na tela de análise com barra de progresso, prioridade para erros e imprecisões, cancelamento,
  repetição aproveitando o cache e botão para refazer forçado.
- **Chat com o treinador** (`/coach`): conversas salvas, com partida opcional anexada; o modelo
  recebe os lances e a última análise do Stockfish da partida (precisão, erros, momentos
  críticos) e responde em texto livre, sem inventar lances. A resposta aparece em streaming NDJSON
  com botão **Parar** (cancela e devolve o texto ao campo). Sem Ollama, avisa e não deixa
  mensagem pendente.
- **Treinar**: exercícios gerados dos erros das suas análises (com alternativas do MultiPV até
  15 cp do melhor), banco curado verificado (17 exercícios: mates em 1 e 2, garfo, cravada,
  espeto, ataque descoberto, desvio, sacrifício, atração, sobrecarga, eliminação da defesa, tática
  defensiva com empate por afogamento, rede de mate, xeque descoberto e finais), soluções
  alternativas aceitas quando verificadas, repetição espaçada 1/3/7/14/30 dias, biblioteca de 8
  aberturas e 12 lições de estratégia/finais com tabuleiro navegável, treino de aberturas
  ("qual é o próximo lance?") com repertório pessoal por lado (brancas/pretas), tentativas e
  acertos persistidos localmente.
- **Estatísticas e evolução** (`/stats`): resumo legado (partidas por cor/nível, resultados,
  análise, treino, atividade e linha do tempo) e painel com filtro de período (7/30/90 dias,
  6 meses, 1 ano, todo o histórico ou personalizado): rating interno de jogos e rating de treino
  separados (Glicko-2, não oficial, com RD/intervalo/confiança), radar de 9 habilidades com
  janela anterior, diagnóstico de estilo observado, gráficos SVG de rating, precisão, erros por
  fase, vitórias/empates/derrotas e treino por semana/categoria, plano de estudo semanal
  persistido, conquistas e metas semanais saudáveis. A análise ganha **relatório pós-partida**
  persistido (fatos Stockfish + narrativa Ollama opcional validada, com fallback determinístico)
  e o treino tem **recomendação adaptativa**. Sem dados suficientes, campos ficam vazios em vez
  de estimados (ver `docs/STATS.md`).

## Arquitetura

```
apps/web     React 19 + Vite 8 + Tailwind 4 + chess.js + react-chessboard + react-router
apps/server  Fastify 5 + node:sqlite + chess.js + Stockfish (UCI) + Ollama (HTTP local)
engines/     Stockfish oficial (licença GPL — ver Copying.txt)
data/        chesscoach.db (SQLite WAL, criado em tempo de execução)
docs/        PHASE-0-REPORT, ANALYSIS, COACH, TRAINING, STATS, BOT-LEVELS, CODE-REVIEW
```

Fluxo de um lance: UI valida localmente → `POST /api/games/:id/moves` → servidor revalida por
replay completo (chess.js) → persiste. Análise: `POST /api/games/:id/analysis` → Stockfish UCI
(MultiPV, profundidade/tempo) → classificação e relatório → erros do jogador viram exercícios.
Coach: `POST /api/analyses/:id/explain` → pacote de fatos JSON → Ollama `/api/chat` com schema →
validação de contrato e de SAN → cache. Chat: `POST /api/coach/chat/conversations/:id/messages` (ou
`/messages/stream` em NDJSON) → contexto da partida/análise + histórico → Ollama `/api/chat` →
mensagem salva.
Estatísticas: `GET /api/stats/overview` agrega jogos, análises e treino; `GET /api/stats/insights`
calcula ratings, radar, estilo, tendências, conquistas e metas; `/api/stats/plan*` persiste o plano
semanal; `/api/training/adaptive` recomenda exercícios; `/api/analyses/:id/report` gera e devolve o
relatório pós-partida.

Mais detalhes: `docs/ANALYSIS.md`, `docs/COACH.md`, `docs/TRAINING.md`, `docs/STATS.md`, decisões
em `DECISIONS.md`; revisão de código em `docs/CODE-REVIEW.md`.

## Estrutura de diretórios

```
apps/server/src/
  ai/ollama.ts          cliente Ollama local
  analytics/glicko2.ts  Glicko-2 interno (rating de jogos/treino)
  analysis/metrics.ts   classificação e precisão (docs/ANALYSIS.md)
  coach/                contrato e pacote de fatos do treinador
  engine/stockfish.ts   integração UCI (níveis, análise MultiPV, fila)
  routes/               games, engine, analysis, coach (chat incluso), training, stats, reports
  services/             games, analysis, coach, chat, training, stats, insights, reports, achievements
  training/             conteúdo curado, repetição espaçada, exercícios dos erros
apps/server/test/       testes Vitest (regras/perft, API, engine, análise, coach, treino, insights, relatório)
apps/web/src/
  features/play/        tabuleiro, partida, setup, temas
  features/analysis/    histórico, análise, gráfico, painel do treinador, relatório pós-partida
  features/training/    treino, exercícios, aberturas, fundamentos
  features/coach/       chat com o treinador
  features/stats/       painel de estatísticas e insights
```

## Requisitos

- Node.js 22.13+ (desenvolvido e testado com Node 25; usa `node:sqlite`, marcado experimental)
- npm 11+
- Stockfish (binário em `engines/stockfish/` ou variável `STOCKFISH_PATH`)
- Ollama local (opcional para jogar/analisar; obrigatório para explicações do treinador)

## Instalação e execução

```bash
npm install
npm run build          # compila servidor e gera o build web
npm start              # http://127.0.0.1:3001 (requer build)
# desenvolvimento:
npm run dev            # API em :3001 + Vite em :5173 (proxy /api → :3001)
```

No Windows (Git Bash/PowerShell), se a porta estiver ocupada ou `PORT` estiver definido no
ambiente, use `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).

### Variáveis de ambiente

| Variável | Padrão | Efeito |
|---|---|---|
| `HOST` | `127.0.0.1` | Endereço de escuta da API |
| `PORT` | `3001` | Porta da API (e do build web servido pelo Fastify) |
| `CHESSCOACH_DB` | `data/chesscoach.db` | Caminho do banco SQLite |
| `STOCKFISH_PATH` | busca em `engines/stockfish` | Binário do Stockfish |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama local (lida a cada chamada) |
| `OLLAMA_MODEL` | vazio (escolha automática) | Força um modelo instalado |
| `OLLAMA_TIMEOUT_MS` | `240000` | Timeout por geração |
| `OLLAMA_KEEP_ALIVE` | `10m` | Tempo que o modelo fica carregado |
| `LOG_LEVEL` | `info` | Nível de log do Fastify |

## Ollama

1. Instale o Ollama e deixe o serviço ativo em `http://127.0.0.1:11434`.
2. Baixe um modelo: `ollama pull qwen2.5:7b` (recomendado; nesta máquina de 16 GB sem GPU só
   havia `gemma3:4b`, mais lento e menos preciso).
3. O ChessCoach verifica `GET /api/tags`, escolhe um modelo por ordem de preferência e mostra o
   estado em `GET /api/coach/status` e no painel “Treinador”. Nenhum modelo é baixado
   automaticamente e nada sai da máquina.
4. Sem Ollama, o Stockfish continua analisando e os exercícios funcionam; a explicação mostra
   “Coach indisponível, tentando de novo.” com a análise objetiva do motor.
5. Limitação real observada: com `gemma3:4b`, cada explicação levou de 65 s a 102 s nesta máquina
   (Ryzen 7 5700U). Use um modelo maior/GPU para melhor latência e profundidade pedagógica.

## Calibração dos bots

```bash
cd apps/server
npx tsx src/engine/calibrate-cli.ts                # decisões em 10 posições
npx tsx src/engine/calibrate-cli.ts --match        # partidas entre níveis adjacentes
ENGINE_CALIBRATION=1 npx vitest run test/engine-levels.test.ts
```

Metodologia, resultados medidos e limites estão em `docs/BOT-LEVELS.md`.

## Stockfish

- Binário oficial extraído em `engines/stockfish/stockfish-windows-x86-64-universal.exe`
  (Stockfish 19). A licença GPL está em `engines/stockfish/Copying.txt`; redistribuições devem
  respeitá-la.
- O servidor usa uma única instância serializada: partidas (`UCI_LimitStrength`/`UCI_Elo` ou
  `Skill Level`) e análise (`MultiPV`, `go depth D movetime M` em força máxima).

## Testes

```bash
npm run typecheck
npm test -w @chesscoach/server     # suíte completa (contagem no PROGRESS.md; 3 opt-in pulados)
npm run build
```

- `test/perft.test.ts`: perft em 5 posições (inclui Kiwipete e en passant).
- `test/games.test.ts`, `test/api.test.ts`, `test/engine.test.ts`: regras, PGN, API e UCI real.
- `test/metrics.test.ts`, `test/analysis.test.ts`: classificação, precisão e análise completa real.
- `test/contract.test.ts`, `test/coach.test.ts`, `test/coach-batch.test.ts`,
  `test/coach.real.test.ts`: contrato, cache, retry, fallback, lote (prioridade, cache, conflito
  409, cancelamento e falha) e prova real com Ollama (`OLLAMA_REAL_TEST=1`, opt-in).
- `test/training-content.test.ts`, `test/training.test.ts`, `test/openings.test.ts`:
  conteúdo curado verificado no Stockfish (incluindo alternativas nos novos temas), fluxo de treino
  ponta a ponta e repertório/quiz das 8 aberturas nos dois lados.
- `test/chat.test.ts`, `test/stats.test.ts`: chat com Ollama simulado (contexto, histórico,
  streaming NDJSON, cancelamento/falha no meio, CRUD) e estatísticas reais sobre banco
  vazio/preenchido.
- `test/insights.test.ts`, `test/report.test.ts`: Glicko-2, radar/estilo/tendências, plano semanal,
  treino adaptativo, conquistas/metas, relatório determinístico e narrativa Ollama simulada
  (sucesso, cache, `force`, rejeição de números/SAN fora dos fatos e nova tentativa).
- `test/engine-levels.test.ts`: configuração dos níveis (Skill Level < 1320, UCI_Elo ≥ 1320)
  e calibração real opt-in (`ENGINE_CALIBRATION=1`).
- Testes E2E de navegador e suíte de UI automatizada ainda não existem (Fase 7); o smoke das
  Fases 1–4 e das melhorias de jogo foi feito manualmente no navegador e está registrado em `PROGRESS.md`.

## Limitações conhecidas

- Ollama: só `gemma3:4b` disponível localmente; textos ainda variam em qualidade pedagógica; o
  chat livre e o lote de explicações têm streaming/progresso com cancelamento, mas cada resposta
  ainda leva o tempo do modelo local (65–102 s nas explicações por lance nesta máquina; uma
  execução real do lote levou ~106 s no primeiro lance). O lote é sequencial, gera todos os lances
  da análise e seu progresso fica na memória do servidor (reiniciar perde o job; o cache em SQLite
  permanece e evita refazer o que já terminou).
- Elo dos bots: os números 400–2800 são rótulos de dificuldade; só 1200 > 800 e 1500 > 1200
  foram confirmados em partidas curtas. Níveis 1500–2800 não se separaram em 2 jogos de 40–60
  lances; ver `docs/BOT-LEVELS.md`.
- Banco de táticas curado tem 17 exercícios cobrindo 15 temas (14 táticos + finais); ainda faltam
  puzzles externos (Lichess CC0). O quiz de aberturas cobre apenas a linha principal curada das 8
  aberturas, sem ramificações nem avaliação Stockfish da escolha de repertório.
- Exercícios aceitam como alternativa apenas o primeiro lance declarado ou derivado do MultiPV da
  análise (até 15 cp do melhor); outras soluções que também ganham ainda contam como erro.
- Classificação e precisão são heurísticas próprias documentadas; não são métricas oficiais.
- Estatísticas (Fase 5) são internas e experimentais: o rating Glicko-2 **não é Elo oficial** e
  herda a calibração parcial dos bots; com amostra pequena fica provisório (RD alto). O radar e o
  estilo dependem de análises concluídas; `gestaoTempo` é só a proporção de lances registrados
  entre 0,5 e 60 s e fica vazia enquanto os jogos reais não registram tempo por lance (Fase 6).
  O relatório pós-partida é sempre salvo em versão determinística; a narrativa Ollama é opcional e
  pode levar até ~2 × 240 s antes do fallback, e a validação de SAN/números não garante toda
  afirmação semântica do modelo. O plano semanal só muda ao regenerar; conquistas e metas não têm
  notificação nem histórico de desbloqueio.
- Sem relógio de partida, tela de configurações/perfil, posição personalizada, modos de jogo
  (coach ao vivo, partida cega), perfis de adversário ou revisão completa de acessibilidade
  (Fase 6 pendente; a navbar já quebra em telas estreitas e foi validada em 390 px).
- Níveis de motor abaixo de 1320 não têm Elo calibrado experimentalmente.
- `node:sqlite` é experimental no Node; o acesso está isolado em `src/db.ts`.
- A análise não considera repetições/50 lances no UCI (avalia só o FEN de cada posição).

## Documentação

- `docs/PHASE-0-REPORT.md` — diagnóstico do manual e plano por fases
- `docs/ANALYSIS.md` — metodologia de classificação e precisão
- `docs/COACH.md` — integração com o Ollama e contrato das explicações
- `docs/TRAINING.md` — treino, repetição espaçada, biblioteca e repertório de aberturas
- `docs/STATS.md` — estatísticas e evolução da Fase 5 (endpoints, ratings, radar, relatório, plano e limites)
- `docs/BOT-LEVELS.md` — níveis do bot, calibração prática e limites
- `docs/CODE-REVIEW.md` — revisão de código e defeitos corrigidos
- `DECISIONS.md`, `PROGRESS.md`, `TASKS.md` — decisões, histórico verificado e pendências
