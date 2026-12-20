import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type ChatConversationDetail,
  type ChatConversationSummary,
  type Game,
} from '../../lib/api';

type Notice = { type: 'error' | 'info'; text: string } | null;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR');
}

function gameLabel(game: Game): string {
  const result = game.result ?? 'em andamento';
  const mode = game.mode === 'imported' ? 'importada' : `nível ${game.engine_level ?? '?'}`;
  return `${game.white_name} x ${game.black_name} · ${result} · ${mode} · ${formatWhen(game.created_at)}`;
}

export function CoachChatPage() {
  const [conversations, setConversations] = useState<ChatConversationSummary[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChatConversationDetail | null>(null);
  const [selectedGameId, setSelectedGameId] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [loading, setLoading] = useState(true);
  const endRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadConversations = useCallback(async () => {
    const list = await api.chatConversations();
    setConversations(list);
    return list;
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setPendingText(null);
    setStreamingText('');
    setNotice(null);
    try {
      setDetail(await api.getChatConversation(id));
    } catch (error) {
      setNotice({ type: 'error', text: messageOf(error) });
      setDetail(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [list, recentGames] = await Promise.all([api.chatConversations(), api.listGames(20)]);
        if (cancelled) return;
        setConversations(list);
        setGames(recentGames);
        const first = list[0];
        if (first) await openConversation(first.id);
      } catch (error) {
        if (!cancelled) setNotice({ type: 'error', text: messageOf(error) });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openConversation]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [detail, pendingText, streamingText]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const startConversation = async () => {
    if (starting) return;
    setStarting(true);
    setNotice(null);
    try {
      const created = await api.createChatConversation({
        ...(selectedGameId ? { gameId: selectedGameId } : {}),
      });
      await loadConversations();
      setActiveId(created.id);
      setDetail(created);
      setPendingText(null);
    } catch (error) {
      setNotice({ type: 'error', text: messageOf(error) });
    } finally {
      setStarting(false);
    }
  };

  const send = async () => {
    const content = input.trim();
    if (!content || sending) return;
    if (!activeId) {
      setNotice({ type: 'info', text: 'Comece uma nova conversa antes de enviar a mensagem.' });
      return;
    }
    setSending(true);
    setNotice(null);
    setPendingText(content);
    setStreamingText('');
    setInput('');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const updated = await api.sendChatMessageStream(
        activeId,
        content,
        (delta) => setStreamingText((current) => current + delta),
        controller.signal,
      );
      setDetail(updated);
      setPendingText(null);
      setStreamingText('');
      await loadConversations();
    } catch (error) {
      const aborted = controller.signal.aborted || (error instanceof ApiError && error.status === 408);
      setPendingText(null);
      setStreamingText('');
      setInput(content);
      setNotice(
        aborted
          ? { type: 'info', text: 'Resposta cancelada. A mensagem voltou para o campo.' }
          : { type: 'error', text: messageOf(error) },
      );
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  const removeConversation = async (id: string) => {
    if (!window.confirm('Excluir esta conversa e todas as mensagens?')) return;
    setNotice(null);
    try {
      await api.deleteChatConversation(id);
      const list = await loadConversations();
      if (activeId === id) {
        setDetail(null);
        setActiveId(null);
        setPendingText(null);
        const next = list[0];
        if (next) await openConversation(next.id);
      }
    } catch (error) {
      setNotice({ type: 'error', text: messageOf(error) });
    }
  };

  const attachedGame = detail?.gameId ? games.find((game) => game.id === detail.gameId) : undefined;

  return (
    <div className="space-y-6">
      <header className="animate-rise">
        <p className="eyebrow">Treinador</p>
        <h1 className="display mt-1 text-3xl text-sand-50 sm:text-4xl">Conversar com o treinador</h1>
        <p className="mt-2 max-w-2xl text-sm text-sage-300">
          Pergunte sobre uma partida sua. O treinador local recebe os lances e a última análise do
          Stockfish da partida anexada e responde em português. As respostas são geradas pelo Ollama
          no seu computador e podem levar até cerca de um minuto.
        </p>
      </header>

      {notice && (
        <div
          className={`rounded-xl border p-3 text-sm ${
            notice.type === 'error'
              ? 'border-rust-500/40 bg-rust-500/10 text-rust-400'
              : 'border-amber-500/35 bg-amber-500/[0.07] text-amber-300'
          }`}
          role={notice.type === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start">
        <aside className="space-y-4 animate-rise">
          <div className="card p-4">
            <p className="eyebrow">Nova conversa</p>
            <label htmlFor="chat-game" className="mt-2 block text-xs text-sage-400">
              Anexar uma partida (opcional)
            </label>
            <select
              id="chat-game"
              className="field mt-1 w-full"
              value={selectedGameId}
              onChange={(event) => setSelectedGameId(event.target.value)}
              disabled={starting}
            >
              <option value="">Sem partida (só conceitos gerais)</option>
              {games.map((game) => (
                <option key={game.id} value={game.id}>
                  {gameLabel(game)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary mt-3 w-full"
              onClick={() => void startConversation()}
              disabled={starting}
            >
              {starting ? 'Criando…' : 'Começar conversa'}
            </button>
            <p className="mt-2 text-[11px] leading-relaxed text-sage-500">
              Partidas com análise concluída permitem perguntas sobre erros e melhores lances delas.
            </p>
          </div>

          <div className="card p-4">
            <p className="eyebrow">Conversas</p>
            {loading ? (
              <p className="mt-2 text-xs text-sage-400">Carregando…</p>
            ) : conversations.length === 0 ? (
              <p className="mt-2 text-xs text-sage-400">
                Nenhuma conversa ainda. Escolha uma partida (ou nenhuma) e comece acima.
              </p>
            ) : (
              <ul className="mt-2 space-y-1">
                {conversations.map((conversation) => (
                  <li key={conversation.id} className="flex items-start gap-1">
                    <button
                      type="button"
                      className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                        conversation.id === activeId
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'text-sage-300 hover:bg-ink-800/60 hover:text-sand-100'
                      }`}
                      onClick={() => void openConversation(conversation.id)}
                    >
                      <span className="block truncate font-semibold">{conversation.title}</span>
                      <span className="block text-[10px] text-sage-500">
                        {conversation.messageCount} {conversation.messageCount === 1 ? 'mensagem' : 'mensagens'}
                        {conversation.gameId ? ' · com partida' : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="rounded-lg px-1.5 py-1 text-[10px] text-sage-500 hover:text-rust-400"
                      aria-label={`Excluir conversa ${conversation.title}`}
                      onClick={() => void removeConversation(conversation.id)}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <section className="card flex min-h-[420px] flex-col p-4 animate-rise sm:p-5" aria-label="Conversa">
          {!detail ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <p className="display text-xl text-sand-50">Nenhuma conversa aberta</p>
              <p className="max-w-sm text-sm text-sage-400">
                Comece uma nova conversa ao lado. Sem partida anexada, o treinador responde só
                conceitos gerais e avisa que não tem dados do Stockfish para avaliar posições.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ink-800 pb-3">
                <div className="min-w-0">
                  <h2 className="display truncate text-xl text-sand-50">{detail.title}</h2>
                  <p className="mt-1 text-xs text-sage-400">
                    {detail.gameId
                      ? attachedGame
                        ? `Partida: ${attachedGame.white_name} x ${attachedGame.black_name} (${attachedGame.result ?? 'em andamento'})`
                        : 'Partida anexada'
                      : 'Sem partida anexada'}
                    {detail.model ? ` · modelo ${detail.model}` : ''}
                  </p>
                </div>
                {detail.gameId && (
                  <a href={`/analysis/${detail.gameId}`} className="btn btn-ghost !px-3 !py-1.5 text-xs">
                    Abrir análise
                  </a>
                )}
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto py-4" aria-live="polite">
                {detail.messages.length === 0 && !pendingText && (
                  <p className="text-sm text-sage-400">
                    Envie a primeira pergunta. Exemplos: "Onde eu errei nesta partida?", "O que foi o
                    lance 12?", "Como treino aberturas?".
                  </p>
                )}
                {detail.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      message.role === 'user'
                        ? 'ml-auto border border-amber-500/25 bg-amber-500/10 text-sand-100'
                        : 'border border-ink-700 bg-ink-900/70 text-sage-100'
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-sage-500">
                      {message.role === 'user' ? 'Você' : 'Treinador'}
                    </p>
                    {message.content}
                  </div>
                ))}
                {pendingText && (
                  <>
                    <div className="ml-auto max-w-[92%] rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-sand-100">
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-sage-500">
                        Você
                      </p>
                      {pendingText}
                    </div>
                    <div className="max-w-[92%] rounded-2xl border border-ink-700 bg-ink-900/70 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-sage-100">
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-sage-500">
                        Treinador
                      </p>
                      {streamingText ? (
                        <>
                          {streamingText}
                          <span className="ml-0.5 inline-block animate-pulse text-amber-400" aria-hidden="true">
                            ▍
                          </span>
                        </>
                      ) : (
                        <span className="text-sage-400">
                          Treinador pensando… (a resposta aparece em streaming; o Ollama local pode
                          levar até ~1 min)
                        </span>
                      )}
                    </div>
                  </>
                )}
                <div ref={endRef} />
              </div>

              <form
                className="border-t border-ink-800 pt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
              >
                <label htmlFor="chat-input" className="sr-only">
                  Mensagem para o treinador
                </label>
                <div className="flex items-end gap-2">
                  <textarea
                    id="chat-input"
                    className="field min-h-[44px] flex-1 resize-y"
                    rows={2}
                    maxLength={2000}
                    placeholder="Escreva sua pergunta…"
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void send();
                      }
                    }}
                    disabled={sending}
                  />
                  {sending ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => abortRef.current?.abort()}
                    >
                      Parar
                    </button>
                  ) : (
                    <button type="submit" className="btn btn-primary" disabled={input.trim().length === 0}>
                      Enviar
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-sage-500">
                  Enter envia · Shift+Enter quebra linha · resposta em streaming · {input.length}/2000
                </p>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
