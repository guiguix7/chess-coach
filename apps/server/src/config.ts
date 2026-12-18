import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Raiz do repositório, tanto em `src/` (tsx) quanto em `dist/`. */
export const ROOT_DIR = path.resolve(here, '../../..');

export const DATA_DIR = process.env.CHESSCOACH_DATA_DIR ?? path.join(ROOT_DIR, 'data');
export const DB_PATH = process.env.CHESSCOACH_DB ?? path.join(DATA_DIR, 'chesscoach.db');
export const WEB_DIST = path.join(ROOT_DIR, 'apps', 'web', 'dist');
export const ENGINE_DIR = path.join(ROOT_DIR, 'engines', 'stockfish');

export const HOST = process.env.HOST ?? '127.0.0.1';
export const PORT = Number(process.env.PORT ?? 3001);
export const LOG_LEVEL = process.env.LOG_LEVEL ?? 'info';
