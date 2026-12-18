import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_DIR } from '../config.js';
import { AppError } from '../errors.js';

export interface EngineLevel {
  elo: number;
  label: string;
  description: string;
  /** null = usa UCI_LimitStrength + UCI_Elo; número = usa Skill Level. */
  skill: number | null;
  movetimeMs: number;
  calibrated: boolean;
}

/**
 * Níveis de força. Abaixo de 1320 o Stockfish não oferece UCI_Elo, então
 * usamos Skill Level e rotulamos como não calibrado — sem prometer Elo exato.
 */
export const ENGINE_LEVELS: readonly EngineLevel[] = [
  {
    elo: 400,
    label: 'Aprendiz',
    description: 'Erra com frequência e deixa oportunidades simples.',
    skill: 0,
    movetimeMs: 120,
    calibrated: false,
  },
  {
    elo: 800,
    label: 'Casual',
    description: 'Vê táticas curtas, mas comete erros posicionais.',
    skill: 2,
    movetimeMs: 250,
    calibrated: false,
  },
  {
    elo: 1200,
    label: 'Clube iniciante',
    description: 'Jogo razoável, ainda punível com cálculo.',
    skill: 5,
    movetimeMs: 400,
    calibrated: false,
  },
  {
    elo: 1500,
    label: 'Intermediário',
    description: 'Força calibrada pelo UCI_Elo do Stockfish.',
    skill: null,
    movetimeMs: 700,
    calibrated: true,
  },
  {
    elo: 1800,
    label: 'Avançado',
    description: 'Pressão constante e boa visão tática.',
    skill: null,
    movetimeMs: 1000,
    calibrated: true,
  },
  {
    elo: 2200,
    label: 'Especialista',
    description: 'Cálculo profundo e técnica apurada.',
    skill: null,
    movetimeMs: 1500,
    calibrated: true,
  },
  {
    elo: 2800,
    label: 'Elite',
    description: 'Força máxima configurável nesta versão.',
    skill: null,
    movetimeMs: 2200,
    calibrated: true,
  },
];

export interface EngineScore {
  cp?: number;
  mate?: number;
}

export interface AnalysisLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  pv: string[];
}

export interface AnalysisResult {
  bestMove: string;
  lines: AnalysisLine[];
  elapsedMs: number;
}

export interface AnalysisOptions {
  depth: number;
  movetimeMs: number;
  multipv: number;
}

/** Interpreta uma linha `info` do Stockfish; retorna null se não houver PV utilizável. */
export function parseInfoLine(line: string): AnalysisLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  const tokens = line.trim().split(/\s+/);
  let multipv = 1;
  let depth = 0;
  const score: EngineScore = {};
  let pvStart = -1;
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === 'multipv') multipv = Number(tokens[++i]) || 1;
    else if (token === 'depth') depth = Number(tokens[++i]) || 0;
    else if (token === 'score') {
      const kind = tokens[++i];
      const value = Number(tokens[++i]);
      if (!Number.isFinite(value)) continue;
      if (kind === 'cp') score.cp = value;
      else if (kind === 'mate') score.mate = value;
    } else if (token === 'pv') {
      pvStart = i + 1;
      break;
    }
  }
  if (pvStart < 0) return null;
  const pv = tokens
    .slice(pvStart)
    .filter((token) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token));
  if (pv.length === 0) return null;
  if (score.cp === undefined && score.mate === undefined) return null;
  return { multipv, depth, score, pv };
}

export function findEngineBinary(): string | null {
  const explicit = process.env.STOCKFISH_PATH;
  if (explicit) return explicit;

  const candidates: { file: string; score: number }[] = [];
  const scan = (dir: string, depth: number) => {
    if (depth > 2) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(full, depth + 1);
      } else if (/^stockfish.*\.exe$/i.test(entry.name)) {
        const score = /avx2/i.test(entry.name)
          ? 5
          : /bmi2/i.test(entry.name)
            ? 4
            : /sse41/i.test(entry.name)
              ? 3
              : /x86-64/i.test(entry.name)
                ? 2
                : 1;
        candidates.push({ file: full, score });
      }
    }
  };
  scan(ENGINE_DIR, 0);
  candidates.sort((a, b) => b.score - a.score);
  if (candidates[0]) return candidates[0].file;

  const pathDirs = (process.env.PATH ?? '').split(path.delimiter);
  for (const dir of pathDirs) {
    const clean = dir.replace(/^"|"$/g, '');
    for (const name of ['stockfish.exe', 'stockfish']) {
      const full = path.join(clean, name);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

type Waiter = {
  predicate: (line: string) => boolean;
  resolve: (line: string) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

class StockfishEngine {
  readonly binaryPath = findEngineBinary();
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private waiters: Waiter[] = [];
  private collectors: Array<(line: string) => void> = [];
  private queue: Promise<unknown> = Promise.resolve();
  private version = '';

  get status() {
    return {
      available: this.binaryPath !== null,
      running: this.proc !== null,
      path: this.binaryPath,
      version: this.version,
      levels: ENGINE_LEVELS,
    };
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc) return;
    if (!this.binaryPath) {
      throw new AppError(
        503,
        'Stockfish não encontrado. Coloque o binário em engines/stockfish ou defina STOCKFISH_PATH.',
      );
    }

    const proc = spawn(this.binaryPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;
    this.buffer = '';

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk: string) => this.onData(chunk));
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', () => {
      // Stockfish usa stderr para avisos; não expor ao cliente.
    });
    proc.on('exit', () => {
      this.failWaiters(new AppError(503, 'Stockfish encerrou inesperadamente.'));
      this.proc = null;
    });
    proc.on('error', (error) => {
      this.failWaiters(error);
      this.proc = null;
    });

    this.send('uci');
    await this.waitFor((line) => line.trim() === 'uciok', 8000);
    await this.ready();
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      if (line.startsWith('id name ')) this.version = line.slice('id name '.length);
      for (const collector of [...this.collectors]) collector(line);
      for (const waiter of [...this.waiters]) {
        if (waiter.predicate(line)) {
          clearTimeout(waiter.timer);
          this.waiters = this.waiters.filter((item) => item !== waiter);
          waiter.resolve(line);
        }
      }
      newline = this.buffer.indexOf('\n');
    }
  }

  private waitFor(predicate: (line: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((item) => item.timer !== timer);
        reject(new AppError(504, 'Stockfish não respondeu a tempo.'));
      }, timeoutMs);
      this.waiters.push({ predicate, resolve, reject, timer });
    });
  }

  private send(command: string): void {
    this.proc?.stdin.write(`${command}\n`);
  }

  private async ready(): Promise<void> {
    this.send('isready');
    await this.waitFor((line) => line.trim() === 'readyok', 8000);
  }

  private failWaiters(error: Error): void {
    const pending = this.waiters;
    this.waiters = [];
    for (const waiter of pending) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  private restart(): void {
    if (this.proc) {
      this.proc.removeAllListeners();
      this.proc.kill();
      this.proc = null;
    }
    this.buffer = '';
    this.failWaiters(new AppError(503, 'Stockfish foi reiniciado após uma falha.'));
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  bestMove(fen: string, level: EngineLevel): Promise<{ bestMove: string; elapsedMs: number }> {
    return this.enqueue(async () => {
      try {
        await this.ensureStarted();

        if (level.skill === null) {
          this.send('setoption name UCI_LimitStrength value true');
          this.send(`setoption name UCI_Elo value ${level.elo}`);
        } else {
          this.send('setoption name UCI_LimitStrength value false');
          this.send(`setoption name Skill Level value ${level.skill}`);
        }
        await this.ready();

        this.send(`position fen ${fen}`);
        const startedAt = Date.now();
        this.send(`go movetime ${level.movetimeMs}`);
        const line = await this.waitFor(
          (candidate) => candidate.startsWith('bestmove'),
          level.movetimeMs + 15000,
        );
        const move = line.split(/\s+/)[1];
        if (!move || move === '(none)') {
          throw new AppError(422, 'Stockfish não encontrou um lance legal nesta posição.');
        }
        return { bestMove: move, elapsedMs: Date.now() - startedAt };
      } catch (error) {
        this.restart();
        throw error;
      }
    });
  }

  /**
   * Análise multipv com profundidade e tempo limitados. Sempre em força máxima,
   * sem UCI_LimitStrength nem Skill Level, para que a avaliação seja objetiva.
   */
  analyse(fen: string, options: AnalysisOptions): Promise<AnalysisResult> {
    return this.enqueue(async () => {
      let collector: ((line: string) => void) | null = null;
      try {
        await this.ensureStarted();
        this.send('setoption name UCI_LimitStrength value false');
        this.send('setoption name Skill Level value 20');
        this.send(`setoption name MultiPV value ${options.multipv}`);
        await this.ready();

        const byLine = new Map<number, AnalysisLine>();
        collector = (line: string) => {
          const parsed = parseInfoLine(line);
          if (parsed) byLine.set(parsed.multipv, parsed);
        };
        this.collectors.push(collector);

        this.send(`position fen ${fen}`);
        const startedAt = Date.now();
        this.send(`go depth ${options.depth} movetime ${options.movetimeMs}`);
        const timeoutMs = Math.max(15000, options.movetimeMs + options.depth * 2000 + 5000);
        const line = await this.waitFor((candidate) => candidate.startsWith('bestmove'), timeoutMs);
        const bestMove = line.split(/\s+/)[1] ?? '';
        const lines = [...byLine.values()].sort((a, b) => a.multipv - b.multipv);
        return { bestMove, lines, elapsedMs: Date.now() - startedAt };
      } catch (error) {
        this.restart();
        throw error;
      } finally {
        if (collector) {
          const index = this.collectors.indexOf(collector);
          if (index >= 0) this.collectors.splice(index, 1);
        }
        this.send('setoption name MultiPV value 1');
      }
    });
  }

  dispose(): void {
    if (!this.proc) return;
    try {
      this.send('quit');
    } catch {
      // processo já pode ter encerrado
    }
    this.proc.removeAllListeners();
    this.proc.kill();
    this.proc = null;
  }
}

export const stockfish = new StockfishEngine();
