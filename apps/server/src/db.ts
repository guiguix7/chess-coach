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

CREATE INDEX IF NOT EXISTS idx_moves_game ON moves(game_id, ply);
CREATE INDEX IF NOT EXISTS idx_games_updated ON games(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_analyses_game ON analyses(game_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analyses_fingerprint ON analyses(fingerprint, status);
CREATE INDEX IF NOT EXISTS idx_coach_explanations_analysis ON coach_explanations(analysis_id, ply);
`;

export function openDatabase(file = DB_PATH): Db {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}
