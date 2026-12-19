/**
 * Sons curtos sintetizados com a Web Audio API (sem arquivos externos).
 * O contexto de áudio só é criado/retomado após um gesto do usuário, como
 * exigem os navegadores. A preferência fica salva em localStorage.
 */

export type GameSound =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'promote'
  | 'checkmate'
  | 'win'
  | 'loss'
  | 'draw';

const STORAGE_KEY = 'chesscoach:sound';

let enabledCache: boolean | null = null;
let context: AudioContext | null = null;

export function isSoundEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  try {
    enabledCache = localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    enabledCache = true;
  }
  return enabledCache;
}

export function setSoundEnabled(enabled: boolean): void {
  enabledCache = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Armazenamento indisponível.
  }
  if (enabled) unlockAudio();
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      context = new Ctor();
    } catch {
      return null;
    }
  }
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  return context;
}

/** Cria/retoma o contexto de áudio. Chamar em um gesto do usuário (clique/tecla). */
export function unlockAudio(): void {
  getContext();
}

/** Desbloqueia o áudio no primeiro clique ou tecla da sessão. */
export function installAudioUnlock(): void {
  if (typeof window === 'undefined') return;
  const unlock = () => unlockAudio();
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true });
}

interface ToneOptions {
  freq: number;
  toFreq?: number;
  duration: number;
  gain?: number;
  type?: OscillatorType;
  delay?: number;
}

function tone(
  ctx: AudioContext,
  { freq, toFreq, duration, gain = 0.1, type = 'sine', delay = 0 }: ToneOptions,
): void {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (toFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(toFreq, start + duration);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.012, duration / 4));
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

function sequence(
  ctx: AudioContext,
  notes: readonly number[],
  step: number,
  options: { duration: number; gain: number; type: OscillatorType },
): void {
  notes.forEach((freq, index) =>
    tone(ctx, {
      freq,
      duration: options.duration,
      gain: options.gain,
      type: options.type,
      delay: index * step,
    }),
  );
}

function play(ctx: AudioContext, kind: GameSound): void {
  switch (kind) {
    case 'move':
      tone(ctx, { freq: 320, toFreq: 210, duration: 0.07, gain: 0.16, type: 'triangle' });
      break;
    case 'capture':
      tone(ctx, { freq: 190, toFreq: 95, duration: 0.13, gain: 0.22, type: 'triangle' });
      tone(ctx, { freq: 520, toFreq: 360, duration: 0.045, gain: 0.07, type: 'sine', delay: 0.01 });
      break;
    case 'castle':
      tone(ctx, { freq: 320, toFreq: 220, duration: 0.07, gain: 0.15, type: 'triangle' });
      tone(ctx, { freq: 300, toFreq: 200, duration: 0.07, gain: 0.15, type: 'triangle', delay: 0.09 });
      break;
    case 'check':
      tone(ctx, { freq: 660, duration: 0.09, gain: 0.1, type: 'sine' });
      tone(ctx, { freq: 880, duration: 0.14, gain: 0.09, type: 'sine', delay: 0.09 });
      break;
    case 'promote':
      sequence(ctx, [523, 659, 784, 1047], 0.06, { duration: 0.09, gain: 0.09, type: 'sine' });
      break;
    case 'checkmate':
      sequence(ctx, [660, 550, 440], 0.11, { duration: 0.16, gain: 0.11, type: 'triangle' });
      break;
    case 'win':
      sequence(ctx, [523, 659, 784, 1047], 0.09, { duration: 0.16, gain: 0.1, type: 'sine' });
      break;
    case 'loss':
      sequence(ctx, [440, 349, 262], 0.12, { duration: 0.18, gain: 0.1, type: 'sine' });
      break;
    case 'draw':
      tone(ctx, { freq: 440, duration: 0.12, gain: 0.09, type: 'sine' });
      tone(ctx, { freq: 440, duration: 0.12, gain: 0.09, type: 'sine', delay: 0.14 });
      break;
  }
}

/** Toca um som do jogo; não faz nada se os sons estiverem desligados ou o áudio indisponível. */
export function playSound(kind: GameSound): void {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx) return;
  try {
    play(ctx, kind);
  } catch {
    // Áudio bloqueado pelo navegador ou contexto fechado: o jogo continua.
  }
}

/** Escolhe o som a partir do SAN do lance. */
export function soundForSan(san: string): GameSound {
  if (san.includes('#')) return 'checkmate';
  if (san.includes('+')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('=')) return 'promote';
  if (san.includes('x')) return 'capture';
  return 'move';
}
