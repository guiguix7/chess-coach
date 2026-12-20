# Treinador local (Ollama) — ChessCoach (Fase 3)

O ChessCoach usa **somente Ollama local** para gerar explicações pedagógicas. O Stockfish calcula
os fatos (avaliação, melhor lance, alternativas, linhas, classificação); o modelo local apenas
redige a explicação a partir do pacote de fatos, com contrato JSON validado. Nenhum dado sai da
máquina e nenhuma API externa de LLM é usada.

## 1. Configuração

| Variável | Padrão | Efeito |
|---|---|---|
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Endereço do Ollama local (lida a cada chamada) |
| `OLLAMA_MODEL` | (vazio) | Força um modelo instalado; se ausente, escolhe pela ordem de preferência |
| `OLLAMA_TIMEOUT_MS` | `240000` | Timeout por chamada de geração (mínimo 500 ms) |
| `OLLAMA_KEEP_ALIVE` | `10m` | Tempo que o Ollama mantém o modelo carregado |

Ordem de preferência quando `OLLAMA_MODEL` não é definido: `qwen3:8b`, `qwen2.5:7b/14b`,
`llama3.1/3.3:8b/70b`, `gemma3:4b/12b/27b`, depois famílias `qwen2.5`, `llama3`, `gemma3`, e por
fim o primeiro modelo instalado. Nesta máquina há apenas `gemma3:4b` (3,9B, Q4_K_M); modelos
maiores e melhores em português/JSON (ex.: `qwen2.5:7b`) podem ser instalados com `ollama pull`.

## 2. Endpoints

| Método e rota | Retorno |
|---|---|
| `GET /api/coach/status` | `{available, url, configuredModel, selectedModel, models[], error}` (HTTP 200 mesmo com Ollama fora; `available:false` e `error` explicativo) |
| `POST /api/analyses/:id/explain` `{ply, force?}` | Gera (ou devolve do cache) explicação validada. `cached:true/false` |
| `GET /api/analyses/:id/explain/:ply` | Devolve a explicação armazenada mais recente para o ply |
| `GET /api/analyses/:id` | Relatório Stockfish usado como fonte de fatos e fallback |
| `GET /api/coach/chat/conversations` | Lista de conversas do chat (título, partida anexada, modelo, nº de mensagens) |
| `POST /api/coach/chat/conversations` `{title?, gameId?}` | Cria conversa (201); `gameId` precisa existir (404 se não) |
| `GET /api/coach/chat/conversations/:id` | Conversa com todas as mensagens em ordem |
| `DELETE /api/coach/chat/conversations/:id` | Apaga conversa e mensagens (204) |
| `POST /api/coach/chat/conversations/:id/messages` `{content}` | Envia mensagem (1–2000 caracteres), grava a resposta do Ollama e devolve a conversa atualizada |
| `POST /api/coach/chat/conversations/:id/messages/stream` `{content}` | Mesma validação, mas devolve NDJSON em streaming (`delta`/`done`/`error`) e persiste a resposta ao final |
| `POST /api/analyses/:id/explanations/batch` `{plies?, force?}` | Inicia job assíncrono em lote (202) e devolve `BatchExplanationJob`; sem `plies` cobre todos os lances |
| `GET /api/analyses/:id/explanations/batch` | `{job}` com o último job em lote da análise na memória do servidor, ou `{job:null}` (200) |
| `GET /api/coach/explanations/batch/:id` | Snapshot do job em lote pelo id (404 se não existir) |
| `POST /api/coach/explanations/batch/:id/cancel` | Cancela o job em andamento (marca o lance atual como falha e devolve o snapshot) |

Validações: `ply` inteiro ≥ 1 dentro do total de lances; corpo sem campos extras; análise
inexistente → 404; análise ainda não concluída → 409; corpo com `plies` vazio/fora do intervalo
ou campos extras → 400; segundo lote simultâneo na mesma análise → 409; Ollama fora/modelo
ausente → 503; resposta inválida ou erro do modelo → 502; timeout → 504; cancelamento do
cliente → 408.

## 3. Pacote de fatos e prompt

O usuário do Ollama recebe **somente um JSON** (`buildExplanationPrompt` em
`src/coach/prompt.ts`) com: contexto (cor do jogador, experiência estimada, adversário, resultado),
motor e parâmetros, lance (SAN/UCI, FEN antes/depois, cor que jogou, fase, avaliação antes/depois
com leitura para brancas e para quem jogou, classificação, perda em centipawns, precisão,
marcadores, tempo), `leitura_das_avaliacoes`, `melhor_lance` (SAN, avaliação, linha principal),
`alternativas`, `lances_permitidos_em_melhorAlternativa`, `lances_citaveis_no_texto` e
`fatos_chave` (frases determinísticas geradas a partir do Stockfish, ex.: “o lance das pretas
permitiu que as brancas dessem mate em 1”).

O system prompt fixa as regras de fidelidade, o formato e os limites de cada campo, além de uma
regra dinâmica para `erroRaciocinio` conforme a classe (`best` vs. demais). O schema JSON enviado
em `format` restringe `classificacao`, `melhorAlternativa.lance`, `confianca` e, para `best`,
fixa `erroRaciocinio` como `["Nenhum erro relevante."]`. A temperatura é 0,15.

## 4. Contrato da explicação (`src/coach/contract.ts`)

Campos obrigatórios, sem campos extras, todos em texto corrido (sem markdown exigido no prompt):

| Campo | Limite | Regra |
|---|---|---|
| `resumoPosicao` | 5–500 | Texto |
| `classificacao` | — | Deve ser exatamente o código do Stockfish |
| `explicacaoLance` | 10–1200 | Texto |
| `melhorAlternativa.lance` | — | Um de `[melhor lance, alternativas]` |
| `melhorAlternativa.justificativa` | 10–900 | Texto |
| `consequencias` | 5–900 | Texto |
| `conceito` | 2–300 | Texto |
| `erroRaciocinio` | 2–400 | `best` → exatamente `Nenhum erro relevante.`; outras classes → não pode usar essa frase |
| `perguntaPedagogica` | 5–400 | Texto |
| `sugestaoExercicio` | 5–400 | Texto |
| `confianca` | — | `alta`, `media` ou `baixa` |

Além disso, **todo lance citado nos campos de texto** é extraído por padrão SAN (peões, peças,
capturas, promoções, roque, xeque/mate) e conferido contra `lances_citaveis_no_texto` (lance
jogado, melhor lance, alternativas e todas as linhas principais verificadas por `chess.js`).
Qualquer SAN fora desse conjunto rejeita a resposta — nenhum lance inexistente é exibido.

Em falha de contrato/JSON, o serviço tenta **uma vez** de novo com instrução de correção no
system prompt (o pacote de fatos continua puro JSON). Respostas inválidas nunca são cacheadas.

## 5. Cache, disponibilidade e fallback

- Tabela `coach_explanations (analysis_id, ply, model, content_json, created_at)` com unicidade
  por `(analysis_id, ply, model)`. `force:true` regenera.
- Explicações em cache continuam sendo devolvidas mesmo com o Ollama desligado; só a geração de
  uma explicação inédita exige o serviço.
- Sem Ollama/modelo: HTTP 503 com a mensagem “Coach indisponível, tentando de novo.” seguida do
  motivo. A UI deve exibir, nesse caso, os dados do relatório Stockfish (classificação, avaliação,
  melhor lance e linha) e permitir tentar de novo.
- Cancelamento do cliente aborta a chamada HTTP em andamento (408). O modelo local não é
  interrompido no meio do processamento pelo servidor.

## 6. Verificação e resultado real

- Testes simulados (`test/contract.test.ts`, `test/coach.test.ts`): 15 testes — contrato,
  schema dinâmico, lances citados, fatos enviados, cache, `force`, retry com correção, JSON
  inválido, erro HTTP, timeout, indisponibilidade, cache offline, validações de entrada.
- Teste real opt-in (`test/coach.real.test.ts`), executado em 2026-12-18 com `gemma3:4b` e
  análise Stockfish `depth=8, movetimeMs=120, multipv=3`: resposta validada em ~80 s
  (observado entre 65 s e 102 s nesta máquina, Ryzen 7 5700U sem GPU dedicada), cache em ~3 ms.
- Saída real observada para `Nf6??` (pretas, lance do adversário): `classificacao=decisive-blunder`,
  `melhorAlternativa.lance=g6`, texto reconhecendo que “o lance de Nf6 das pretas permitiu que as
  brancas dessem mate em 1”, `confianca=baixa`.
- `npm test -w @chesscoach/server`: 8 arquivos, 88 testes verdes + 1 arquivo real pulado por
  padrão. Para rodar o real (PowerShell):
  `$env:OLLAMA_REAL_TEST='1'; cd apps/server; npx vitest run test/coach.real.test.ts; Remove-Item Env:OLLAMA_REAL_TEST`.

## 7. Limitações conhecidas

- `gemma3:4b` segue o contrato e os fatos principais, mas a qualidade pedagógica ainda varia:
  em execução real escreveu “posição inicial” para o lance 3, conceito pouco técnico
  (“Desproteção de ataque”) e sugestão de exercício genérica. Recomenda-se `qwen2.5:7b` ou maior
  quando disponível; o ChessCoach não baixa modelos automaticamente.
- A meta do manual de medir alucinações em 100 posições avaliadas manualmente ainda não foi
  executada; o que está garantido por teste é a rejeição de JSON inválido, classificação divergente
  e lances fora dos fatos.
- O chat livre existe (seção 8) com streaming NDJSON e cancelamento; a geração em lote (seção 9)
  é sequencial, com um único job ativo por análise e estado apenas na memória do servidor.
- O cache é por `(análise, ply, modelo)` — refazer a análise com outros parâmetros gera nova
  explicação, mesmo que a posição seja a mesma.
- A validação de lances citados cobre notação SAN; descrições em linguagem natural (ex.: “ameaça
  o rei”) não são verificadas semanticamente, apenas contra as instruções e os fatos enviados.

## 8. Chat livre do treinador (2026-12-19)

Além da explicação estruturada por lance, a tela `/coach` (“Treinador” no topo) permite conversar
com o modelo local sobre uma partida sua.

- **Tabelas**: `chat_conversations (id, title, game_id → games ON DELETE SET NULL, model,
  created_at, updated_at)` e `chat_messages (id, conversation_id → chat_conversations ON DELETE
  CASCADE, role user/assistant, content, model, created_at)`.
- **Contexto enviado** (`services/chat.ts`, `buildChatContext`): quando a conversa tem `gameId`,
  o system prompt recebe cor do jogador, adversário/nível, resultado, lista de lances em SAN (até
  2200 caracteres) e, se houver análise concluída, a última análise: precisão, perda média,
  contagens de erro e até 5 momentos críticos do jogador (lance, classe, perda em cp, melhor lance,
  fase). Sem análise concluída, o contexto avisa que não há avaliações do Stockfish. Sem partida,
  avisa que só conceitos gerais podem ser respondidos e que posições específicas não devem ser
  avaliadas.
- **Prompt** (`coach/chatPrompt.ts`): treinador em pt-BR, texto simples sem markdown, até ~5
  parágrafos curtos, proibido inventar lances/avaliações/estatísticas; não calcula avaliações e
  não substitui o Stockfish. Temperatura 0,4, `num_predict` 600, sem `format` (texto livre).
- **Histórico**: as últimas 16 mensagens da conversa são enviadas entre o system e a nova
  mensagem do usuário (`chatWithOllama` ganhou `history`); todas ficam salvas e visíveis.
- **Fluxo e falhas**: a mensagem do usuário é gravada antes da chamada ao Ollama; se a geração
  falhar (HTTP 500 → 502, offline → 503, timeout → 504, cliente cancelou → 408), a mensagem é
  **removida** e a conversa não fica com mensagem pendente. O título “Nova conversa” vira o início
  (60 caracteres) da primeira mensagem enviada com sucesso.
- **UI**: lista de conversas com exclusão, criação com seletor opcional de partida (últimas 20),
  balões de mensagem; enquanto o Ollama gera, os deltas aparecem no balão em streaming com cursor e
  botão **Parar** (aborta a requisição e devolve o texto ao campo). Campo restaurado em caso de erro.
- **Streaming (NDJSON)**: `POST /api/coach/chat/conversations/:id/messages/stream` usa o mesmo
  schema e as mesmas validações antes de abrir o stream (400/404/503 são respostas HTTP normais) e
  chama `streamChatWithOllama` (`stream: true` no Ollama). Eventos: `{type:'delta',content}`,
  `{type:'done',conversation}` e `{type:'error',error}`. O cliente (`api.sendChatMessageStream` /
  `streamChatMessage`) lê os eventos incrementalmente; o servidor persiste a resposta completa ao
  final e associa um `AbortController` ao fechamento da conexão (cancelar → 408/erro no stream).
  Falha no meio do stream emite `error` e remove a mensagem pendente, mantendo o título anterior.
  O endpoint antigo sem streaming continua disponível.
- **Testes** (`test/chat.test.ts`, Ollama simulado): 9 testes — CRUD/validações, contexto com
  partida + análise real, contexto sem partida, mensagens inválidas sem chamar o modelo, falha
  500/offline sem mensagem pendente, exclusão, streaming com deltas + `done` persistido, falha no
  meio do stream com rollback e validação 400 (vazia/>2000) sem chamar o Ollama.
- **Smoke real** (2026-12-19): conversa criada na UI com a partida real analisada (0-1, nível 800),
  pergunta "Em uma frase, qual foi meu pior lance nesta partida?" respondida por `gemma3:4b` em
  ~25 s: "O seu pior lance foi o 19. d4, que resultou em uma perda de 553 pontos de
  centipavimento." O relatório real do Stockfish confirma `19. d4` como `blunder` de 553 cp.
  Validação só do trecho numérico; a conversa de teste foi apagada do banco.

## 9. Geração em lote das explicações (2026-12-20)

- **Serviço** (`services/coach.ts`): `startBatchExplanations`, `getLatestBatchJob`, `getBatchJob` e
  `cancelBatchJob`, com jobs mantidos em um `Map` na memória do processo (sem tabela nova). Cada
  job tem `{id, analysisId, status: running|done|cancelled|failed, total, processed, generated,
  cached, failed, currentPly, startedAt, finishedAt, error, items[]}`; cada item registra
  `{ply, san, classification, status: pending|generated|cached|failed, error}`.
- **Ordem de prioridade**: `decisive-blunder`, `blunder`, `mistake`, `inaccuracy`, `acceptable`,
  `very-good`, `good`, `excellent`, `best` (empate desfeito por `ply` crescente). O manual cita
  “brilhantes”, mas não existe classe `brilliant` no classificador atual (9 classes reais).
- **Processamento**: `POST .../explanations/batch` valida a análise e `plies` (opcional, 1..total),
  recusa outro job `running` na mesma análise (409), cria o job e retorna 202; o loop roda em
  background chamando o mesmo `explainMove` (mesmo contrato, schema, retry e cache por
  `(análise, ply, modelo)`) com `AbortSignal`. `cached` conta explicações já existentes;
  `generated`, as novas. Falha em um lance marca o item como `failed`, para o job com
  `status:'failed'` e preserva o cache já gerado. `force:true` regenera tudo.
- **Cancelamento**: `cancelBatchJob` marca o lance atual (se pendente) como `failed`,
  contabiliza `processed`/`failed`, muda o status para `cancelled`, aborta a chamada HTTP e
  devolve o snapshot; o loop não continua nos itens seguintes. O cache já gerado permanece.
  Histórico: mantém até 20 jobs na memória (remove os finalizados mais antigos).
- **API auxiliar**: `GET /api/analyses/:id/explanations/batch` devolve `{job}` (200 com
  `{job:null}` quando não há job) para retomar o polling após recarregar a página; o 404 de “não há
  lote” foi evitado para não gerar erro esperado no console do navegador.
- **UI** (`BatchExplanationsPanel.tsx` na tela de análise, entre relatório e painel do treinador):
  carrega o último job, faz polling de 1 s enquanto `running`, exibe barra acessível
  (`role="progressbar"`, `aria-valuemin=0`, `aria-valuemax=total`, `aria-valuenow=processed`),
  contagens de geradas/em cache/falhas, lance atual com classe e botões **Gerar explicações em
  lote**, **Cancelar geração em lote**, **Continuar de onde parou** (após falha/cancelamento, sem
  `force`, reaproveitando o cache) e **Gerar de novo (refazer)** (`force:true` após `done`).
- **Testes** (`test/coach-batch.test.ts`, Ollama simulado): 4 testes — validações e `{job:null}`;
  lote completo de 7 lances com ordenação por prioridade, cache persistido, segundo lote 100% em
  cache sem chamar o modelo e `force` regenerando; conflito 409 + cancelamento com item atual
  falho e 6 pendentes; falha HTTP 500 para no primeiro lance, preserva cache e retomada usa cache.
- **Limitações**: jobs em memória não sobrevivem a reiniciar o servidor (o cache em SQLite
  permanece e “Continuar de onde parou” refaz só o que falta); processamento sequencial (um lance
  por vez, ~106 s por lance com `gemma3:4b` em execução real); falha em um lance interrompe o job
  (não há retry automático do lote); a UI gera sempre todos os lances (os `plies` opcionais existem
  só na API); durante o lote o Ollama local fica ocupado e o botão de explicação individual pode
  ficar mais lento.
