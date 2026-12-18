import {
  MOVE_CLASS_LABELS_PT,
  evalNumberFor,
  resultStage,
  type PositionEval,
  type Side,
} from '../analysis/metrics.js';
import { ENGINE_LEVELS } from '../engine/stockfish.js';
import type { AnalysisReport, MoveAnalysis } from '../services/analysis.js';
import type { GameRow } from '../services/games.js';

export interface ExplanationPrompt {
  system: string;
  user: string;
  allowedLances: string[];
  citableLances: string[];
}

const PHASE_LABELS: Record<MoveAnalysis['phase'], string> = {
  opening: 'abertura',
  middlegame: 'meio-jogo',
  endgame: 'final',
};

const STAGE_LABELS = { win: 'vitória', draw: 'equilíbrio/empate', loss: 'derrota' } as const;

export function formatEvalWhite(value: PositionEval): string {
  if (value.terminal === 'white-mate') return 'xeque-mate já ocorreu: as brancas venceram';
  if (value.terminal === 'black-mate') return 'xeque-mate já ocorreu: as pretas venceram';
  if (value.terminal === 'draw') return 'empate (partida encerrada)';
  if (value.mate !== undefined) {
    return value.mate > 0
      ? `mate em ${value.mate} a favor das brancas (as brancas dão mate)`
      : `mate em ${Math.abs(value.mate)} a favor das pretas (as pretas dão mate)`;
  }
  const cp = value.cp ?? 0;
  const sign = cp > 0 ? '+' : cp < 0 ? '-' : '';
  const pawns = (Math.abs(cp) / 100).toFixed(2).replace('.', ',');
  return `${sign}${pawns} peões para as brancas`;
}

function sideLabel(side: Side): string {
  return side === 'w' ? 'brancas' : 'pretas';
}

function experienceForLevel(elo: number | null): string {
  if (elo === null) return 'desconhecida';
  if (elo <= 1200) return 'iniciante';
  if (elo <= 1800) return 'intermediaria';
  return 'avancada';
}

function levelDescription(elo: number | null): string {
  if (elo === null) return 'não informado';
  const level = ENGINE_LEVELS.find((item) => item.elo === elo);
  if (!level) return `referência ${elo}`;
  return `${level.label} (${level.calibrated ? 'força calibrada' : 'força aproximada'}, referência ${elo})`;
}

export const COACH_SYSTEM_PROMPT = [
  'Você é o treinador de xadrez do ChessCoach. Ensina em português do Brasil, com rigor técnico, objetividade e didática.',
  'Você recebe no campo do usuário um PACOTE DE FATOS em JSON já calculados pelo Stockfish e atua como redator pedagógico: NÃO recalcule a posição e NÃO invente lances, variantes, avaliações, peças atacadas, ameaças ou táticas que não estejam nos FATOS.',
  'REGRAS DE FIDELIDADE:',
  '- Leia "lance.jogado_por" e "lance.quem_jogou" antes de escrever: nunca atribua o lance à outra cor.',
  '- Leia "fatos_chave" e "lance.avaliacao_antes/depois": não inverta quem está melhor nem quem dá o mate. Se "fatos_chave" disser que o lance permitiu mate da cor adversária, diga exatamente isso.',
  '- Só cite lances presentes em "lances_citaveis_no_texto". Nunca cite um lance fora dessa lista, mesmo que pareça legal.',
  '- "melhorAlternativa.lance" deve ser exatamente um item de "lances_permitidos_em_melhorAlternativa".',
  '- Use somente os temas e marcadores citados em "lance.marcadores"; não invente temas táticos.',
  '- Adapte a linguagem à "contexto.experiencia_do_jogador": iniciante (simples, sem jargão), intermediaria (conceitos táticos e posicionais), avancada (planos e nuances).',
  '- Seja exigente sem humilhar; não faça elogios vazios. Se o lance foi bom, explique o mérito técnico; se foi erro, diga com clareza o que foi deixado de aproveitar.',
  'FORMATO: responda somente com JSON válido no schema fornecido, todo em português do Brasil (inclusive o campo conceito), sem markdown, listas, emojis, tabelas ou cercas de código.',
  'CAMPOS E LIMITES:',
  '- resumoPosicao: até 2 frases sobre o quadro antes do lance (quem estava melhor e fase/tipo de posição).',
  '- classificacao: copie exatamente "lance.classificacao.codigo".',
  '- explicacaoLance: até 3 frases: o que o lance fez e por que recebeu essa classificação, citando a avaliação antes e depois; se houve perda, diga o que se perdeu usando somente os FATOS.',
  '- melhorAlternativa.lance: um item de "lances_permitidos_em_melhorAlternativa" (se o lance jogado já é o melhor, use o melhor lance).',
  '- melhorAlternativa.justificativa: até 2 frases sobre por que essa alternativa é melhor (ou por que o lance jogado é bom), citando a linha principal.',
  '- consequencias: até 2 frases sobre o que decorre da posição e do plano, usando "fatos_chave" e a linha principal; não acrescente táticas que não estejam nos FATOS.',
  '- conceito: nome curto em português (até 6 palavras) do conceito enxadrístico aplicado.',
  '- erroRaciocinio: 1 frase sobre o provável erro de raciocínio; siga a regra específica da classificação informada abaixo.',
  '- perguntaPedagogica: 1 pergunta curta que faça o jogador pensar, sem entregar a resposta.',
  '- sugestaoExercicio: 1 tarefa concreta e curta de treino.',
  '- confianca: alta, media ou baixa conforme os FATOS sustentarem a explicação; use media ou baixa se a profundidade for pequena ou a posição for crítica.',
  'Restrições finais: não invente lances, ameaças, peças penduradas, táticas ou números além dos FATOS; seja direto.',
].join('\n');

export function citableLancesFor(move: MoveAnalysis): string[] {
  const lances = [
    move.san,
    move.bestMove.san,
    ...move.bestMove.pvSan,
    ...move.alternatives.flatMap((alt) => [alt.san, ...alt.pvSan]),
  ];
  return Array.from(new Set(lances.filter((san) => san.length > 0)));
}

function outcomeFacts(move: MoveAnalysis): string[] {
  const facts: string[] = [];
  const after = move.evalAfter;
  if (after.mate !== undefined) {
    const matingSide: Side = after.mate > 0 ? 'w' : 'b';
    const count = Math.abs(after.mate);
    if (matingSide !== move.side) {
      facts.push(
        `Portanto, o lance das ${sideLabel(move.side)} permitiu que as ${sideLabel(matingSide)} dessem mate em ${count}.`,
      );
    } else {
      facts.push(`As ${sideLabel(matingSide)} têm mate em ${count}.`);
    }
  } else if (after.terminal === 'white-mate') {
    facts.push('A partida terminou com vitória das brancas por xeque-mate.');
  } else if (after.terminal === 'black-mate') {
    facts.push('A partida terminou com vitória das pretas por xeque-mate.');
  } else if (after.terminal === 'draw') {
    facts.push('A partida terminou empatada.');
  }
  return facts;
}

export function buildExplanationPrompt(
  move: MoveAnalysis,
  game: GameRow | null,
  report: AnalysisReport,
): ExplanationPrompt {
  const allowedLances = Array.from(
    new Set([move.bestMove.san, ...move.alternatives.map((alt) => alt.san)]),
  );
  const citableLances = citableLancesFor(move);
  const playedByPlayer = game ? move.side === game.player_color : null;
  const mover = sideLabel(move.side);
  const beforeMover = evalNumberFor(move.evalBefore, move.side);
  const afterMover = evalNumberFor(move.evalAfter, move.side);
  const tags: string[] = [];
  if (move.tags.capture) tags.push('captura');
  if (move.tags.check) tags.push('xeque');
  if (move.tags.castling) tags.push('roque');
  if (move.tags.promotion) tags.push('promoção');
  if (move.tags.checkmate) tags.push('xeque-mate');

  const classification = {
    codigo: move.classification,
    rotulo: MOVE_CLASS_LABELS_PT[move.classification],
  };
  const evalu = (value: PositionEval, forMover: number) => ({
    texto_para_as_brancas: formatEvalWhite(value),
    para_quem_jogou: STAGE_LABELS[resultStage(forMover)],
  });

  const fatosChave: string[] = [
    `${move.san} foi jogado pelas ${mover}${playedByPlayer === null ? '' : playedByPlayer ? ' (lance do jogador)' : ' (lance do adversário)'}.`,
    `Antes do lance: ${formatEvalWhite(move.evalBefore)} (${STAGE_LABELS[resultStage(beforeMover)]} para quem jogou).`,
    `Depois do lance: ${formatEvalWhite(move.evalAfter)} (${STAGE_LABELS[resultStage(afterMover)]} para quem jogou).`,
    ...outcomeFacts(move),
  ];
  if (move.classification === 'best') {
    fatosChave.push(`O Stockfish considera ${move.san} o melhor lance da posição.`);
  } else {
    fatosChave.push(
      `O Stockfish classifica o lance como ${classification.rotulo} (${move.classification}), com perda de ${move.centipawnLoss} centipawns para quem jogou e precisão de ${move.accuracy} de 100.`,
    );
  }
  fatosChave.push(
    `Melhor lance verificado pelo Stockfish: ${move.bestMove.san} (avaliação ${formatEvalWhite(move.bestMove.evalWhite)}); linha principal: ${move.bestMove.pvSan.join(' ')}.`,
  );
  if (move.alternatives.length > 0) {
    fatosChave.push(
      `Alternativas verificadas: ${move.alternatives
        .map(
          (alt) =>
            `${alt.san} (avaliação ${formatEvalWhite(alt.evalWhite)}; linha: ${alt.pvSan.join(' ')})`,
        )
        .join(' | ')}.`,
    );
  }

  const facts = {
    contexto: {
      jogador_controla: sideLabel(game?.player_color ?? 'w'),
      experiencia_do_jogador: experienceForLevel(game?.engine_level ?? null),
      adversario: levelDescription(game?.engine_level ?? null),
      resultado_registrado: game?.result ?? 'em andamento',
      motivo_do_resultado: game?.result_reason ?? null,
    },
    motor: {
      nome: report.engine,
      profundidade_maxima: report.params.depth,
      tempo_por_posicao_ms: report.params.movetimeMs,
      multipv: report.params.multipv,
    },
    lance: {
      numero: move.moveNumber,
      ply: move.ply,
      jogado_por: mover,
      quem_jogou:
        playedByPlayer === null ? 'desconhecido' : playedByPlayer ? 'jogador' : 'adversario',
      fase: PHASE_LABELS[move.phase],
      san: move.san,
      uci: move.uci,
      fen_antes: move.fenBefore,
      fen_depois: move.fenAfter,
      avaliacao_antes: evalu(move.evalBefore, beforeMover),
      avaliacao_depois: evalu(move.evalAfter, afterMover),
      classificacao: classification,
      perda_em_centipawns: move.centipawnLoss,
      precisao_do_lance_0_a_100: move.accuracy,
      marcadores: tags,
      tempo_gasto_segundos:
        move.timeSpentMs === null ? null : Number((move.timeSpentMs / 1000).toFixed(1)),
    },
    leitura_das_avaliacoes:
      'Avaliações positivas favorecem as brancas; negativas favorecem as pretas. Em "mate em N", a cor citada é a que dá o mate.',
    melhor_lance: {
      san: move.bestMove.san,
      uci: move.bestMove.uci,
      avaliacao: formatEvalWhite(move.bestMove.evalWhite),
      linha_principal: move.bestMove.pvSan,
    },
    alternativas: move.alternatives.map((alt) => ({
      san: alt.san,
      uci: alt.uci,
      avaliacao: formatEvalWhite(alt.evalWhite),
      linha_principal: alt.pvSan,
    })),
    lances_permitidos_em_melhorAlternativa: allowedLances,
    lances_citaveis_no_texto: citableLances,
    fatos_chave: fatosChave,
  };

  const erroRaciocinioRule =
    move.classification === 'best'
      ? '- REGRA DE erroRaciocinio PARA ESTA ANÁLISE: a classificacao é best; escreva exatamente "Nenhum erro relevante." (valor fixo no schema).'
      : '- REGRA DE erroRaciocinio PARA ESTA ANÁLISE: a classificacao NÃO é best; escreva 1 frase concreta sobre o erro de raciocínio que levou ao lance jogado e nunca diga que não houve erro.';

  return {
    system: `${COACH_SYSTEM_PROMPT}\n${erroRaciocinioRule}`,
    user: JSON.stringify(facts),
    allowedLances,
    citableLances,
  };
}
