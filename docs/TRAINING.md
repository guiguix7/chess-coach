# Treinamento — ChessCoach (Fase 4)

Este documento descreve o módulo de treino: exercícios gerados dos erros do jogador, banco curado
de táticas e finais, repetição espaçada, biblioteca de aberturas e fundamentos. Tudo roda local,
sem dados fictícios: todo progresso vem das tentativas registradas no banco SQLite.

## 1. Fontes dos exercícios

| Fonte (`source`) | Origem | Categoria |
|---|---|---|
| `own-error` | Erros do jogador em análises concluídas do Stockfish | `erro-proprio` ("Seus erros") |
| `curated` | Banco curado e verificado por teste | `mate-em-1`, `mate-em-2`, `garfo`, `cravada`, `espeto`, `ataque-descoberto`, `desvio`, `sacrificio`, `final`, `atracao`, `sobrecarga`, `eliminacao-defesa`, `defensivas`, `redes-mate`, `xeques-descobertos` |

### 1.1 Exercícios dos próprios erros

- Ao concluir uma análise (`services/analysis.ts`), cada lance **do jogador** classificado como
  `mistake`, `blunder` ou `decisive-blunder` vira um exercício (até 6 lances da linha principal).
- A posição é o `fenBefore` do lance; a solução é a linha principal do Stockfish
  (`bestMove.pvSan`, validada por `chess.js` na análise).
- Título: `n. SAN — classe`; objetivo: encontrar o melhor lance na mesma posição em que o erro
  ocorreu; explicação: classe, perda em centipawns e linha indicada pelo motor.
- **Alternativas**: linhas do MultiPV da mesma análise, do mesmo lado que jogava, cuja avaliação
  para quem joga fica a até 15 centipawns do melhor lance (máximo 3, sem repetir o melhor) são
  gravadas em `puzzles.alternatives_json` e aceitas como acerto no primeiro lance.
- Deduplicação por SHA-1 de `fen + melhor lance UCI`: a mesma posição + mesmo melhor lance gera
  um único exercício.
- No boot, `syncOwnErrorPuzzles` varre a análise concluída mais recente de cada partida
  (cobre partidas analisadas antes da Fase 4). Idempotente.
- `origin_game_id`, `origin_analysis_id` e `origin_ply` ligam o exercício à partida original
  (a UI mostra o atalho para a análise).

### 1.2 Banco curado

Em `src/training/content.ts`. O teste `test/training-content.test.ts` garante, com Stockfish real:

- o FEN é válido e tem lances legais;
- toda a linha-solução é legal (replay em `chess.js`);
- o primeiro lance da solução é exatamente o `bestmove` do Stockfish (profundidade 14, até 700 ms);
- as `alternatives` declaradas são SAN legais no FEN, diferentes do primeiro lance, sem repetição
  e no máximo 3;
- os 15 temas táticos/estratégicos (14 táticos + finais) têm pelo menos um exercício;
- o exercício defensivo termina em afogamento (stalemate) e não em xeque-mate.

Exercícios atuais (17): 2 mates em um, 1 mate em dois, 1 garfo, 1 cravada, 1 espeto, 1 ataque
descoberto (xeque duplo), 1 desvio, 1 sacrifício de dama (mate afogado), 2 finais (oposição em rei
e peão; peão passado apoiado por torre com alternativa `Rc2`), 1 atração (sacrifício de dama para
`Rd8#`), 1 sobrecarga (dama presa entre defender torre e casa de mate; a explicação registra que a
melhor defesa preta não captura a dama e perde material), 1 eliminação da defesa (bispo defensor
recaptura e libera `Re8#`), 1 tática defensiva (dama sacrificada para forçar afogamento — a linha
tem 2 plies e termina em lance preto, fechando via `final: true`), 1 rede de mate (dama, bispo e
cavalo) e 1 xeque descoberto (cavalo descobre a torre e ataca a dama). Cada exercício aceita, além
da linha principal, as `alternatives` declaradas como primeiro lance (acerto imediato).

## 2. Resolução de um exercício

O cliente nunca recebe a solução na listagem (`GET /api/training/puzzles` omite `solution`).

1. O jogador move no tabuleiro; o cliente converte para SAN e envia **todos** os lances desde a
   posição inicial do exercício, incluindo as respostas do adversário:
   `POST /api/training/puzzles/:id/move { moves: string[], timeMs? }`.
2. O servidor normaliza cada lance com `chess.js` (lance ilegal → 400, sem registrar tentativa) e
   compara com a linha-solução.
3. Respostas:
   - `{ status: 'continue', reply, final }` — prefixo correto; `reply` é o próximo lance do
     adversário (o cliente aplica automaticamente e devolve a vez ao jogador). `final: true`
     indica que `reply` é o último lance da linha: o cliente reenvia a linha completa para o
     servidor fechar como `solved` (necessário porque linhas alternativas podem ter tamanhos
     diferentes).
   - `{ status: 'wrong', solution, alternatives, explanation, concept, progress }` — algum lance
     saiu da linha; tentativa errada registrada, solução e explicação reveladas.
   - `{ status: 'solved', solution, alternatives, explanation, concept, progress }` — linha
     completa correta, ou primeiro lance igual a uma alternativa aceita; tentativa certa registrada.
   - `{ status: 'revealed', solution, alternatives, explanation, concept, progress }` — resposta
     de `give-up`.
4. Quando a linha termina em uma resposta do adversário (`final: true`), o cliente envia a linha
   completa em um segundo POST para confirmar a solução.
5. `POST /api/training/puzzles/:id/give-up { timeMs? }` revela a solução e registra tentativa
   errada (`status: 'revealed'`).

Soluções alternativas: um primeiro lance legal diferente da linha principal só é aceito se
estiver em `alternatives` (declaradas no exercício curado ou derivadas da análise com perda de
até 15 cp para quem joga). Alternativas são devolvidas apenas no desfecho (erro, acerto ou
revelação), nunca na listagem, e a tela mostra “Também vale: …”. Um lance fora da linha e fora das
alternativas continua sendo erro; os exercícios curados foram escolhidos para ter lance inicial
único ou linha forçada.

## 3. Repetição espaçada

Implementada em `src/training/spaced.ts`:

- Intervalos: **1, 3, 7, 14, 30 dias** (conforme o manual).
- Cada exercício tem `level` = acertos consecutivos (0–5). Começa em 0 com `due_at = created_at`
  (pendente imediatamente).
- Acerto: `level = min(level + 1, 5)`; prazo = intervalo do novo nível
  (1→1 d, 2→3 d, 3→7 d, 4→14 d, 5→30 d).
- Erro ou desistência: `level = 0`; prazo = 1 dia.
- Praticar um exercício pela API antes do prazo é permitido ("Praticar todos" na UI) e também
  atualiza o nível.
- Toda tentativa fica em `puzzle_attempts (puzzle_id, correct, time_ms, played_moves_json,
  created_at)`.

Tabelas: `puzzles`, `puzzle_progress`, `puzzle_attempts` (ver `src/db.ts`).

## 4. API

| Método e rota | Descrição |
|---|---|
| `GET /api/training/overview` | Totais, pendências, acertos, tempo médio, estatísticas por categoria, últimas 8 tentativas |
| `GET /api/training/puzzles?due=true&category=&source=&limit=` | Lista de exercícios (sem solução), ordenada por pendência e prazo |
| `POST /api/training/puzzles/:id/move` | Confere a sequência de lances (ver §2); aceita alternativas de primeiro lance |
| `POST /api/training/puzzles/:id/give-up` | Revela a solução (com alternativas) e registra erro |
| `GET /api/training/library` | Aberturas (8) e lições de estratégia/finais (12) |
| `GET /api/training/openings/repertoire` | Todos os lados das 8 aberturas com `selected`, tentativas, acertos e precisão |
| `PUT /api/training/openings/:id/repertoire` | Marca/desmarca um lado (`{color: 'w'\|'b', selected: boolean}`) no repertório pessoal |
| `GET /api/training/openings/:id/quiz?color=w\|b` | Inicia o quiz do lado: primeiro lance do lado, FEN e último lance (sem a solução) |
| `POST /api/training/openings/:id/quiz/move` | Confere `{color, ply, san}`; registra a tentativa e avança ou devolve o esperado |

Validações: filtros e corpo validados por schema (campos extras → 400); exercício inexistente →
404; lance ilegal → 400; sequência par incompleta → 400; solução e progresso nunca são gravados em
resposta a entrada inválida.

## 5. Biblioteca (`GET /api/training/library`)

- **Aberturas** (`OPENINGS`): Italiana, Espanhola, Escocesa, Siciliana, Francesa, Caro-Kann,
  Gambito da Dama e Índia do Rei. Cada uma com família, lances, ideias, planos típicos, erros
  frequentes e, quando existe, armadilha com linha própria. Todos os lances (inclusive os das
  armadilhas) são validados por `chess.js` em teste.
- **Lições** (`LESSONS`): 8 de estratégia (estrutura de peões, peões isolados/dobrados/passados,
  colunas abertas, centro, desenvolvimento e segurança do rei, casas fracas, atividade e
  coordenação, profilaxia e planos) e 4 de finais (rei e peão, torres, bispos e cavalos, damas e
  empates teóricos). Texto curto e didático; sem dados inventados.

## 6. Treino de aberturas e repertório pessoal

- **Repertório pessoal**: na aba **Aberturas** de `/training`, o seletor **Estudar** mostra a
  biblioteca com tabuleiro navegável; **Praticar repertório** abre o treino. Cada abertura tem
  dois lados (brancas/pretas) e o botão **Adicionar/No repertório** alterna a seleção desse lado,
  persistida localmente em `opening_repertoire(opening_id, color, created_at)`, sem FK (conteúdo
  estático). A visão de repertório mostra os lances do lado na linha (ex.: Italiana = 3 lances das
  brancas, 2 das pretas) e as estatísticas de memorização.
- **Sessão de quiz**: o botão **Praticar repertório** percorre os lados selecionados (ou **Treinar**
  em um lado isolado). O servidor devolve a posição antes do lance do jogador (FEN, `lastMoveUci`,
  `ply`, passo e total), sem revelar o lance esperado. O adversário é aplicado automaticamente
  pela linha da abertura. O jogador move no tabuleiro; o lance vira SAN com `chess.js` e é enviado
  para conferência. **Erro**: registra a tentativa, informa "Não é esse: `<jogado>`. Na linha, o
  lance é `<esperado>`. Tente de novo." e repete a mesma posição. **Acerto**: registra a tentativa e
  avança para o próximo lance do lado (FEN já com a resposta adversária) ou conclui a linha com a
  posição final. A sessão mostra acertos/tentativas e permite próxima abertura, repetir ou voltar.
- **Persistência e métricas**: `opening_attempts(id, opening_id, color, ply, expected_san,
  played_san, correct, created_at)`, índice por `(opening_id, color, created_at DESC)`. Precisão =
  acertos / tentativas registradas (erros contam; acertos incluem todas as tentativas corretas).
  Cada tentativa registrada atualiza o item e os totais na UI. É memorização da linha curada, não
  avaliação de qualidade da abertura pelo Stockfish; o repertório vale apenas neste banco local.
- **Validação**: o servidor rejeita abertura inexistente (404), cor inválida, `ply` fora da linha,
  lance de lado errado ("Não é a vez deste lado nesta posição.") e SAN ilegal ("Lance inválido…"),
  sem registrar tentativa. Testes em `test/openings.test.ts` percorrem as 8 aberturas × 2 lados
  até `completed` usando os lances da linha, provando que todas são legais.

## 7. Limitações conhecidas e próximos passos

- **Categorias táticas**: os 15 temas (14 táticos + finais) têm exercícios curados verificados
  com Stockfish real: mate em 1 e em 2, garfo, cravada, espeto, ataque descoberto, desvio,
  sacrifício, atração, sobrecarga, eliminação da defesa, táticas defensivas, redes de mate,
  xeques descobertos e finais. Candidatos reprovados nas medições com Stockfish não foram
  incluídos; o tema defensivo tem linha curta (empate por afogamento, sem mate).
- **Alternativas**: só o primeiro lance pode ser alternativo, e só quando declarado no exercício
  curado ou derivado do MultiPV da análise (até 15 cp do melhor, até 3). Linhas alternativas mais
  longas ou alternativas que não apareceram no MultiPV não são consideradas; nesses casos um
  lance que também ganha ainda conta como erro.
- **Puzzles externos (Lichess CC0)**: ainda não importados; o banco atual é curado + erros próprios.
- **Aberturas**: o quiz cobre somente a linha principal curada das 8 aberturas (sem ramificações
  fora da linha, sem importar repertório externo e sem avaliar se a linha é boa para o seu estilo);
  a biblioteca informativa continua disponível em **Estudar**.
- **Puzzles dos erros**: dependem de o jogador analisar partidas; só lances do jogador
  (`player_color` da partida) com classe erro ou pior entram.
- **Métricas**: acurácia de treino = acertos / tentativas registradas (inclui desistências);
  tentativas de meio de linha não são registradas até o desfecho.
