import type { MoveClass } from '../analysis/metrics.js';

export type CoachConfidence = 'alta' | 'media' | 'baixa';

export interface CoachExplanation {
  resumoPosicao: string;
  classificacao: MoveClass;
  explicacaoLance: string;
  melhorAlternativa: {
    lance: string;
    justificativa: string;
  };
  consequencias: string;
  conceito: string;
  erroRaciocinio: string;
  perguntaPedagogica: string;
  sugestaoExercicio: string;
  confianca: CoachConfidence;
}

export class CoachContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CoachContractError';
  }
}

const TEXT_LIMITS = {
  resumoPosicao: 500,
  explicacaoLance: 1200,
  justificativa: 900,
  consequencias: 900,
  conceito: 300,
  erroRaciocinio: 400,
  perguntaPedagogica: 400,
  sugestaoExercicio: 400,
} as const;

const REQUIRED_KEYS = [
  'resumoPosicao',
  'classificacao',
  'explicacaoLance',
  'melhorAlternativa',
  'consequencias',
  'conceito',
  'erroRaciocinio',
  'perguntaPedagogica',
  'sugestaoExercicio',
  'confianca',
] as const;

export function buildExplanationSchema(allowedLances: string[], classification: MoveClass): object {
  return {
    type: 'object',
    additionalProperties: false,
    required: [...REQUIRED_KEYS],
    properties: {
      resumoPosicao: { type: 'string', minLength: 5, maxLength: TEXT_LIMITS.resumoPosicao },
      classificacao: { type: 'string', enum: [classification] },
      explicacaoLance: { type: 'string', minLength: 10, maxLength: TEXT_LIMITS.explicacaoLance },
      melhorAlternativa: {
        type: 'object',
        additionalProperties: false,
        required: ['lance', 'justificativa'],
        properties: {
          lance: { type: 'string', enum: allowedLances },
          justificativa: { type: 'string', minLength: 10, maxLength: TEXT_LIMITS.justificativa },
        },
      },
      consequencias: { type: 'string', minLength: 5, maxLength: TEXT_LIMITS.consequencias },
      conceito: { type: 'string', minLength: 2, maxLength: TEXT_LIMITS.conceito },
      erroRaciocinio:
        classification === 'best'
          ? { type: 'string', enum: ['Nenhum erro relevante.'] }
          : { type: 'string', minLength: 8, maxLength: TEXT_LIMITS.erroRaciocinio },
      perguntaPedagogica: { type: 'string', minLength: 5, maxLength: TEXT_LIMITS.perguntaPedagogica },
      sugestaoExercicio: { type: 'string', minLength: 5, maxLength: TEXT_LIMITS.sugestaoExercicio },
      confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(
  source: Record<string, unknown>,
  key: keyof typeof TEXT_LIMITS,
  label: string,
): string {
  const value = source[key];
  if (typeof value !== 'string') throw new CoachContractError(`Campo ${label} ausente ou inválido.`);
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new CoachContractError(`Campo ${label} está vazio.`);
  if (trimmed.length > TEXT_LIMITS[key]) {
    throw new CoachContractError(`Campo ${label} excede ${TEXT_LIMITS[key]} caracteres.`);
  }
  return trimmed;
}

/**
 * Valida a resposta do modelo contra o contrato e contra os fatos do Stockfish.
 * Rejeita campos extras, lances inventados, classificação divergente e textos vazios.
 */
export function parseCoachExplanation(
  raw: unknown,
  allowedLances: string[],
  classification: MoveClass,
  citableLances: string[] = allowedLances,
): CoachExplanation {
  if (!isRecord(raw)) throw new CoachContractError('A resposta não é um objeto JSON.');
  for (const key of Object.keys(raw)) {
    if (!(REQUIRED_KEYS as readonly string[]).includes(key)) {
      throw new CoachContractError(`Campo desconhecido na resposta: ${key}.`);
    }
  }

  const resumoPosicao = readText(raw, 'resumoPosicao', 'resumoPosicao');
  if (raw.classificacao !== classification) {
    throw new CoachContractError('A classificação retornada difere da classificação do Stockfish.');
  }
  const explicacaoLance = readText(raw, 'explicacaoLance', 'explicacaoLance');

  if (!isRecord(raw.melhorAlternativa)) {
    throw new CoachContractError('Campo melhorAlternativa ausente ou inválido.');
  }
  const alternativa = raw.melhorAlternativa;
  for (const key of Object.keys(alternativa)) {
    if (key !== 'lance' && key !== 'justificativa') {
      throw new CoachContractError(`Campo desconhecido em melhorAlternativa: ${key}.`);
    }
  }
  if (typeof alternativa.lance !== 'string' || !allowedLances.includes(alternativa.lance)) {
    throw new CoachContractError('O lance sugerido não está entre as opções verificadas pelo Stockfish.');
  }
  const justificativaRaw = alternativa.justificativa;
  if (typeof justificativaRaw !== 'string') {
    throw new CoachContractError('Campo justificativa ausente ou inválido.');
  }
  const justificativa = justificativaRaw.trim();
  if (justificativa.length === 0 || justificativa.length > TEXT_LIMITS.justificativa) {
    throw new CoachContractError('Campo justificativa vazio ou longo demais.');
  }

  const consequencias = readText(raw, 'consequencias', 'consequencias');
  const conceito = readText(raw, 'conceito', 'conceito');
  const erroRaciocinio = readText(raw, 'erroRaciocinio', 'erroRaciocinio');
  if (classification === 'best' && erroRaciocinio !== 'Nenhum erro relevante.') {
    throw new CoachContractError('Para a classe best, erroRaciocinio deve ser exatamente "Nenhum erro relevante.".');
  }
  if (classification !== 'best' && /^nenhum erro relevante\.?$/i.test(erroRaciocinio)) {
    throw new CoachContractError('Lance fora da classe best não pode afirmar que não houve erro relevante.');
  }
  const perguntaPedagogica = readText(raw, 'perguntaPedagogica', 'perguntaPedagogica');
  const sugestaoExercicio = readText(raw, 'sugestaoExercicio', 'sugestaoExercicio');

  if (raw.confianca !== 'alta' && raw.confianca !== 'media' && raw.confianca !== 'baixa') {
    throw new CoachContractError('Campo confianca deve ser alta, media ou baixa.');
  }

  const explanation: CoachExplanation = {
    resumoPosicao,
    classificacao: classification,
    explicacaoLance,
    melhorAlternativa: { lance: alternativa.lance, justificativa },
    consequencias,
    conceito,
    erroRaciocinio,
    perguntaPedagogica,
    sugestaoExercicio,
    confianca: raw.confianca,
  };
  assertCitedLancesKnown(explanation, citableLances);
  return explanation;
}

// Captura notação SAN (peões, peças, capturas, promoções, roque e sufixos de xeque/mate).
const SAN_TOKEN =
  /(?<![A-Za-z0-9])(?:o-o(?:-o)?[+#]?|[kqrbn][a-h]?[1-8]?x?[a-h][1-8](?:=[qrbn])?[+#]?|[a-h](?:x[a-h])?[1-8](?:=[qrbn])?[+#]?)(?![A-Za-z0-9])/gi;

/** Lista todos os tokens SAN citados em um texto (para validações adicionais). */
export function extractSanTokens(text: string): string[] {
  return [...text.matchAll(SAN_TOKEN)].map((match) => match[0]);
}

/** Remove notação SAN antes de checar números que não vieram dos fatos. */
export function removeSanTokens(text: string): string {
  return text.replace(SAN_TOKEN, ' ');
}

/** Todo lance citado no texto precisa existir entre os lances verificados nos FATOS. */
export function assertCitedLancesKnown(
  explanation: CoachExplanation,
  citableLances: string[],
): void {
  const known = new Set(citableLances);
  const texts = [
    explanation.resumoPosicao,
    explanation.explicacaoLance,
    explanation.melhorAlternativa.justificativa,
    explanation.consequencias,
    explanation.conceito,
    explanation.erroRaciocinio,
    explanation.perguntaPedagogica,
    explanation.sugestaoExercicio,
  ];
  for (const text of texts) {
    for (const match of text.matchAll(SAN_TOKEN)) {
      const token = match[0];
      if (!known.has(token)) {
        throw new CoachContractError(
          `Lance citado no texto não está entre os lances verificados nos FATOS: ${token}.`,
        );
      }
    }
  }
}
