import { describe, expect, it } from 'vitest';
import {
  CoachContractError,
  buildExplanationSchema,
  parseCoachExplanation,
  type CoachExplanation,
} from '../src/coach/contract.js';

function validRaw(overrides: Partial<CoachExplanation> = {}): CoachExplanation {
  return {
    resumoPosicao: 'As brancas estão ligeiramente melhores no centro.',
    classificacao: 'mistake',
    explicacaoLance: 'O lance perde um peão e reduz a vantagem das brancas.',
    melhorAlternativa: { lance: 'd4', justificativa: 'Ocupa o centro e mantém a vantagem.' },
    consequencias: 'As pretas igualam o jogo no centro.',
    conceito: 'controle do centro',
    erroRaciocinio: 'Não verificou a resposta do adversário.',
    perguntaPedagogica: 'Qual lance do adversário explora a casa enfraquecida?',
    sugestaoExercicio: 'Resolva três exercícios de centro de peões.',
    confianca: 'alta',
    ...overrides,
  };
}

const ALLOWED = ['d4', 'Nf3'];

describe('contrato da explicação do treinador', () => {
  it('aceita resposta válida e apara espaços', () => {
    const raw = validRaw();
    raw.resumoPosicao = `  ${raw.resumoPosicao}  `;
    const parsed = parseCoachExplanation(raw, ALLOWED, 'mistake');
    expect(parsed.resumoPosicao).toBe('As brancas estão ligeiramente melhores no centro.');
    expect(parsed.melhorAlternativa.lance).toBe('d4');
  });

  it('gera schema com enums de classificação e lances permitidos', () => {
    const schema = buildExplanationSchema(ALLOWED, 'blunder') as {
      properties: {
        classificacao: { enum: string[] };
        melhorAlternativa: { properties: { lance: { enum: string[] } } };
      };
      required: string[];
    };
    expect(schema.properties.classificacao.enum).toEqual(['blunder']);
    expect(schema.properties.melhorAlternativa.properties.lance.enum).toEqual(ALLOWED);
    expect(schema.required).toContain('erroRaciocinio');
    expect(schema.required).toContain('perguntaPedagogica');
  });

  it('rejeita tipo inválido, campos extras e campos ausentes', () => {
    expect(() => parseCoachExplanation(null, ALLOWED, 'mistake')).toThrow(CoachContractError);
    expect(() => parseCoachExplanation([], ALLOWED, 'mistake')).toThrow(CoachContractError);
    expect(() =>
      parseCoachExplanation({ ...validRaw(), extra: 'x' }, ALLOWED, 'mistake'),
    ).toThrow(/desconhecido/i);
    const { resumoPosicao: _omit, ...missing } = validRaw();
    expect(() => parseCoachExplanation(missing, ALLOWED, 'mistake')).toThrow(CoachContractError);
  });

  it('rejeita classificação divergente do Stockfish', () => {
    expect(() => parseCoachExplanation(validRaw({ classificacao: 'best' }), ALLOWED, 'mistake')).toThrow(
      /difere/i,
    );
  });

  it('rejeita lance inventado fora dos lances permitidos', () => {
    expect(() =>
      parseCoachExplanation(
        validRaw({ melhorAlternativa: { lance: 'Qh5', justificativa: 'Ameaça o peão.' } }),
        ALLOWED,
        'mistake',
      ),
    ).toThrow(/não está entre/i);
    expect(() =>
      parseCoachExplanation(
        validRaw({ melhorAlternativa: { lance: 'Qh5', justificativa: 'Ameaça o peão.' } }),
        [],
        'mistake',
      ),
    ).toThrow(CoachContractError);
  });

  it('rejeita textos vazios, longos demais e confiança inválida', () => {
    expect(() => parseCoachExplanation(validRaw({ resumoPosicao: '   ' }), ALLOWED, 'mistake')).toThrow(
      /vazio/i,
    );
    expect(() =>
      parseCoachExplanation(validRaw({ explicacaoLance: 'x'.repeat(1300) }), ALLOWED, 'mistake'),
    ).toThrow(/excede/i);
    expect(() =>
      parseCoachExplanation({ ...validRaw(), confianca: 'total' }, ALLOWED, 'mistake'),
    ).toThrow(CoachContractError);
  });

  it('rejeita campos extras dentro de melhorAlternativa', () => {
    const raw = validRaw();
    const alternative = { ...raw.melhorAlternativa, eval: '+0.5' };
    expect(() =>
      parseCoachExplanation({ ...raw, melhorAlternativa: alternative }, ALLOWED, 'mistake'),
    ).toThrow(/desconhecido/i);
  });

  it('exige "Nenhum erro relevante." apenas para a classe best', () => {
    expect(() =>
      parseCoachExplanation(validRaw({ erroRaciocinio: 'Nenhum erro relevante.' }), ALLOWED, 'mistake'),
    ).toThrow(/não pode afirmar/i);
    expect(() =>
      parseCoachExplanation(
        validRaw({ classificacao: 'best', erroRaciocinio: 'Não verificou a resposta.' }),
        ALLOWED,
        'best',
      ),
    ).toThrow(/exatamente/i);
    const best = parseCoachExplanation(
      validRaw({ classificacao: 'best', erroRaciocinio: 'Nenhum erro relevante.' }),
      ALLOWED,
      'best',
    );
    expect(best.erroRaciocinio).toBe('Nenhum erro relevante.');
  });

  it('valida todo lance citado no texto contra os lances verificados nos fatos', () => {
    const citable = ['Nf3', 'd4', 'e5', 'O-O'];
    const valid = parseCoachExplanation(
      validRaw({ explicacaoLance: 'Nf3 e d4 disputam o centro; após O-O o plano é e5.' }),
      ALLOWED,
      'mistake',
      citable,
    );
    expect(valid.explicacaoLance).toContain('Nf3');

    expect(() =>
      parseCoachExplanation(
        validRaw({ explicacaoLance: 'O lance Qh5 ameaça o peão de e5.' }),
        ALLOWED,
        'mistake',
        citable,
      ),
    ).toThrow(/Qh5/);
    expect(() =>
      parseCoachExplanation(
        validRaw({ consequencias: 'Depois segue nf6 e as pretas igualam.' }),
        ALLOWED,
        'mistake',
        citable,
      ),
    ).toThrow(/nf6/);
  });
});
