import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.js';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'vs-engine',
  player_color TEXT NOT NULL CHECK (player_color IN ('w', 'b')),
  engine_level INTEGER,
  white_name TEXT NOT NULL,
  black_name TEXT NOT NULL,
  result TEXT,
  result_reason TEXT,
  pgn TEXT NOT NULL DEFAULT '',
  final_fen TEXT NOT NULL,
  move_count INTEGER NOT NULL DEFAULT 0,
  clock_initial_ms INTEGER,
  clock_increment_ms INTEGER
);

CREATE TABLE IF NOT EXISTS moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  ply INTEGER NOT NULL,
  san TEXT NOT NULL,
  uci TEXT NOT NULL,
  by_side TEXT NOT NULL CHECK (by_side IN ('player', 'engine', 'imported')),
  fen_before TEXT NOT NULL,
  fen_after TEXT NOT NULL,
  time_spent_ms INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (game_id, ply)
);

CREATE TABLE IF NOT EXISTS analyses (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'done', 'error', 'cancelled')),
  depth INTEGER NOT NULL,
  movetime_ms INTEGER NOT NULL,
  multipv INTEGER NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coach_explanations (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  ply INTEGER NOT NULL,
  model TEXT NOT NULL,
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (analysis_id, ply, model)
);

CREATE TABLE IF NOT EXISTS puzzles (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('own-error', 'curated')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  objective TEXT NOT NULL,
  hint TEXT NOT NULL DEFAULT '',
  fen TEXT NOT NULL,
  solution_json TEXT NOT NULL,
  alternatives_json TEXT,
  explanation TEXT NOT NULL,
  concept TEXT NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 5),
  side_to_move TEXT NOT NULL CHECK (side_to_move IN ('w', 'b')),
  dedupe_key TEXT NOT NULL UNIQUE,
  origin_game_id TEXT REFERENCES games(id) ON DELETE SET NULL,
  origin_analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL,
  origin_ply INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS puzzle_progress (
  puzzle_id TEXT PRIMARY KEY REFERENCES puzzles(id) ON DELETE CASCADE,
  level INTEGER NOT NULL DEFAULT 0,
  due_at TEXT NOT NULL,
  last_result TEXT CHECK (last_result IN ('correct', 'wrong')),
  last_reviewed_at TEXT,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS puzzle_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  puzzle_id TEXT NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
  correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
  time_ms INTEGER,
  played_moves_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  game_id TEXT REFERENCES games(id) ON DELETE SET NULL,
  model TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_reports (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  analysis_id TEXT NOT NULL UNIQUE REFERENCES analyses(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('stockfish-deterministic', 'stockfish+ollama')),
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS training_plans (
  id TEXT PRIMARY KEY,
  week_start TEXT NOT NULL UNIQUE,
  activities_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS opening_repertoire (
  opening_id TEXT NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('w', 'b')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (opening_id, color)
);

CREATE TABLE IF NOT EXISTS opening_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opening_id TEXT NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('w', 'b')),
  ply INTEGER NOT NULL,
  expected_san TEXT NOT NULL,
  played_san TEXT,
  correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_moves_game ON moves(game_id, ply);
CREATE INDEX IF NOT EXISTS idx_games_updated ON games(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_analyses_game ON analyses(game_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analyses_fingerprint ON analyses(fingerprint, status);
CREATE INDEX IF NOT EXISTS idx_coach_explanations_analysis ON coach_explanations(analysis_id, ply);
CREATE INDEX IF NOT EXISTS idx_puzzles_category ON puzzles(category);
CREATE INDEX IF NOT EXISTS idx_puzzle_progress_due ON puzzle_progress(due_at);
CREATE INDEX IF NOT EXISTS idx_puzzle_attempts_puzzle ON puzzle_attempts(puzzle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation ON chat_messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_opening_attempts ON opening_attempts(opening_id, color, created_at DESC);
`;

/** Migrações simples para bancos criados antes de alguma coluna nova. */
function migrate(db: Db): void {
  const puzzleColumns = db.prepare('PRAGMA table_info(puzzles)').all() as unknown as { name: string }[];
  if (!puzzleColumns.some((column) => column.name === 'alternatives_json')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN alternatives_json TEXT');
  }
}

export function openDatabase(file = DB_PATH): Db {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}
