import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb, ensureDatabaseInitialized, getSqlite, closeDb } from "@/db";
import { questions, appSettings } from "@/db/schema";
import { SUBJECTS, LEVELS } from "@/lib/constants";
import { getEnv } from "@/lib/env";

const createdDbs: Array<{ dir: string; dbPath: string }> = [];

afterEach(() => {
  for (const item of createdDbs.splice(0)) {
    closeDb(item.dbPath);
    fs.rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("database initialization and constants", () => {
  it("defines SMP/SMA levels and 5 fixed subjects", () => {
    expect(LEVELS).toEqual(["SMP", "SMA"]);
    expect(SUBJECTS).toEqual([
      "MATEMATIKA",
      "BAHASA_INDONESIA",
      "BAHASA_INGGRIS",
      "IPAS",
      "AGAMA_ISLAM",
    ]);
  });

  it("defaults COOKIE_SECURE and TRUST_PROXY to true in production", () => {
    const env = getEnv({ NODE_ENV: "production", SESSION_SECRET: "a".repeat(32) });
    expect(env.cookieSecure).toBe(true);
    expect(env.trustProxy).toBe(true);

    const localOverride = getEnv({
      NODE_ENV: "production",
      SESSION_SECRET: "a".repeat(32),
      COOKIE_SECURE: "false",
      TRUST_PROXY: "false",
      ADMIN_PASSWORD: "   ",
    });
    expect(localOverride.cookieSecure).toBe(false);
    expect(localOverride.trustProxy).toBe(false);
    expect(localOverride.adminPassword).toBe("");
  });

  it("throws in production when SESSION_SECRET is missing, blank, or too short", () => {
    expect(() => getEnv({ NODE_ENV: "production" })).toThrow(/SESSION_SECRET/);
    expect(() =>
      getEnv({ NODE_ENV: "production", SESSION_SECRET: "   " })
    ).toThrow(/SESSION_SECRET/);
    expect(() =>
      getEnv({ NODE_ENV: "production", SESSION_SECRET: "short-secret" })
    ).toThrow(/SESSION_SECRET/);

    const devEnv = getEnv({ NODE_ENV: "development" });
    expect(devEnv.sessionSecret.length).toBeGreaterThanOrEqual(16);
  });

  it("creates SQLite tables in WAL mode with foreign keys enabled", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-db-"));
    const dbPath = path.join(tmpDir, "nested", "test.db");
    createdDbs.push({ dir: tmpDir, dbPath });

    ensureDatabaseInitialized(dbPath);
    const db = getDb(dbPath);
    const sqlite = getSqlite(dbPath);

    const journalMode = sqlite.pragma("journal_mode", { simple: true });
    const foreignKeys = sqlite.pragma("foreign_keys", { simple: true });
    expect(String(journalMode).toLowerCase()).toBe("wal");
    expect(foreignKeys).toBe(1);

    const inserted = db
      .insert(questions)
      .values({
        level: "SMP",
        subject: "MATEMATIKA",
        questionText: "3 x 6 = ?",
        optionA: "15",
        optionB: "16",
        optionC: "17",
        optionD: "18",
        correctOption: "D",
      })
      .returning()
      .get();

    expect(inserted.isArchived).toBe(false);

    const settings = db.select().from(appSettings).all();
    expect(settings.length).toBeGreaterThanOrEqual(2);
    expect(settings.find((s) => s.key === "violationsPerLock")?.value).toBe("3");
    expect(settings.find((s) => s.key === "lockDurationSeconds")?.value).toBe("60");
  });
});
