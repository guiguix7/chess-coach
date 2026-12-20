import { AppError } from '../errors.js';

/**
 * Integração local com o Ollama (API HTTP em /api/tags e /api/chat).
 * As variáveis de ambiente são lidas a cada chamada para permitir
 * configuração e testes sem reiniciar o processo do servidor.
 */

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  family: string | null;
  parameterSize: string | null;
  quantization: string | null;
}

export interface OllamaStatus {
  available: boolean;
  url: string;
  configuredModel: string | null;
  selectedModel: string | null;
  models: OllamaModelInfo[];
  error: string | null;
}

interface TagsResponse {
  models?: Array<{
    name?: string;
    model?: string;
    size?: number;
    details?: {
      family?: string;
      parameter_size?: string;
      quantization_level?: string;
    };
  }>;
}

export function ollamaUrl(): string {
  return (process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

export function configuredModel(): string | null {
  const value = process.env.OLLAMA_MODEL?.trim();
  return value ? value : null;
}

export function ollamaTimeoutMs(): number {
  const raw = Number(process.env.OLLAMA_TIMEOUT_MS ?? 240000);
  return Number.isFinite(raw) && raw >= 500 ? raw : 240000;
}

/**
 * Preferência por modelos com bom raciocínio e português. A ordem não força
 * download: apenas escolhe entre os modelos já instalados no Ollama.
 */
const MODEL_PREFERENCES: readonly RegExp[] = [
  /^qwen3[:.-]?8b/i,
  /^qwen2\.5[:.-]?(7|14)b/i,
  /^llama3\.[13][:.-]?(8|70)b/i,
  /^gemma3[:.-]?(4|12|27)b/i,
  /^qwen2\.5/i,
  /^llama3/i,
  /^gemma3/i,
];

function mapModels(payload: TagsResponse): OllamaModelInfo[] {
  const models = Array.isArray(payload.models) ? payload.models : [];
  return models
    .map((model) => {
      const name = model.name ?? model.model ?? '';
      return {
        name,
        sizeBytes: typeof model.size === 'number' ? model.size : 0,
        family: model.details?.family ?? null,
        parameterSize: model.details?.parameter_size ?? null,
        quantization: model.details?.quantization_level ?? null,
      };
    })
    .filter((model) => model.name.length > 0);
}

function matchModel(models: OllamaModelInfo[], wanted: string): OllamaModelInfo | undefined {
  return models.find((model) => model.name === wanted || model.name === `${wanted}:latest`);
}

function selectModel(models: OllamaModelInfo[], wanted: string | null): { selected: OllamaModelInfo | null; error: string | null } {
  if (wanted) {
    const found = matchModel(models, wanted);
    if (!found) {
      return {
        selected: null,
        error: `O modelo configurado (${wanted}) não está instalado no Ollama. Instale com: ollama pull ${wanted}`,
      };
    }
    return { selected: found, error: null };
  }
  for (const pattern of MODEL_PREFERENCES) {
    const found = models.find((model) => pattern.test(model.name));
    if (found) return { selected: found, error: null };
  }
  if (models[0]) return { selected: models[0], error: null };
  return {
    selected: null,
    error: 'Nenhum modelo instalado no Ollama. Instale um, por exemplo: ollama pull qwen2.5:7b',
  };
}

export async function listModels(timeoutMs = 3000): Promise<OllamaModelInfo[]> {
  const response = await fetch(`${ollamaUrl()}/api/tags`, {
    method: 'GET',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new AppError(502, `O Ollama respondeu com erro (HTTP ${response.status}).`);
  }
  const payload = (await response.json()) as TagsResponse;
  return mapModels(payload);
}

export async function getOllamaStatus(): Promise<OllamaStatus> {
  const url = ollamaUrl();
  const wanted = configuredModel();
  let models: OllamaModelInfo[];
  try {
    models = await listModels();
  } catch (error) {
    const reason =
      error instanceof AppError
        ? error.message
        : `Não foi possível conectar ao Ollama em ${url}. Verifique se o serviço está em execução (ollama serve).`;
    return {
      available: false,
      url,
      configuredModel: wanted,
      selectedModel: null,
      models: [],
      error: reason,
    };
  }
  const { selected, error } = selectModel(models, wanted);
  return {
    available: true,
    url,
    configuredModel: wanted,
    selectedModel: selected?.name ?? null,
    models,
    error,
  };
}

export interface ChatOptions {
  model: string;
  system: string;
  user: string;
  /** Mensagens anteriores da conversa (opcional), em ordem. */
  history?: { role: 'user' | 'assistant'; content: string }[];
  /** JSON Schema opcional: o Ollama restringe a saída a ele. */
  schema?: object;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string;
  model: string;
  durationMs: number;
}

interface ChatResponse {
  message?: { content?: string };
  error?: string;
}

export async function chatWithOllama(options: ChatOptions): Promise<ChatResult> {
  const timeoutMs = ollamaTimeoutMs();
  const controller = new AbortController();
  const signals: AbortSignal[] = [controller.signal, AbortSignal.timeout(timeoutMs)];
  if (options.signal) signals.push(options.signal);
  const combined = AbortSignal.any(signals);

  const payload = chatPayload(options, false);

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`${ollamaUrl()}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: combined,
    });
  } catch (error) {
    throw mapChatNetworkError(error, options.signal, timeoutMs);
  }

  if (!response.ok) throw await responseError(response, options.model);

  const body = (await response.json()) as ChatResponse;
  const content = body.message?.content;
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new AppError(502, 'O Ollama retornou uma resposta vazia.');
  }
  return { content: content.trim(), model: options.model, durationMs: Date.now() - startedAt };
}

export interface StreamChatOptions extends ChatOptions {
  onDelta: (content: string) => void;
}

interface StreamChunk extends ChatResponse {
  done?: boolean;
}

/** Igual a chatWithOllama, mas com stream:true e callback por token (NDJSON do Ollama). */
export async function streamChatWithOllama(options: StreamChatOptions): Promise<ChatResult> {
  const timeoutMs = ollamaTimeoutMs();
  const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)];
  if (options.signal) signals.push(options.signal);
  const combined = AbortSignal.any(signals);
  const payload = chatPayload(options, true);

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`${ollamaUrl()}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: combined,
    });
  } catch (error) {
    throw mapChatNetworkError(error, options.signal, timeoutMs);
  }
  if (!response.ok) throw await responseError(response, options.model);

  const reader = response.body?.getReader();
  if (!reader) throw new AppError(502, 'O Ollama não retornou corpo para o streaming.');
  const decoder = new TextDecoder();
  let content = '';
  let buffer = '';

  const handleLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;
    let chunk: StreamChunk;
    try {
      chunk = JSON.parse(line) as StreamChunk;
    } catch {
      throw new AppError(502, 'O Ollama retornou um streaming inválido.');
    }
    if (chunk.error) throw new AppError(502, `O Ollama respondeu com erro: ${chunk.error.slice(0, 200)}.`);
    const delta = chunk.message?.content;
    if (typeof delta === 'string' && delta.length > 0) {
      content += delta;
      options.onDelta(delta);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw mapChatNetworkError(error, options.signal, timeoutMs);
  }

  if (content.trim().length === 0) {
    throw new AppError(502, 'O Ollama retornou uma resposta vazia.');
  }
  return { content: content.trim(), model: options.model, durationMs: Date.now() - startedAt };
}

function chatPayload(options: ChatOptions, stream: boolean): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: options.model,
    stream,
    think: false,
    keep_alive: process.env.OLLAMA_KEEP_ALIVE ?? '10m',
    messages: [
      { role: 'system', content: options.system },
      ...(options.history ?? []),
      { role: 'user', content: options.user },
    ],
    options: {
      temperature: options.temperature ?? 0.15,
      top_p: 0.9,
      num_ctx: 4096,
      num_predict: options.maxTokens ?? 420,
    },
  };
  if (options.schema) payload.format = options.schema;
  return payload;
}

function mapChatNetworkError(error: unknown, signal: AbortSignal | undefined, timeoutMs: number): AppError {
  if (signal?.aborted) return new AppError(408, 'Solicitação cancelada.');
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return new AppError(504, `O Ollama demorou mais de ${Math.round(timeoutMs / 1000)}s para responder.`);
  }
  return new AppError(
    503,
    `Não foi possível conectar ao Ollama em ${ollamaUrl()}. Verifique se o serviço está em execução (ollama serve).`,
  );
}

async function responseError(response: Response, model: string): Promise<AppError> {
  let detail = '';
  try {
    const body = (await response.json()) as { error?: string };
    if (typeof body.error === 'string') detail = `: ${body.error.slice(0, 200)}`;
  } catch {
    // corpo não-JSON
  }
  if (response.status === 404) {
    return new AppError(503, `O modelo ${model} não foi encontrado no Ollama.`);
  }
  return new AppError(502, `O Ollama respondeu com erro (HTTP ${response.status})${detail}.`);
}

/** Extrai JSON de uma resposta do modelo, tolerando cercas de código. */
export function parseJsonContent(content: string): unknown {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // falha abaixo
      }
    }
    throw new AppError(502, 'O modelo retornou uma resposta que não é JSON válido.');
  }
}
