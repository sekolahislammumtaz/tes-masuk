import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "@/db/schema";
import { runMigrations } from "@/db/migrate";
import { getEnv } from "@/lib/env";

interface DbEntry {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
  initialized: boolean;
}

const globalForDb = globalThis as typeof globalThis & {
  __mumtazDbPool?: Map<string, DbEntry>;
};

function getPool(): Map<string, DbEntry> {
  if (!globalForDb.__mumtazDbPool) {
    globalForDb.__mumtazDbPool = new Map<string, DbEntry>();
  }
  return globalForDb.__mumtazDbPool;
}

function resolveDbPath(dbPath?: string): string {
  const target = dbPath ?? getEnv().databasePath;
  return path.resolve(target);
}

function getOrCreateEntry(dbPath?: string): DbEntry {
  const resolved = resolveDbPath(dbPath);
  const pool = getPool();
  const existing = pool.get(resolved);
  if (existing) {
    return existing;
  }

  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const sqlite = new Database(resolved);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("cache_size = -2000");
  sqlite.pragma("temp_store = FILE");
  sqlite.pragma("wal_autocheckpoint = 1000");

  const db = drizzle(sqlite, { schema });
  const entry: DbEntry = { sqlite, db, initialized: false };
  pool.set(resolved, entry);
  return entry;
}

export function ensureDatabaseInitialized(dbPath?: string): void {
  const entry = getOrCreateEntry(dbPath);
  if (entry.initialized) {
    return;
  }
  runMigrations(entry.sqlite);
  entry.initialized = true;
}

export function getSqlite(dbPath?: string): Database.Database {
  return getOrCreateEntry(dbPath).sqlite;
}

export function getDb(dbPath?: string): BetterSQLite3Database<typeof schema> {
  return getOrCreateEntry(dbPath).db;
}

export function closeDb(dbPath?: string): void {
  const resolved = resolveDbPath(dbPath);
  const pool = getPool();
  const entry = pool.get(resolved);
  if (entry) {
    entry.sqlite.close();
    pool.delete(resolved);
  }
}
