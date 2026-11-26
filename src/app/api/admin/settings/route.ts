import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { appSettings } from "@/db/schema";
import { requireAdminSession } from "@/lib/admin-session";
import {
  DEFAULT_LOCK_DURATION_SECONDS,
  DEFAULT_VIOLATIONS_PER_LOCK,
} from "@/lib/constants";
import { parseValidatedBody } from "@/lib/student-session";

const settingsPatchSchema = z
  .object({
    violationsPerLock: z
      .number()
      .int()
      .min(1, "Batas pelanggaran minimal 1.")
      .max(20, "Batas pelanggaran maksimal 20.")
      .optional(),
    lockDurationSeconds: z
      .number()
      .int()
      .min(5, "Durasi kunci minimal 5 detik.")
      .max(3600, "Durasi kunci maksimal 3600 detik.")
      .optional(),
    allowedIpPrefixes: z
      .string()
      .max(2000, "Daftar prefix IP terlalu panjang.")
      .optional(),
  })
  .refine(
    (data) =>
      data.violationsPerLock !== undefined ||
      data.lockDurationSeconds !== undefined ||
      data.allowedIpPrefixes !== undefined,
    { message: "Tidak ada pengaturan yang diubah." }
  );

function readSettingsObject(): {
  violationsPerLock: number;
  lockDurationSeconds: number;
  allowedIpPrefixes: string;
} {
  const db = getDb();
  const rows = db.select().from(appSettings).all();
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const parsedViolations = Number.parseInt(map.get("violationsPerLock") ?? "", 10);
  const parsedDuration = Number.parseInt(map.get("lockDurationSeconds") ?? "", 10);

  return {
    violationsPerLock:
      Number.isInteger(parsedViolations) && parsedViolations > 0
        ? parsedViolations
        : DEFAULT_VIOLATIONS_PER_LOCK,
    lockDurationSeconds:
      Number.isInteger(parsedDuration) && parsedDuration > 0
        ? parsedDuration
        : DEFAULT_LOCK_DURATION_SECONDS,
    allowedIpPrefixes: map.get("allowedIpPrefixes") ?? "",
  };
}

export async function GET(): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  return NextResponse.json({
    ok: true,
    settings: readSettingsObject(),
  });
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = await parseValidatedBody(request, settingsPatchSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const updates: Array<[string, string]> = [];
  if (parsed.data.violationsPerLock !== undefined) {
    updates.push(["violationsPerLock", String(parsed.data.violationsPerLock)]);
  }
  if (parsed.data.lockDurationSeconds !== undefined) {
    updates.push(["lockDurationSeconds", String(parsed.data.lockDurationSeconds)]);
  }
  if (parsed.data.allowedIpPrefixes !== undefined) {
    updates.push(["allowedIpPrefixes", parsed.data.allowedIpPrefixes.trim()]);
  }

  const sqlite = getSqlite();
  const db = getDb();
  sqlite
    .transaction(() => {
      for (const [key, value] of updates) {
        db.insert(appSettings)
          .values({ key, value })
          .onConflictDoUpdate({
            target: appSettings.key,
            set: { value },
          })
          .run();
      }
    })
    .immediate();

  return NextResponse.json({
    ok: true,
    settings: readSettingsObject(),
  });
}
