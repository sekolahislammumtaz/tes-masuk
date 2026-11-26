#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import mammoth from "mammoth";
import {
  LEVEL_CONFIG,
  LEVEL_SLUGS,
  OPTION_KEYS,
  SUBJECT_CONFIG,
  SUBJECT_SLUGS,
  generateForTarget,
  normalizeDocxStem,
  readJsonFile,
  sanitizeContinuationLine,
  validateBank,
  validateMaterial,
} from "./generate.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// Exact mirror of src/lib/docx-parser.ts so generated .docx files are verified
// against the exact CBT importer HTML->line->draft parsing & validation rules.
// ============================================================================
const NAMED_ENTITIES = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  times: "×",
  divide: "÷",
  minus: "−",
  plusmn: "±",
  deg: "°",
  copy: "©",
  reg: "®",
  trade: "™",
};

function decodeHtmlEntities(text) {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (full, entity) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : full;
      }
      if (entity.startsWith("#")) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : full;
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? full;
    }
  );
}

function indexToAlpha(index, lowercase) {
  let n = Math.max(1, index);
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode((lowercase ? 97 : 65) + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function formatListMarker(frame) {
  if (frame.type === "A") return `${indexToAlpha(frame.counter, false)}. `;
  if (frame.type === "a") return `${indexToAlpha(frame.counter, true)}. `;
  return `${frame.counter}. `;
}

function parseAttr(tagStr, name) {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i"
  ).exec(tagStr);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
  "tr",
  "table",
  "section",
  "article",
  "header",
  "footer",
]);

function htmlToLogicalLines(html) {
  if (!html) return [];

  const lines = [];
  const listStack = [];
  let currentLine = "";
  let pendingListPrefix = null;

  const flushLine = () => {
    const normalized = currentLine.replace(/\u00a0/g, " ").trim();
    if (normalized.length > 0) {
      lines.push(normalized);
    }
    currentLine = "";
  };

  const tokens = html.match(/<[^>]+>|[^<]+/g) ?? [];

  for (const token of tokens) {
    if (token.startsWith("<")) {
      const tagMatch = /^<\s*(\/?)\s*([a-zA-Z0-9]+)/.exec(token);
      if (!tagMatch) continue;
      const isClosing = tagMatch[1] === "/";
      const tagName = tagMatch[2].toLowerCase();

      if (tagName === "br" || tagName === "hr") {
        flushLine();
        continue;
      }

      if (tagName === "ol" || tagName === "ul") {
        flushLine();
        if (!isClosing) {
          const prevOlDepth = listStack.reduce(
            (acc, f) => (f.tag === "ol" ? acc + 1 : acc),
            0
          );
          if (tagName === "ol") {
            const olDepth = prevOlDepth + 1;
            const rawType = parseAttr(token, "type");
            const startAttr = parseAttr(token, "start");
            const startNum = startAttr ? Number.parseInt(startAttr, 10) : 1;
            const initialCounter = Number.isFinite(startNum) ? startNum - 1 : 0;
            const resolvedType = rawType || (olDepth >= 2 ? "A" : "1");
            listStack.push({
              tag: "ol",
              type: resolvedType,
              counter: initialCounter,
              olDepth,
            });
          } else {
            listStack.push({
              tag: "ul",
              type: "",
              counter: 0,
              olDepth: prevOlDepth,
            });
          }
        } else {
          for (let i = listStack.length - 1; i >= 0; i--) {
            if (listStack[i].tag === tagName) {
              listStack.splice(i, 1);
              break;
            }
          }
        }
        continue;
      }

      if (tagName === "li") {
        flushLine();
        if (!isClosing) {
          const parent = listStack[listStack.length - 1];
          if (parent && parent.tag === "ol") {
            parent.counter += 1;
            pendingListPrefix = formatListMarker(parent);
          } else {
            pendingListPrefix = null;
          }
        } else {
          pendingListPrefix = null;
        }
        continue;
      }

      if (tagName === "td" || tagName === "th") {
        if (isClosing && currentLine.length > 0 && !currentLine.endsWith(" ")) {
          currentLine += " ";
        }
        continue;
      }

      if (BLOCK_TAGS.has(tagName)) {
        flushLine();
      }
      continue;
    }

    const collapsed = token.replace(/[\r\n\t ]+/g, " ");
    let decoded = decodeHtmlEntities(collapsed).replace(/\u00a0/g, " ");
    if (currentLine.length === 0) {
      decoded = decoded.replace(/^\s+/, "");
    }
    if (decoded.length === 0) continue;

    if (pendingListPrefix !== null) {
      currentLine += pendingListPrefix;
      pendingListPrefix = null;
    }
    currentLine += decoded;
  }

  flushLine();
  return lines;
}

function createDraftBuilder(sourceNumber) {
  return {
    sourceNumber,
    questionLines: [],
    options: { A: "", B: "", C: "", D: "" },
    hasSeenOption: false,
    lastOptionKey: null,
    correctOption: "",
    rawInvalidAnswer: null,
    hasSeenAnswer: false,
  };
}

function hasDraftContent(builder) {
  return (
    builder.questionLines.length > 0 ||
    builder.hasSeenOption ||
    builder.hasSeenAnswer
  );
}

function finalizeDraft(builder) {
  const questionText = builder.questionLines.join("\n").trim();
  const optionA = builder.options.A.trim();
  const optionB = builder.options.B.trim();
  const optionC = builder.options.C.trim();
  const optionD = builder.options.D.trim();

  const optionMap = {
    A: optionA,
    B: optionB,
    C: optionC,
    D: optionD,
  };

  const warnings = [];
  let isValid = true;

  if (!questionText) {
    warnings.push("Teks soal kosong.");
    isValid = false;
  }

  const seenTexts = new Map();
  for (const key of OPTION_KEYS) {
    const val = optionMap[key];
    if (!val) {
      warnings.push(`Opsi ${key} kosong atau tidak ditemukan.`);
      isValid = false;
      continue;
    }

    if (/[!?][0-9]|^!/.test(val)) {
      warnings.push(
        `Opsi ${key} mengandung karakter mencurigakan ("${val}"), periksa kemungkinan salah ketik.`
      );
    }

    const normalized = val.toLowerCase();
    const group = seenTexts.get(normalized);
    if (group) {
      group.push(key);
    } else {
      seenTexts.set(normalized, [key]);
    }
  }

  for (const keys of seenTexts.values()) {
    if (keys.length > 1) {
      warnings.push(`Teks opsi duplikat pada pilihan ${keys.join(" dan ")}.`);
    }
  }

  if (!builder.correctOption) {
    if (builder.rawInvalidAnswer !== null) {
      warnings.push(
        `Kunci jawaban "${builder.rawInvalidAnswer}" tidak valid, harus A–D.`
      );
    } else {
      warnings.push("Kunci jawaban belum ditemukan (harus A–D).");
    }
    isValid = false;
  }

  return {
    tempId: crypto.randomUUID(),
    sourceNumber: builder.sourceNumber,
    questionText,
    optionA,
    optionB,
    optionC,
    optionD,
    correctOption: builder.correctOption,
    warnings,
    isValid,
  };
}

const QUESTION_PREFIX_RE = /^\s*(\d{1,4})\s*[.)]\s*(.*)$/;
const OPTION_LINE_RE = /^\s*([A-Da-d])[.)]\s*(.*)$/;
const ANSWER_COLON_RE = /^\s*(?:kunci\s+jawaban|jawaban|kunci)\s*:\s*(.*)$/i;
const ANSWER_SPACE_RE =
  /^\s*(?:kunci\s+jawaban|jawaban|kunci)\s+([A-Za-z])[.)]?\s*$/i;

function parseAnswerLine(line) {
  const colonMatch = ANSWER_COLON_RE.exec(line);
  if (colonMatch) {
    return { matched: true, raw: colonMatch[1].trim() };
  }
  const spaceMatch = ANSWER_SPACE_RE.exec(line);
  if (spaceMatch) {
    return { matched: true, raw: spaceMatch[1].trim() };
  }
  return { matched: false, raw: "" };
}

function parseQuestionLines(lines) {
  const drafts = [];
  let current = null;

  const commitCurrent = () => {
    if (current && hasDraftContent(current)) {
      drafts.push(finalizeDraft(current));
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\u00a0/g, " ").trim();
    if (!line) continue;

    const answerInfo = parseAnswerLine(line);
    if (answerInfo.matched) {
      if (!current) {
        current = createDraftBuilder(null);
      }
      const cleaned = answerInfo.raw.replace(/[.)]+$/, "").trim().toUpperCase();
      if (OPTION_KEYS.includes(cleaned)) {
        current.correctOption = cleaned;
        current.rawInvalidAnswer = null;
      } else {
        current.correctOption = "";
        current.rawInvalidAnswer = answerInfo.raw || "(kosong)";
      }
      current.hasSeenAnswer = true;
      continue;
    }

    const optionMatch = OPTION_LINE_RE.exec(line);
    if (optionMatch) {
      if (!current || current.hasSeenAnswer) {
        commitCurrent();
        current = createDraftBuilder(null);
      }
      const key = optionMatch[1].toUpperCase();
      current.options[key] = optionMatch[2].trim();
      current.hasSeenOption = true;
      current.lastOptionKey = key;
      continue;
    }

    const questionMatch = QUESTION_PREFIX_RE.exec(line);
    if (questionMatch) {
      if (current && hasDraftContent(current)) {
        commitCurrent();
      }
      current = createDraftBuilder(questionMatch[1]);
      const stem = questionMatch[2].trim();
      if (stem) {
        current.questionLines.push(stem);
      }
      continue;
    }

    if (!current || current.hasSeenAnswer) {
      commitCurrent();
      current = createDraftBuilder(null);
      current.questionLines.push(line);
      continue;
    }

    if (!current.hasSeenOption) {
      current.questionLines.push(line);
    } else if (current.lastOptionKey) {
      const prev = current.options[current.lastOptionKey];
      current.options[current.lastOptionKey] = prev ? `${prev}\n${line}` : line;
    }
  }

  commitCurrent();
  return drafts;
}

export async function parseDocxBuffer(buffer) {
  const result = await mammoth.convertToHtml({ buffer });
  const lines = htmlToLogicalLines(result.value);
  const questions = parseQuestionLines(lines);
  return {
    questions,
    totalBlocks: lines.length,
    mammothMessages: result.messages ?? [],
  };
}

function normalizeForCompare(text, { isStem = false } = {}) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/[\r\n\t ]+/g, " ").trim())
    .filter(Boolean);
  if (isStem) {
    return normalizeDocxStem(lines.join("\n")).join("\n");
  }
  return lines
    .map((l, idx) => (idx === 0 ? l : sanitizeContinuationLine(l)))
    .join("\n");
}

async function verifyDocxFile(filePath, { expectedQuestions = null } = {}) {
  const buffer = fs.readFileSync(filePath);
  const { questions, mammothMessages } = await parseDocxBuffer(buffer);
  const errors = [];
  const warnings = [];

  for (const msg of mammothMessages) {
    if (msg.type === "error") {
      errors.push(`Mammoth error: ${msg.message}`);
    } else if (msg.type === "warning") {
      warnings.push(`Mammoth warning: ${msg.message}`);
    }
  }

  if (questions.length === 0) {
    errors.push("Tidak ada soal yang berhasil diparse dari file .docx.");
  }

  if (expectedQuestions !== null && questions.length !== expectedQuestions.length) {
    errors.push(
      `Jumlah soal terparse (${questions.length}) tidak sesuai ekspektasi (${expectedQuestions.length}).`
    );
  }

  questions.forEach((draft, idx) => {
    const num = idx + 1;
    if (!draft.isValid) {
      errors.push(`Soal #${num} tidak valid: ${draft.warnings.join("; ")}`);
    } else if (draft.warnings.length > 0) {
      warnings.push(`Soal #${num} memiliki warning: ${draft.warnings.join("; ")}`);
    }

    if (draft.sourceNumber !== String(num)) {
      errors.push(
        `Nomor soal tidak berurutan pada indeks ${num}: ditemukan "${draft.sourceNumber}".`
      );
    }

    if (expectedQuestions && expectedQuestions[idx]) {
      const src = expectedQuestions[idx];
      if (draft.questionText !== normalizeForCompare(src.questionText, { isStem: true })) {
        errors.push(`Soal #${num} (${src.id}): teks soal berubah setelah round-trip .docx.`);
      }
      if (draft.optionA !== normalizeForCompare(src.options.A)) {
        errors.push(`Soal #${num} (${src.id}): opsi A berubah setelah round-trip .docx.`);
      }
      if (draft.optionB !== normalizeForCompare(src.options.B)) {
        errors.push(`Soal #${num} (${src.id}): opsi B berubah setelah round-trip .docx.`);
      }
      if (draft.optionC !== normalizeForCompare(src.options.C)) {
        errors.push(`Soal #${num} (${src.id}): opsi C berubah setelah round-trip .docx.`);
      }
      if (draft.optionD !== normalizeForCompare(src.options.D)) {
        errors.push(`Soal #${num} (${src.id}): opsi D berubah setelah round-trip .docx.`);
      }
      if (draft.correctOption !== src.correctOption) {
        errors.push(`Soal #${num} (${src.id}): kunci jawaban berubah setelah round-trip .docx.`);
      }
    }
  });

  return { parsedCount: questions.length, errors, warnings };
}

function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "check-docx": { type: "boolean", default: false },
      count: { type: "string", default: "25" },
      out: { type: "string", default: "./output" },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });

  if (values.help) {
    console.log(`Penggunaan:
  node verify.mjs [opsi]

Opsi:
  --check-docx       Generate paket .docx sementara lalu validasi dengan parser CBT
  --count <angka>    Jumlah soal per paket untuk uji --check-docx (default: 25)
  --out <direktori>  Direktori .docx yang ikut diperiksa bila ada (default: ./output)
  -h, --help         Tampilkan bantuan ini`);
    process.exit(0);
  }

  const count = Number(values.count);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`Nilai --count harus bilangan bulat positif (>= 1), diterima: "${values.count}".`);
  }

  return {
    checkDocx: values["check-docx"],
    count,
    outDir: path.resolve(process.cwd(), values.out),
  };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  let totalErrors = 0;
  let totalWarnings = 0;
  const globalIds = new Map();
  const validTargets = [];

  console.log("=== Verifikasi Materials & Bank Soal ===");

  for (const levelSlug of LEVEL_SLUGS) {
    const levelCfg = LEVEL_CONFIG[levelSlug];
    for (const subjectSlug of SUBJECT_SLUGS) {
      const subjectCfg = SUBJECT_CONFIG[subjectSlug];
      const pairLabel = `${levelSlug}/${subjectSlug}`;
      const matPath = path.join(
        __dirname,
        "materials",
        levelCfg.materialDir,
        `${subjectSlug}.json`
      );
      const bankPath = path.join(
        __dirname,
        "bank",
        levelCfg.bankDir,
        `${subjectSlug}.json`
      );

      if (!fs.existsSync(matPath)) {
        console.error(`[FAIL] ${pairLabel}: file materi hilang (${matPath})`);
        totalErrors += 1;
        continue;
      }

      let material;
      try {
        material = readJsonFile(matPath);
      } catch (err) {
        console.error(`[FAIL] ${pairLabel}: JSON materi rusak (${err.message})`);
        totalErrors += 1;
        continue;
      }

      const matRes = validateMaterial(material, levelCfg, subjectCfg);
      if (matRes.errors.length > 0) {
        console.error(`[FAIL] Materi ${pairLabel}:`);
        matRes.errors.forEach((e) => console.error(`  - ${e}`));
        totalErrors += matRes.errors.length;
      }

      if (!fs.existsSync(bankPath)) {
        console.error(`[FAIL] ${pairLabel}: file bank soal hilang (${bankPath})`);
        totalErrors += 1;
        continue;
      }

      let bank;
      try {
        bank = readJsonFile(bankPath);
      } catch (err) {
        console.error(`[FAIL] ${pairLabel}: JSON bank soal rusak (${err.message})`);
        totalErrors += 1;
        continue;
      }

      const bankRes = validateBank(bank, matRes.topicMap, levelCfg, subjectCfg, {
        strictCount: true,
      });

      for (const q of bank.questions ?? []) {
        if (q?.id) {
          if (globalIds.has(q.id)) {
            bankRes.errors.push(
              `ID soal "${q.id}" bentrok lintas file (sudah dipakai di ${globalIds.get(q.id)}).`
            );
          } else {
            globalIds.set(q.id, pairLabel);
          }
        }
      }

      if (bankRes.errors.length > 0) {
        console.error(`[FAIL] Bank ${pairLabel}:`);
        bankRes.errors.forEach((e) => console.error(`  - ${e}`));
        totalErrors += bankRes.errors.length;
      }

      if (matRes.errors.length === 0 && bankRes.errors.length === 0) {
        console.log(
          `[PASS] ${pairLabel}: ${matRes.topicMap.size} topik, ${bankRes.stats.total} soal (${bankRes.stats.mudah} mudah, ${bankRes.stats.menengah} menengah)`
        );
        validTargets.push({ levelSlug, subjectSlug });
      }
    }
  }

  // Verify existing .docx files in output directory if present
  if (fs.existsSync(opts.outDir)) {
    const existingDocx = fs
      .readdirSync(opts.outDir)
      .filter((f) => f.toLowerCase().endsWith(".docx"))
      .sort();

    if (existingDocx.length > 0) {
      console.log(`\n=== Verifikasi .docx di ${opts.outDir} ===`);
      for (const file of existingDocx) {
        const fullPath = path.join(opts.outDir, file);
        const res = await verifyDocxFile(fullPath);
        if (res.errors.length > 0 || res.warnings.length > 0) {
          console.error(`[FAIL] ${file} (${res.parsedCount} soal terparse):`);
          res.errors.forEach((e) => console.error(`  - [ERROR] ${e}`));
          res.warnings.forEach((w) => console.error(`  - [WARN] ${w}`));
          totalErrors += res.errors.length;
          totalWarnings += res.warnings.length;
        } else {
          console.log(`[PASS] ${file}: ${res.parsedCount} soal valid, 0 error, 0 warning`);
        }
      }
    }
  }

  // Optionally generate to temp dir and round-trip verify with exact CBT parser
  if (opts.checkDocx) {
    console.log(`\n=== Uji Round-Trip .docx (--check-docx, count=${opts.count}) ===`);
    if (validTargets.length === 0) {
      console.error("[FAIL] Tidak ada pasangan materi+bank valid untuk uji --check-docx.");
      totalErrors += 1;
    } else {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-qgen-"));
      try {
        for (const { levelSlug, subjectSlug } of validTargets) {
          const gen = await generateForTarget({
            baseDir: __dirname,
            outDir: tmpDir,
            levelSlug,
            subjectSlug,
            count: opts.count,
            difficulty: "mixed",
            seed: "verify-check-docx",
          });
          const res = await verifyDocxFile(gen.outputPath, {
            expectedQuestions: gen.selectedQuestions,
          });
          if (res.errors.length > 0 || res.warnings.length > 0) {
            console.error(`[FAIL] ${gen.fileName} (round-trip):`);
            res.errors.forEach((e) => console.error(`  - [ERROR] ${e}`));
            res.warnings.forEach((w) => console.error(`  - [WARN] ${w}`));
            totalErrors += res.errors.length;
            totalWarnings += res.warnings.length;
          } else {
            console.log(
              `[PASS] ${gen.fileName}: round-trip ${res.parsedCount}/${gen.totalQuestions} soal valid, 0 error, 0 warning`
            );
          }
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  }

  console.log(
    `\nRingkasan: ${totalErrors} error, ${totalWarnings} warning.`
  );
  if (totalErrors > 0 || totalWarnings > 0) {
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;

if (isDirectExecution) {
  main().catch((err) => {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  });
}
