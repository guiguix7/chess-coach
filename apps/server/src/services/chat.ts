import { randomUUID } from 'node:crypto';
import { chatWithOllama, streamChatWithOllama, getOllamaStatus } from '../ai/ollama.js';
import { MOVE_CLASS_LABELS_PT } from '../analysis/metrics.js';
import { buildChatSystemPrompt } from '../coach/chatPrompt.js';
import type { Db } from '../db.js';
import { ENGINE_LEVELS } from '../engine/stockfish.js';
import { AppError } from '../errors.js';
import type { AnalysisReport } from './analysis.js';
import { getGame } from './games.js';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  createdAt: string;
}

export interface ChatConversationSummary {
  id: string;
  title: string;
  gameId: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ChatConversationDetail extends ChatConversationSummary {
  messages: ChatMessage[];
}

interface ConversationRow {
  id: string;
  title: string;
  game_id: string | null;
  model: string | null;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  created_at: string;
}

const DEFAULT_TITLE = 'Nova conversa';
const MAX_HISTORY_MESSAGES = 16;

function nowIso(): string {
  return new Date().toISOString();
}

function getRow(db: Db, id: string): ConversationRow | undefined {
  return db.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(id) as unknown as
    | ConversationRow
    | undefined;
}

export function listConversations(db: Db): ChatConversationSummary[] {
  const rows = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM chat_conversations c
       ORDER BY c.updated_at DESC, c.rowid DESC`,
    )
    .all() as unknown as ConversationRow[];
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    gameId: row.game_id,
    model: row.model,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: Number(row.message_count ?? 0),
  }));
}

export function getConversation(db: Db, id: string): ChatConversationDetail {
  const row = getRow(db, id);
  if (!row) throw new AppError(404, 'Conversa não encontrada.');
  const messages = db
    .prepare(
      'SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC',
    )
    .all(id) as unknown as MessageRow[];
  return {
    id: row.id,
    title: row.title,
    gameId: row.game_id,
    model: row.model,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: messages.length,
    messages: messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      model: message.model,
      createdAt: message.created_at,
    })),
  };
}

export function createConversation(
  db: Db,
  input: { title?: string | null; gameId?: string | null } = {},
): ChatConversationDetail {
  const gameId = input.gameId?.trim() || null;
  if (gameId && !getGame(db, gameId)) {
    throw new AppError(404, 'Partida não encontrada para anexar à conversa.');
  }
  const rawTitle = input.title?.trim();
  if (rawTitle && rawTitle.length > 80) {
    throw new AppError(400, 'Título longo demais (máximo 80 caracteres).');
  }
  const title = rawTitle || DEFAULT_TITLE;
  const id = randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO chat_conversations (id, title, game_id, model, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?)`,
  ).run(id, title, gameId, now, now);
  return getConversation(db, id);
}

export function deleteConversation(db: Db, id: string): void {
  const result = db.prepare('DELETE FROM chat_conversations WHERE id = ?').run(id);
  if (Number(result.changes) === 0) throw new AppError(404, 'Conversa não encontrada.');
}

/** Monta o CONTEXTO textual a partir da partida e da última análise concluída. */
export function buildChatContext(db: Db, gameId: string | null): string {
  if (!gameId) {
    return 'Nenhuma partida anexada. Não há dados do Stockfish desta sessão; responda apenas conceitos gerais de xadrez e estudo, sem avaliar posições específicas.';
  }
  const detail = getGame(db, gameId);
  if (!detail) return 'A partida anexada não existe mais. Peça ao jogador para anexar outra partida.';
  const game = detail.game;
  const level = ENGINE_LEVELS.find((item) => item.elo === game.engine_level);
  const lines: string[] = [
    `partida_id: ${game.id}`,
    `jogador_controla: ${game.player_color === 'w' ? 'brancas' : 'pretas'}`,
    `adversario: ${level ? `${level.label} (referência ${level.elo}, ${level.calibrated ? 'força calibrada' : 'força aproximada'})` : 'não informado'}`,
    `resultado: ${game.result ?? 'em andamento'}${game.result_reason ? ` (${game.result_reason})` : ''}`,
    `total_de_lances: ${detail.moves.length}`,
  ];
  if (detail.moves.length > 0) {
    const movesText = detail.moves
      .map((move, index) => `${index % 2 === 0 ? `${Math.floor(index / 2) + 1}. ` : ''}${move.san}`)
      .join(' ');
    lines.push(`lances_da_partida: ${movesText.slice(0, 2200)}`);
  } else {
    lines.push('lances_da_partida: nenhum lance registrado.');
  }

  const analysisRow = db
    .prepare(
      "SELECT result_json FROM analyses WHERE game_id = ? AND status = 'done' AND result_json IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    .get(gameId) as unknown as { result_json: string } | undefined;
  if (!analysisRow) {
    lines.push(
      'analise_mais_recente: nenhuma análise concluída. Não há avaliações, melhores lances nem erros classificados desta partida; oriente o jogador a rodar a análise para obter esses dados.',
    );
    return lines.join('\n');
  }
  let report: AnalysisReport;
  try {
    report = JSON.parse(analysisRow.result_json) as AnalysisReport;
  } catch {
    lines.push('analise_mais_recente: relatório ilegível.');
    return lines.join('\n');
  }
  const summary = game.player_color === 'w' ? report.summary.white : report.summary.black;
  const counts = summary.counts;
  lines.push(
    `analise_mais_recente: precisão do jogador ${summary.accuracy} de 100 em ${summary.moves} lances; ` +
      `perda média ${summary.averageCpLoss} centipawns; melhores lances ${summary.bestMoves}; ` +
      `imprecisões ${counts.inaccuracy}; erros ${counts.mistake}; erros graves ${counts.blunder}; erros decisivos ${counts['decisive-blunder']}.`,
  );
  const critical = report.summary.criticalMoments
    .filter((moment) => moment.side === game.player_color)
    .slice(0, 5)
    .map(
      (moment) =>
        `${moment.moveNumber}${moment.side === 'w' ? '.' : '…'} ${moment.san} ` +
        `(${MOVE_CLASS_LABELS_PT[moment.classification]}, perda ${moment.centipawnLoss} cp, melhor lance ${moment.bestSan}, fase ${moment.phase})`,
    );
  lines.push(
    `momentos_criticos_do_jogador: ${critical.length > 0 ? critical.join(' | ') : 'nenhum erro relevante listado'}.`,
  );
  return lines.join('\n');
}

interface ChatTurn {
  conversationId: string;
  conversation: ConversationRow;
  model: string;
  content: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  system: string;
  userId: string;
}

async function prepareChatTurn(db: Db, conversationId: string, rawContent: string): Promise<ChatTurn> {
  const content = rawContent.trim();
  if (content.length === 0) throw new AppError(400, 'Escreva uma mensagem antes de enviar.');
  if (content.length > 2000) throw new AppError(400, 'Mensagem longa demais (máximo 2000 caracteres).');

  const conversation = getRow(db, conversationId);
  if (!conversation) throw new AppError(404, 'Conversa não encontrada.');

  const status = await getOllamaStatus();
  if (!status.available) {
    throw new AppError(
      503,
      `Coach indisponível, tentando de novo. ${status.error ?? 'O serviço de IA local (Ollama) está indisponível.'}`,
    );
  }
  if (!status.selectedModel) {
    throw new AppError(
      503,
      `Coach indisponível, tentando de novo. ${status.error ?? 'Nenhum modelo de IA instalado no Ollama.'}`,
    );
  }
  const model = status.selectedModel;

  const previous = db
    .prepare(
      'SELECT role, content FROM chat_messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC',
    )
    .all(conversationId) as unknown as { role: 'user' | 'assistant'; content: string }[];
  const history = previous.slice(-MAX_HISTORY_MESSAGES).map((message) => ({
    role: message.role,
    content: message.content,
  }));
  const system = buildChatSystemPrompt(buildChatContext(db, conversation.game_id));
  const userId = randomUUID();
  db.prepare(
    `INSERT INTO chat_messages (id, conversation_id, role, content, model, created_at)
     VALUES (?, ?, 'user', ?, NULL, ?)`,
  ).run(userId, conversationId, content, nowIso());
  return { conversationId, conversation, model, content, history, system, userId };
}

function rollbackUserMessage(db: Db, turn: ChatTurn): void {
  db.prepare('DELETE FROM chat_messages WHERE id = ?').run(turn.userId);
}

function persistAssistantReply(db: Db, turn: ChatTurn, rawReply: string): ChatConversationDetail {
  const reply = rawReply.trim().slice(0, 8000);
  if (!reply) throw new AppError(502, 'O Ollama retornou uma resposta vazia.');
  const assistantId = randomUUID();
  const assistantAt = nowIso();
  const title =
    turn.conversation.title === DEFAULT_TITLE
      ? turn.content.replace(/\s+/g, ' ').slice(0, 60)
      : turn.conversation.title;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO chat_messages (id, conversation_id, role, content, model, created_at)
       VALUES (?, ?, 'assistant', ?, ?, ?)`,
    ).run(assistantId, turn.conversationId, reply, turn.model, assistantAt);
    db.prepare(
      'UPDATE chat_conversations SET title = ?, model = ?, updated_at = ? WHERE id = ?',
    ).run(title, turn.model, assistantAt, turn.conversationId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return getConversation(db, turn.conversationId);
}

export async function sendChatMessage(
  db: Db,
  conversationId: string,
  rawContent: string,
  options: { signal?: AbortSignal } = {},
): Promise<ChatConversationDetail> {
  const turn = await prepareChatTurn(db, conversationId, rawContent);
  try {
    const response = await chatWithOllama({
      model: turn.model,
      system: turn.system,
      user: turn.content,
      history: turn.history,
      temperature: 0.4,
      maxTokens: 600,
      signal: options.signal,
    });
    return persistAssistantReply(db, turn, response.content);
  } catch (error) {
    // Falhou (Ollama fora do ar, timeout, cancelamento): remove a mensagem do usuário
    // para que ela possa ser reenviada sem duplicar o histórico.
    rollbackUserMessage(db, turn);
    throw error;
  }
}

export async function streamChatMessage(
  db: Db,
  conversationId: string,
  rawContent: string,
  options: { signal?: AbortSignal; onReady?: () => void; onDelta: (delta: string) => void },
): Promise<ChatConversationDetail> {
  const turn = await prepareChatTurn(db, conversationId, rawContent);
  try {
    options.onReady?.();
    const response = await streamChatWithOllama({
      model: turn.model,
      system: turn.system,
      user: turn.content,
      history: turn.history,
      temperature: 0.4,
      maxTokens: 600,
      signal: options.signal,
      onDelta: options.onDelta,
    });
    return persistAssistantReply(db, turn, response.content);
  } catch (error) {
    rollbackUserMessage(db, turn);
    throw error;
  }
}
