import type Database from "better-sqlite3";
import {
  DEFAULT_LOCK_DURATION_SECONDS,
  DEFAULT_VIOLATIONS_PER_LOCK,
} from "@/lib/constants";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL,
  subject TEXT NOT NULL,
  question_text TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT NOT NULL,
  option_d TEXT NOT NULL,
  correct_option TEXT NOT NULL,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_questions_level_subject_archived
  ON questions (level, subject, is_archived);

CREATE TABLE IF NOT EXISTS exam_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  level TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 90,
  questions_per_subject INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id INTEGER NOT NULL REFERENCES exam_tokens(id),
  level TEXT NOT NULL,
  student_name TEXT NOT NULL,
  origin_school TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  normalized_school TEXT NOT NULL,
  resume_code TEXT NOT NULL,
  session_secret TEXT,
  takeover_unlocked INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  submitted_at INTEGER,
  violation_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  total_score REAL,
  correct_count INTEGER,
  subject_scores_json TEXT,
  ip_address TEXT NOT NULL,
  user_agent TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_exam_sessions_identity
  ON exam_sessions (token_id, normalized_name, normalized_school);

CREATE INDEX IF NOT EXISTS idx_exam_sessions_status
  ON exam_sessions (status);

CREATE TABLE IF NOT EXISTS session_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  question_id INTEGER REFERENCES questions(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  order_index INTEGER NOT NULL,
  question_text_snapshot TEXT NOT NULL,
  options_snapshot_json TEXT NOT NULL,
  correct_option_snapshot TEXT NOT NULL,
  option_order_json TEXT NOT NULL,
  selected_option TEXT,
  is_correct INTEGER,
  answered_at INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_session_questions_order
  ON session_questions (session_id, order_index);

CREATE INDEX IF NOT EXISTS idx_session_questions_subject
  ON session_questions (session_id, subject);

CREATE TABLE IF NOT EXISTS violation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_violation_logs_session
  ON violation_logs (session_id, created_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const DEFAULT_SETTINGS: Array<[string, string]> = [
  ["violationsPerLock", String(DEFAULT_VIOLATIONS_PER_LOCK)],
  ["lockDurationSeconds", String(DEFAULT_LOCK_DURATION_SECONDS)],
  ["allowedIpPrefixes", ""],
];

export function runMigrations(sqlite: Database.Database): void {
  sqlite.exec(SCHEMA_SQL);

  const insertSetting = sqlite.prepare(
    "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)"
  );
  const seedTx = sqlite.transaction(() => {
    for (const [key, value] of DEFAULT_SETTINGS) {
      insertSetting.run(key, value);
    }
  });
  seedTx();
}
