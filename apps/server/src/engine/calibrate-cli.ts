/**
 * Calibração prática dos níveis do bot — Stockfish real.
 *
 *   cd apps/server && npx tsx src/engine/calibrate-cli.ts            # decisões na amostra de posições
 *   cd apps/server && npx tsx src/engine/calibrate-cli.ts --match    # partidas entre níveis adjacentes
 *   cd apps/server && npx tsx src/engine/calibrate-cli.ts --match=800,1500
 */
import {
  CALIBRATION_POSITIONS,
  MATCH_OPTIONS,
  calibrateLevels,
  playMatch,
} from './calibration.js';
import { CURATED_PUZZLES } from '../training/content.js';
import { ENGINE_LEVELS, stockfish, type EngineLevel } from './stockfish.js';

async function runPositions(): Promise<void> {
  console.log('Calibração prática dos níveis do bot — decisões em posições');
  console.log(
    `Amostra: ${CALIBRATION_POSITIONS.length} posições (${CURATED_PUZZLES.length} curadas + 3 reais + 1 tática)\n`,
  );
  const report = await calibrateLevels();
  console.table(
    report.results.map((item) => ({
      Nível: `${item.elo} ${item.label}`,
      MelhorLance: `${item.bestMoves}/${item.positions}`,
      'Perda média (cp)': item.averageLossCp,
      'Perda mediana (cp)': item.medianLossCp,
      'Perda máx. (cp)': item.maxLossCp,
      'Tempo médio (ms)': item.averageMs,
      Ilegais: item.illegal,
    })),
  );
  for (const item of report.results) {
    console.log(`\n${item.elo} ${item.label}`);
    for (const row of item.rows) {
      console.log(
        `  ${row.id.padEnd(22)} jogou ${row.move.padEnd(6)} melhor ${row.best.padEnd(6)} perda ${row.lossCp} cp`,
      );
    }
  }
}

interface MatchCliOptions {
  filter?: string;
  movetimeCapMs: number;
  maxPlies: number;
  adjudicateCp: number;
}

async function runMatches(cli: MatchCliOptions): Promise<void> {
  const wanted = cli.filter ? cli.filter.split(',').map((value) => Number(value.trim())) : null;
  const pairs: [EngineLevel, EngineLevel][] = [];
  for (let index = 1; index < ENGINE_LEVELS.length; index++) {
    const lower = ENGINE_LEVELS[index - 1];
    const higher = ENGINE_LEVELS[index];
    if (lower && higher) pairs.push([lower, higher]);
  }
  const selected = wanted
    ? pairs.filter(([a, b]) => wanted.includes(a.elo) && wanted.includes(b.elo))
    : pairs;
  const options = {
    movetimeCapMs: cli.movetimeCapMs,
    maxPlies: cli.maxPlies,
    adjudicateCp: cli.adjudicateCp,
  };
  console.log('Partidas de calibração entre níveis adjacentes (2 partidas: uma com cada cor)');
  console.log(
    `Teto de ${options.movetimeCapMs} ms por lance, limite de ${options.maxPlies} lances, ` +
      `adjudicação com |avaliação| ≥ ${options.adjudicateCp} cp\n`,
  );
  const summary: { Nivel: string; 'Pts do nível': number; Jogos: string }[] = [];
  for (const [lower, higher] of selected) {
    const match = await playMatch(lower, higher, options);
    summary.push({
      Nivel: `${higher.elo} ${higher.label}`,
      'Pts do nível': match.aPoints,
      Jogos: match.games
        .map((game) => `${game.result} (${game.reason}, ${game.plies} lances)`)
        .join(' | '),
    });
    summary.push({
      Nivel: `${lower.elo} ${lower.label}`,
      'Pts do nível': match.bPoints,
      Jogos: '',
    });
    for (const game of match.games) {
      console.log(
        `${game.white} (brancas) x ${game.black} (pretas): ${game.result} — ${game.reason}, ${game.plies} lances\n` +
          `  ${game.moves.join(' ')}`,
      );
    }
  }
  console.log('');
  console.table(summary);
}

const args = process.argv.slice(2);
const matchArg = args.find((arg) => arg.startsWith('--match'));
const numericArg = (name: string, fallback: number): number => {
  const found = args.find((arg) => arg.startsWith(`--${name}=`));
  const value = found ? Number(found.slice(found.indexOf('=') + 1)) : NaN;
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

async function main(): Promise<void> {
  if (matchArg) {
    const filter = matchArg.includes('=') ? matchArg.slice(matchArg.indexOf('=') + 1) : undefined;
    await runMatches({
      filter,
      movetimeCapMs: numericArg('cap', MATCH_OPTIONS.movetimeCapMs),
      maxPlies: numericArg('plies', MATCH_OPTIONS.maxPlies),
      adjudicateCp: numericArg('adj', MATCH_OPTIONS.adjudicateCp),
    });
  } else {
    await runPositions();
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    stockfish.dispose();
  });
