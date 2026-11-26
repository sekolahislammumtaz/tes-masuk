import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/admin-session";
import { LEVELS, OPTION_KEYS, SUBJECTS } from "@/lib/constants";
import { parseDocxBuffer } from "@/lib/docx-parser";
import { archiveAndReplaceSubjectQuestions } from "@/lib/exam-engine";
import { parseValidatedBody } from "@/lib/student-session";

const MAX_DOCX_BYTES = 10 * 1024 * 1024;

const commitImportSchema = z.object({
  action: z.literal("commit"),
  level: z.enum(LEVELS, { message: "Jenjang harus SMP atau SMA." }),
  subject: z.enum(SUBJECTS, { message: "Mata pelajaran tidak valid." }),
  mode: z.enum(["append", "replace"], {
    message: "Mode impor harus append atau replace.",
  }),
  questions: z
    .array(
      z.object({
        questionText: z.string().trim().min(1, "Teks soal tidak boleh kosong."),
        optionA: z.string().trim().min(1, "Opsi A tidak boleh kosong."),
        optionB: z.string().trim().min(1, "Opsi B tidak boleh kosong."),
        optionC: z.string().trim().min(1, "Opsi C tidak boleh kosong."),
        optionD: z.string().trim().min(1, "Opsi D tidak boleh kosong."),
        correctOption: z.enum(OPTION_KEYS, { message: "Kunci jawaban harus A–D." }),
      })
    )
    .min(1, "Minimal 1 soal valid diperlukan untuk disimpan."),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { ok: false, code: "INVALID_FORM", message: "Format unggahan tidak valid." },
        { status: 400 }
      );
    }

    const action = formData.get("action");
    if (action !== null && action !== "preview") {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Action multipart harus bernilai preview.",
        },
        { status: 400 }
      );
    }

    const fileEntry = formData.get("file");
    if (
      !fileEntry ||
      typeof fileEntry === "string" ||
      typeof fileEntry.arrayBuffer !== "function"
    ) {
      return NextResponse.json(
        { ok: false, code: "FILE_REQUIRED", message: "File .docx wajib diunggah." },
        { status: 400 }
      );
    }

    if ("name" in fileEntry && typeof fileEntry.name === "string") {
      if (!fileEntry.name.toLowerCase().endsWith(".docx")) {
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_FILE_TYPE",
            message: "Hanya file berformat .docx yang didukung.",
          },
          { status: 400 }
        );
      }
    }

    if (fileEntry.size <= 0 || fileEntry.size > MAX_DOCX_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_FILE_SIZE",
          message: "Ukuran file .docx harus antara 1 byte hingga 10 MB.",
        },
        { status: 400 }
      );
    }

    try {
      const buffer = Buffer.from(await fileEntry.arrayBuffer());
      const parsed = await parseDocxBuffer(buffer);
      return NextResponse.json({
        ok: true,
        totalBlocks: parsed.totalBlocks,
        questions: parsed.questions,
      });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_DOCX",
          message: "File .docx tidak dapat dibaca atau rusak.",
        },
        { status: 400 }
      );
    }
  }

  const parsed = await parseValidatedBody(request, commitImportSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const result = archiveAndReplaceSubjectQuestions({
    level: parsed.data.level,
    subject: parsed.data.subject,
    mode: parsed.data.mode,
    newQuestions: parsed.data.questions,
  });

  return NextResponse.json({
    ok: true,
    insertedCount: result.insertedCount,
    archivedCount: result.archivedCount,
  });
}
