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

Validações: `ply` inteiro ≥ 1 dentro do total de lances; corpo sem campos extras; análise
inexistente → 404; análise ainda não concluída → 409; Ollama fora/modelo ausente → 503;
resposta inválida ou erro do modelo → 502; timeout → 504; cancelamento do cliente → 408.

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
- Ainda não há chat livre em streaming nem geração automática em lote das explicações de todos os
  lances; a explicação é gerada sob demanda por lance e cacheada. A UI do treinador e o fallback
  visual entram junto com a tela de análise.
- O cache é por `(análise, ply, modelo)` — refazer a análise com outros parâmetros gera nova
  explicação, mesmo que a posição seja a mesma.
- A validação de lances citados cobre notação SAN; descrições em linguagem natural (ex.: “ameaça
  o rei”) não são verificadas semanticamente, apenas contra as instruções e os fatos enviados.
