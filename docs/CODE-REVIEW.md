# Code review — ChessCoach (2026-12-19)

Revisão feita junto com a entrega de: mais temas táticos, soluções alternativas, chat do treinador
e primeira fatia das estatísticas da Fase 5. O foco foi achar defeitos reais no código alterado e
nos pontos que ele toca; não é uma auditoria de segurança completa (essa é a Fase 7).

## 1. Defeitos encontrados e corrigidos

| # | Onde | Problema | Correção / verificação |
|---|---|---|---|
| 1 | `src/training/content.ts` (exercício `desvio-dama-mate-fila-8`) | A alternativa cogitada `Re8+` é **ilegal**: a dama branca em e2 bloqueia a torre de e1. O teste de conteúdo novo (`alternativa inválida Re8+`) pegou o erro antes de ir para a interface | Alternativa removida e texto da explicação corrigido (“Re8+ também vale” saiu). Stockfish MultiPV (profundidade 14, até 700 ms) confirmou que `Qe8+` é o único mate em 2; a 2ª linha é `Qd3` (+915 cp, não é mate) |
| 2 | `src/services/training.ts` + `test/training.test.ts` | O sinalizador `final` da resposta `continue` precisa indicar “a resposta devolvida é o último lance da linha”. A primeira expectativa do teste para o mate em 2 (`Qxf7+` → `Kh8`) dizia `final: true`, mas a linha é `Qxf7+ Kh8 Qe8#` (o jogador ainda joga `Qe8#`); o código já estava correto (`normalized.length + 1 === solution.length`) | Expectativas ajustadas: `Kh8` → `final:false`; `Rxa8` (garfo, linha 4 lances) e `Kxc8` (ataque descoberto, linha 4 lances) → `final:true`. O cliente agora usa `response.final` em vez de comparar `solutionLength` |
| 3 | `test/engine-levels.test.ts` | O teste exigia exatamente 10 posições de calibração; com o banco curado maior (6 → 11 exercícios), `CALIBRATION_POSITIONS` passou a ter 15 e o teste quebrou | Asserção mudou para `>= 10` (o objetivo é a amostra ser grande o bastante e toda legal). `calibrate-cli.ts` deixou de dizer “6 curadas” fixo e calcula pelo conteúdo real |
| 4 | `test/training-content.test.ts` | O teste de conteúdo não verificava alternativas | Agora exige que toda alternativa seja SAN legal no FEN, diferente do primeiro lance da linha, sem repetição e com no máximo 3; e que os 9 temas táticos/finais tenham pelo menos um exercício curado |

Nada disso permaneceu aberto. `npm test -w @chesscoach/server` após as correções: 13 arquivos
verdes + 1 opt-in pulado, 116 testes verdes.

## 2. Pontos revisados e considerados corretos

- **Alternativas (servidor)**: a aceitação só vale para o **primeiro lance** (`normalized.length === 1`)
  e para alternativas declaradas no exercício; a listagem não expõe alternativas (sem spoiler). No
  erro/desistência, `alternatives` é devolvido junto da solução.
- **Alternativas dos erros próprios**: derivadas das linhas MultiPV da análise cujo lance é do
  jogador e cuja avaliação para quem joga fica a até 15 cp do melhor (`alternativeMovesFor`), no
  máximo 3, filtradas para não repetir o melhor lance. As alternativas da análise já foram
  validadas por chess.js no relatório.
- **SQL**: todas as consultas novas usam parâmetros (`?`); nenhuma concatenação de entrada em SQL.
  A migração de `alternatives_json` é idempotente (`PRAGMA table_info` + `ALTER TABLE`).
- **Chat**: rota com `additionalProperties: false`, limites de tamanho (título 80, mensagem 2000,
  16 mensagens de histórico no prompt); falha do Ollama (HTTP 500, offline, timeout, cancelamento)
  remove a mensagem do usuário dentro do `catch`, então não sobra mensagem pendente no histórico.
  Título só é derivado da primeira mensagem quando ainda é “Nova conversa”.
- **Schema do chat**: sem `format` (texto livre); o system prompt fixa regras de fidelidade e
  recebe no CONTEXTO os lances da partida e o resumo/melhores momentos da última análise concluída
  (ou aviso explícito de que não há análise/dados para avaliar posições).
- **Estatísticas**: todos os números vêm de `games`, `analyses` (última concluída por partida),
  `puzzle_attempts`/`puzzles`; com banco vazio os campos são `0`, `null` ou `[]` (testado). A
  semana de atividade é uma janela de 7 dias terminando em “agora”, 8 blocos.
- **Frontend**: `PuzzleTrainer` trata `continue`, `solved` com alternativa (fim imediato) e linha
  que termina em resposta do adversário; o erro de rede restaura o texto no campo do chat e não
  deixa mensagem fantasma na tela; listas longas de partidas no seletor mostram nome, resultado,
  modo e data.
- **Higiene**: sem `console.log`, `TODO`, `FIXME` ou `as any` no código de `src/` (só o CLI de
  calibração imprime no terminal).

## 3. Observações deixadas como estão (limitações registradas)

1. **Sequência de dias em UTC**: `currentStreakDays` agrupa tentativas por data UTC
   (`created_at` → 10 primeiros caracteres). Em UTC−3, um treino depois das 21h conta no dia
   seguinte. Corrigir exigiria fuso no banco/cliente; documentado em `docs/STATS.md`.
2. **Chat sem streaming**: a resposta só aparece ao final da geração (65–102 s com `gemma3:4b`
   nesta máquina). O cliente desabilita o envio e mostra “Treinador pensando…”.
3. **Histórico do chat limitado a 16 mensagens** no prompt (as mensagens continuam salvas e
   visíveis; só as mais antigas ficam fora do contexto enviado ao modelo).
4. **Conversa apagada durante a geração**: se o cliente excluir a conversa enquanto o Ollama
   responde, a gravação falha por chave estrangeira e a rota devolve 500; as duas operações são
   disparadas só por ação explícita do usuário na mesma tela.
5. **POST de conversa sem corpo**: o schema exige JSON (`{}` funciona); chamadas sem
   `Content-Type: application/json` recebem 400 do Fastify.
6. **Amostra de calibração mudou**: os resultados em `docs/BOT-LEVELS.md` foram medidos com 10
   posições (6 curadas); a amostra atual tem 15 (11 curadas + 4 fixas) e não foi remedida nesta
   rodada.
7. **Alternativas nos exercícios curados**: só o final de torre e peão tem alternativa declarada
   (`Rc2`, melhor lance em medição anterior de profundidade 16); os outros exercícios curados
   seguem com lance inicial único. A verificação automática cobre legalidade e tema, não recalcula
   o MultiPV de cada alternativa a cada teste.
