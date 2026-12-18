# ChessCoach — Relatório da Fase 0

**Documento-fonte:** `Manual de Construção ChessCoach` (421 linhas, lido integralmente em 18/12/2026).
**Prompt mestre:** especificação complementar, com requisitos de engenharia, pedagogia e auditoria.

---

## 1. Objetivo central

Construir uma plataforma local de xadrez que una jogo, treino e evolução, com um treinador pedagógico que explique **por que** cada lance foi bom ou ruim. O diferencial não é o tabuleiro: é o ciclo **jogar → analisar → entender → treinar → medir → evoluir**.

Promessa do produto: *"Depois de cada partida, você sabe exatamente por que ganhou ou perdeu, e o que treinar amanhã."*

## 2. Requisitos funcionais identificados

### Núcleo jogável
- Regras completas: roque, en passant, promoção, xeque, mate, afogamento, repetição tripla, regra dos 50/75 lances, material insuficiente.
- Tabuleiro com arrastar/soltar, clique, destaques de lances legais, último lance e xeque, animações, coordenadas, giro, temas, sons.
- Relógios opcionais: 3+2, 5+0, 10+0, 15+10, sem relógio.
- Importação/exportação PGN e FEN; histórico de partidas.
- Desfazer lance em modo treino, dica limitada.
- Modos: vs. computador, coach ao vivo, partida cega à análise, análise de PGN importado, posição personalizada, treino de finais.

### Motor e análise
- Stockfish via UCI (binário nativo no servidor; o documento admite WASM ou binário).
- Níveis de 400 a 2800, com força efetivamente limitada (`Skill Level` / `UCI_LimitStrength` + `UCI_Elo`).
- Avaliação antes/depois, perda em centipeões e/ou probabilidade de vitória, MultiPV 3, profundidade 16–20.
- Classificação contextual: brilhante, ótimo, melhor, bom, imprecisão, erro, blunder, teoria, perdeu a vitória/salvou a partida.
- Barra e gráfico de avaliação, momentos críticos, precisão geral e por fase.
- Detecção de temas táticos (garfo, cravada, peão passado etc.).

### Coach Ollama
- Ollama local (`http://localhost:11434`) como IA obrigatória, com verificação de instalação, modelos e fallback.
- Arquitetura híbrida: Stockfish calcula fatos; Ollama interpreta e ensina.
- Pacote de fatos estruturado (FEN, lances, avaliações, linhas, material, temas, nível do aluno, lances legais).
- Resposta JSON validada, com validação de todo lance citado contra a lista de lances legais.
- Cache por `(fen, lance, nível, modelo)`, fila de análise em segundo plano, timeout, retry, log de alucinações.
- Chat conversacional com streaming e contexto da posição.
- Plano de estudo semanal e revisão pós-partida.

### Treino
- Puzzles táticos por tema/dificuldade; puzzles gerados dos próprios erros.
- Repetição espaçada (1, 3, 7, 14, 30 dias).
- Aberturas com árvore de repertório e explicação de ideias.
- Finais essenciais; visão; cálculo; partidas clássicas.
- Diagnóstico de habilidades (radar 0–100) e treino adaptativo.

### Dados e evolução
- Persistência de usuários, preferências, partidas, lances, análises, variantes, exercícios, tentativas, progresso, métricas, repertórios, conversas.
- Estatísticas reais: rating, precisão, erros por tipo, desempenho por cor/abertura/fase, zeitnot, streak, tempo de estudo.
- Relatórios semanais/mensais e comparação de períodos.
- Gamificação saudável (conquistas, metas, sequência).

### Interface
- Visual premium, minimalista, responsivo, acessível, modo escuro, tipografia profissional, animações discretas.
- Telas: Início, Jogar, Revisão, Treino, Estatísticas, Biblioteca/Histórico, Configurações; tabuleiro integrado ao coach sem poluição.

## 3. Requisitos não funcionais

- **Precisão antes de velocidade**; nenhuma análise não verificada apresentada como fato.
- **Local e privado** por padrão; nada enviado a terceiros sem consentimento.
- **Sem dados fictícios** em painéis ou estatísticas.
- **Sem funcionalidades de fachada**: tudo exibido deve funcionar.
- Arquitetura modular, tipagem estrita, validação de entrada, tratamento de erros, logs sem dados sensíveis.
- Processamento assíncrono, cancelamento, cache, limites de recursos, UI nunca bloqueada.
- Testes de regras (perft), motor (UCI), Ollama (JSON/lances), estatísticas, interface e regressões.
- Licenças: Stockfish GPL (respeitar ao distribuir), puzzles Lichess CC0, sem copiar conteúdo protegido.

## 4. Restrições e decisões já estabelecidas pelo documento

1. Ollama é obrigatório e não pode ser substituído por API externa.
2. O LLM **explica**; o motor **calcula**. Nenhuma variante do LLM é aceita sem validação.
3. Stack web recomendada: React + TypeScript + Tailwind, chess.js, react-chessboard, Stockfish, Recharts, backend Node/Fastify, SQLite.
4. Modelos sugeridos: `qwen2.5:7b` (padrão), `llama3.2:3b`/`qwen2.5:3b` (máquinas fracas), `qwen2.5:14b+` (fortes); modelo configurável.
5. Classificação prefere probabilidade de vitória a centipeões puros.
6. Fases de construção e critérios de aceitação definidos no manual.
7. O produto deve continuar jogável sem Ollama, com aviso claro.

## 5. Ambiente inspecionado (18/12/2026)

| Item | Resultado |
|---|---|
| Diretório | `C:\Users\garao\OneDrive\Documentos\xadrez` (vazio) |
| Node / npm | v25.0.0 / 11.6.2 |
| Git | 2.50.1 |
| CPU | AMD Ryzen 7 5700U, 8 núcleos / 16 threads |
| RAM | 16 GB |
| Ollama | cliente 0.40.13 instalado; serviço estava parado; iniciado para inventário |
| Modelos Ollama | apenas `gemma3:4b` (3,4 GB) |
| Stockfish | não estava no PATH; binário oficial será baixado para `engines/stockfish` |
| Rede | GitHub acessível |
| SQLite | `node:sqlite` funcional (aviso experimental do Node) |

## 6. Ambiguidades e decisões tomadas

| Tema | Decisão | Justificativa |
|---|---|---|
| Web vs. desktop | **Web local** (Opção A) | Recomendação do documento; iteração mais rápida; Ollama local via HTTP |
| Stockfish no browser vs. servidor | **Binário UCI no servidor**, uma única instância | O pipeline de análise, cache e fila vive no backend; evita duplicar integração e divergências. O documento permite explicitamente binário UCI. |
| Banco | **SQLite via `node:sqlite`** | Zero dependência nativa; Node 25 disponível; suficiente para uso local. Limitação: API marcada experimental no Node — documentada. |
| Usuários | Perfil local único na Fase 1; modelo preparado para `user_id` | O produto é local; autenticação multiusuário não é requisito da Fase 1 |
| Níveis < 1320 | `Skill Level` + tempo curto, rotulados como **não calibrados** | `UCI_Elo` do Stockfish tem piso 1320; não inventar Elo exato |
| Modelo Ollama | Manter `gemma3:4b` como fallback; recomendar `qwen2.5:7b` na Fase 3 | 16 GB de RAM comportam 7–8B quantizados; não baixar sem necessidade |
| Precisão | Fórmula explícita e documentada, baseada em perda de probabilidade de vitória | O documento alerta contra métricas enganosas |
| i18n | Português do Brasil na v1; strings centralizadas | Escopo; idioma configurável fica para fase posterior |

## 7. Melhorias recomendadas (sem alterar o escopo)

- **Contrato de fatos versionado** entre Stockfish e Ollama, com `schema_version` e validação por JSON Schema.
- **Registro de proveniência** em cada análise: `engine_version`, `depth`, `multipv`, `model`, `prompt_version`, `duration_ms`.
- **Teste de alucinação** automatizado: extrair lances do texto e validar 100% contra lances legais.
- **Separação entre avaliação objetiva e explicação pedagógica** na UI (selo "Stockfish" vs. "Mestre").
- **Modo offline explícito**: sem Ollama, análise do motor continua; coach mostra estado indisponível.
- **Backup/exportação completa** do banco local (JSON/SQLite) para portabilidade.
- **Acessibilidade do tabuleiro**: navegação por teclado e anúncio de lances via ARIA.

## 8. Arquitetura preliminar

```
apps/web (React 19 + Vite + Tailwind 4)
  ├── tabuleiro (react-chessboard) + regras de apresentação (chess.js)
  ├── páginas: Início, Jogar, Histórico, Configurações (Fase 1)
  └── cliente HTTP → /api

apps/server (Fastify 5 + TypeScript)
  ├── rotas REST (partidas, lances, PGN, motor)
  ├── serviços de jogo (replay/validação com chess.js)
  ├── engine/stockfish.ts (UCI, fila, timeout, níveis)
  ├── db (node:sqlite): games, moves, futuras análises
  └── pipeline de análise (Fase 2) → Ollama (Fase 3)

engines/stockfish/  binário oficial + licença GPL
data/               chesscoach.db (WAL)
docs/               arquitetura, fases, integrações
```

**Fluxo de um lance (Fase 1):** UI valida localmente → `POST /api/games/:id/moves` → servidor revalida por replay → persiste → responde estado. **Fase 2:** Stockfish avalia antes/depois, classifica e grava. **Fase 3:** pacote de fatos → Ollama → JSON validado → cache → UI.

## 9. Organização dos agentes

O ambiente dispõe de subagentes. As funções serão exercidas assim, sem simular agentes inexistentes:

| Papel | Execução |
|---|---|
| Orquestrador/arquiteto | Agente principal (esta sessão) |
| Especialista em xadrez | Agente principal + testes perft/posições de referência |
| Stockfish/UCI | Agente principal + testes de integração |
| Ollama/IA | Agente principal na Fase 3 + subagente de QA de prompts |
| Frontend/UX | Agente principal + auditoria visual |
| Backend/dados | Agente principal + testes de API |
| QA/auditoria | Subagente independente ao fim de cada fase |

## 10. Plano de execução

| Fase | Entrega | Critério de conclusão |
|---|---|---|
| 0 | Este relatório + arquitetura + ambiente | Documento compreendido e arquitetura proposta ✅ |
| 1 | Tabuleiro, regras, vs. Stockfish, PGN/FEN, histórico | Jogo funcional, regras corretas, testes verdes |
| 2 | Análise Stockfish, classificação, barra/gráfico | Análise verificável e reproduzível |
| 3 | Coach Ollama, fatos, JSON validado, cache, fallback | Explicações corretas e contextualizadas |
| 4 | Táticas, estratégia, aberturas, finais, repetição | Aprendizagem utilizável |
| 5 | Estatísticas, relatórios, radar, evolução | Dados reais e consistentes |
| 6 | Design, responsividade, acessibilidade, temas | Interface refinada |
| 7 | Auditoria, testes completos, documentação, entrega | Produto executável e auditado |

## 11. Critérios de validação da Fase 1

- Perft: posição inicial profundidade 3 = 8.902; Kiwipete profundidade 2 = 2.039.
- Roque, en passant, promoção, xeque-mate, afogamento, repetição e 50 lances verificados por testes.
- PGN: importar → exportar → reimportar preserva lances e resultado.
- API: criação de partida, lance legal, lance ilegal rejeitado, persistência e listagem.
- Motor: resposta `bestmove` legal para posição inicial em nível configurado; timeout não derruba o servidor.
- UI: partida completa jogável (brancas e pretas), promoção, fim de jogo, histórico e PGN.
- `npm run typecheck`, `npm test` e `npm run build` verdes.

## 12. Riscos conhecidos

1. **Força dos níveis baixos**: `Skill Level` não garante Elo; calibration é experimental e será documentada, não inventada.
2. **Latência do Ollama** em CPU (Ryzen 5700U): modelo 7B pode levar segundos por lance; cache e fila são obrigatórios.
3. **`node:sqlite` experimental**: se houver instabilidade, migrar para `better-sqlite3` mantendo a camada de acesso.
4. **GPL do Stockfish**: distribuição exige cumprimento da licença; o projeto será local-first e a documentação incluirá a licença.
5. **Alucinação do LLM**: mitigada por pacote de fatos fechado + validação de lances + fallback.
