#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Document, Packer, Paragraph, TextRun } from "docx";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const OPTION_KEYS = ["A", "B", "C", "D"];

export const LEVEL_CONFIG = {
  smp: {
    slug: "smp",
    targetExamLevel: "SMP",
    grade: 5,
    materialDir: "kelas-5",
    bankDir: "kelas-5-smp",
    label: "SMP (Materi Kelas 5 SD)",
  },
  sma: {
    slug: "sma",
    targetExamLevel: "SMA",
    grade: 8,
    materialDir: "kelas-8",
    bankDir: "kelas-8-sma",
    label: "SMA (Materi Kelas 8 SMP)",
  },
};

export const SUBJECT_CONFIG = {
  matematika: {
    slug: "matematika",
    code: "MATEMATIKA",
    label: "Matematika",
  },
  "bahasa-indonesia": {
    slug: "bahasa-indonesia",
    code: "BAHASA_INDONESIA",
    label: "Bahasa Indonesia",
  },
  "bahasa-inggris": {
    slug: "bahasa-inggris",
    code: "BAHASA_INGGRIS",
    label: "Bahasa Inggris",
  },
  ipas: {
    slug: "ipas",
    code: "IPAS",
    label: "IPAS",
  },
  "agama-islam": {
    slug: "agama-islam",
    code: "AGAMA_ISLAM",
    label: "Agama Islam",
  },
};

export const LEVEL_SLUGS = Object.keys(LEVEL_CONFIG);
export const SUBJECT_SLUGS = Object.keys(SUBJECT_CONFIG);
export const DIFFICULTIES = ["mixed", "mudah", "menengah"];

export const ARABIC_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
export const LATEX_RE =
  /\$\$[\s\S]+?\$\$|\$(?!\d+(?:[.,]\d+)?(?:\s|[.,;!?)]|$))[^$\n]+\$|\\\(|\\\)|\\\[|\\\]|\\(?:frac|dfrac|sqrt|times|div|cdot|sum|int|alpha|beta|gamma|theta|pi|leq|geq|neq|approx|left|right)\b/;
export const SUSPICIOUS_TYPO_RE = /[!?][0-9]|^!/;
export const LEADING_NUMBER_PREFIX_RE = /^\s*\d{1,4}\s*[.)]\s+/;
export const LEADING_OPTION_PREFIX_RE = /^\s*[A-Da-d]\s*[.)]\s+/;
export const PLACEHOLDER_RE = /\b(?:TODO|FIXME|TBD|XXX)\b/;

export function containsDisallowedMarkup(text) {
  if (typeof text !== "string") return null;
  if (ARABIC_RE.test(text)) return "mengandung aksara Arab (Unicode U+0600..U+06FF)";
  if (LATEX_RE.test(text)) return "mengandung sintaks LaTeX ($...$ atau \\cmd)";
  return null;
}

export function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

export function validateMaterial(material, expectedLevelCfg, expectedSubjectCfg) {
  const errors = [];
  const topicMap = new Map();

  if (!material || typeof material !== "object" || Array.isArray(material)) {
    return { errors: ["Struktur JSON materi harus berupa object."], topicMap };
  }

  if (material.targetExamLevel !== expectedLevelCfg.targetExamLevel) {
    errors.push(
      `targetExamLevel "${material.targetExamLevel}" tidak sesuai (harus "${expectedLevelCfg.targetExamLevel}").`
    );
  }
  if (material.grade !== expectedLevelCfg.grade) {
    errors.push(
      `grade "${material.grade}" tidak sesuai (harus ${expectedLevelCfg.grade}).`
    );
  }
  if (material.subject !== expectedSubjectCfg.code) {
    errors.push(
      `subject "${material.subject}" tidak sesuai (harus "${expectedSubjectCfg.code}").`
    );
  }
  if (typeof material.curriculum !== "string" || !material.curriculum.trim()) {
    errors.push("curriculum harus berupa string non-kosong.");
  }
  if (typeof material.subjectLabel !== "string" || !material.subjectLabel.trim()) {
    errors.push("subjectLabel harus berupa string non-kosong.");
  }
  if (!Array.isArray(material.topics) || material.topics.length === 0) {
    errors.push("topics harus berupa array non-kosong.");
    return { errors, topicMap };
  }

  for (let i = 0; i < material.topics.length; i++) {
    const t = material.topics[i];
    const prefix = `topics[${i}]`;
    if (!t || typeof t !== "object") {
      errors.push(`${prefix} bukan object valid.`);
      continue;
    }
    if (typeof t.topicId !== "string" || !t.topicId.trim()) {
      errors.push(`${prefix}.topicId wajib diisi.`);
      continue;
    }
    if (topicMap.has(t.topicId)) {
      errors.push(`Duplikat topicId "${t.topicId}".`);
    } else {
      topicMap.set(t.topicId, t);
    }

    if (typeof t.chapter !== "string" || !t.chapter.trim()) {
      errors.push(`${prefix} (${t.topicId}): chapter wajib diisi.`);
    }
    if (typeof t.summary !== "string" || !t.summary.trim()) {
      errors.push(`${prefix} (${t.topicId}): summary wajib diisi.`);
    }
    if (!Array.isArray(t.keyPoints) || t.keyPoints.length === 0) {
      errors.push(`${prefix} (${t.topicId}): keyPoints harus berupa array non-kosong.`);
    }

    for (const field of ["chapter", "summary"]) {
      const issue = containsDisallowedMarkup(t[field]);
      if (issue) errors.push(`${prefix}.${field} (${t.topicId}) ${issue}.`);
    }
    if (Array.isArray(t.keyPoints)) {
      for (let k = 0; k < t.keyPoints.length; k++) {
        if (typeof t.keyPoints[k] !== "string" || !t.keyPoints[k].trim()) {
          errors.push(`${prefix}.keyPoints[${k}] (${t.topicId}) harus string non-kosong.`);
        } else {
          const issue = containsDisallowedMarkup(t.keyPoints[k]);
          if (issue) errors.push(`${prefix}.keyPoints[${k}] (${t.topicId}) ${issue}.`);
        }
      }
    }
  }

  return { errors, topicMap };
}

export function validateBank(
  bank,
  topicMap,
  expectedLevelCfg,
  expectedSubjectCfg,
  { strictCount = false } = {}
) {
  const errors = [];
  const warnings = [];
  const seenIds = new Set();
  let mudah = 0;
  let menengah = 0;

  if (!bank || typeof bank !== "object" || Array.isArray(bank)) {
    return {
      errors: ["Struktur JSON bank soal harus berupa object."],
      warnings,
      stats: { total: 0, mudah: 0, menengah: 0 },
    };
  }

  if (bank.targetExamLevel !== expectedLevelCfg.targetExamLevel) {
    errors.push(
      `targetExamLevel "${bank.targetExamLevel}" tidak sesuai (harus "${expectedLevelCfg.targetExamLevel}").`
    );
  }
  if (bank.grade !== expectedLevelCfg.grade) {
    errors.push(
      `grade "${bank.grade}" tidak sesuai (harus ${expectedLevelCfg.grade}).`
    );
  }
  if (bank.subject !== expectedSubjectCfg.code) {
    errors.push(
      `subject "${bank.subject}" tidak sesuai (harus "${expectedSubjectCfg.code}").`
    );
  }
  if (!Array.isArray(bank.questions) || bank.questions.length === 0) {
    errors.push("questions harus berupa array non-kosong.");
    return {
      errors,
      warnings,
      stats: { total: 0, mudah: 0, menengah: 0 },
    };
  }

  for (let i = 0; i < bank.questions.length; i++) {
    const q = bank.questions[i];
    const label = q?.id ? `soal "${q.id}"` : `questions[${i}]`;

    if (!q || typeof q !== "object") {
      errors.push(`${label}: item bukan object valid.`);
      continue;
    }

    if (typeof q.id !== "string" || !q.id.trim()) {
      errors.push(`${label}: id wajib diisi.`);
    } else if (seenIds.has(q.id)) {
      errors.push(`Duplikat id soal "${q.id}".`);
    } else {
      seenIds.add(q.id);
    }

    if (typeof q.topicId !== "string" || !topicMap.has(q.topicId)) {
      errors.push(`${label}: topicId "${q.topicId}" tidak ditemukan di materials JSON.`);
    }

    if (q.difficulty === "mudah") {
      mudah += 1;
    } else if (q.difficulty === "menengah") {
      menengah += 1;
    } else {
      errors.push(`${label}: difficulty "${q.difficulty}" harus "mudah" atau "menengah".`);
    }

    if (typeof q.questionText !== "string" || !q.questionText.trim()) {
      errors.push(`${label}: questionText wajib diisi.`);
    } else {
      const markupIssue = containsDisallowedMarkup(q.questionText);
      if (markupIssue) errors.push(`${label}: questionText ${markupIssue}.`);
      if (LEADING_NUMBER_PREFIX_RE.test(q.questionText)) {
        errors.push(`${label}: questionText tidak boleh diawali prefix nomor soal ("1. ").`);
      }
      if (PLACEHOLDER_RE.test(q.questionText)) {
        errors.push(`${label}: questionText mengandung teks placeholder.`);
      }
    }

    if (!q.options || typeof q.options !== "object" || Array.isArray(q.options)) {
      errors.push(`${label}: options harus berupa object {A, B, C, D}.`);
    } else {
      const normalizedMap = new Map();
      for (const key of OPTION_KEYS) {
        const rawVal = q.options[key];
        if (typeof rawVal !== "string" || !rawVal.trim()) {
          errors.push(`${label}: opsi ${key} kosong atau bukan string.`);
          continue;
        }
        const trimmed = rawVal.trim();
        const markupIssue = containsDisallowedMarkup(trimmed);
        if (markupIssue) errors.push(`${label}: opsi ${key} ${markupIssue}.`);

        if (LEADING_OPTION_PREFIX_RE.test(trimmed)) {
          errors.push(`${label}: opsi ${key} tidak boleh diawali prefix huruf ("${key}. ").`);
        }
        if (SUSPICIOUS_TYPO_RE.test(trimmed)) {
          errors.push(
            `${label}: opsi ${key} mengandung karakter mencurigakan ("${trimmed}").`
          );
        }
        if (PLACEHOLDER_RE.test(trimmed)) {
          errors.push(`${label}: opsi ${key} mengandung teks placeholder.`);
        }

        const norm = trimmed.toLowerCase();
        if (normalizedMap.has(norm)) {
          errors.push(
            `${label}: opsi ${key} duplikat dengan opsi ${normalizedMap.get(norm)}.`
          );
        } else {
          normalizedMap.set(norm, key);
        }
      }
    }

    if (!OPTION_KEYS.includes(q.correctOption)) {
      errors.push(`${label}: correctOption "${q.correctOption}" harus A, B, C, atau D.`);
    }

    if (typeof q.explanation !== "string" || !q.explanation.trim()) {
      if (strictCount) {
        errors.push(`${label}: explanation wajib diisi.`);
      } else {
        warnings.push(`${label}: explanation kosong.`);
      }
    } else {
      const markupIssue = containsDisallowedMarkup(q.explanation);
      if (markupIssue) errors.push(`${label}: explanation ${markupIssue}.`);
    }
  }

  if (strictCount) {
    if (bank.questions.length !== 40) {
      errors.push(
        `Jumlah soal harus tepat 40, ditemukan ${bank.questions.length} soal.`
      );
    }
    if (mudah !== 20 || menengah !== 20) {
      errors.push(
        `Distribusi tingkat kesulitan harus 20 mudah + 20 menengah, ditemukan ${mudah} mudah + ${menengah} menengah.`
      );
    }
  }

  return {
    errors,
    warnings,
    stats: { total: bank.questions.length, mudah, menengah },
  };
}

export function createRng(seed) {
  if (seed === undefined || seed === null || String(seed).length === 0) {
    return () => crypto.randomInt(0, 0x100000000) / 0x100000000;
  }
  const digest = crypto.createHash("sha256").update(String(seed)).digest();
  let state = digest.readUInt32LE(0) || 1;
  // Mulberry32 PRNG for reproducible deterministic shuffling
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleArray(items, rng) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function selectQuestions(questions, { count, difficulty, seed, salt = "" }) {
  const effectiveSeed =
    seed !== undefined && seed !== null && String(seed).length > 0
      ? `${seed}:${salt}`
      : undefined;
  const rng = createRng(effectiveSeed);

  if (difficulty === "mudah" || difficulty === "menengah") {
    const pool = shuffleArray(
      questions.filter((q) => q.difficulty === difficulty),
      rng
    );
    const limit = Math.min(count, pool.length);
    return {
      selected: pool.slice(0, limit),
      cappedFrom: count > pool.length ? count : null,
      availablePoolSize: pool.length,
    };
  }

  const mudahPool = shuffleArray(
    questions.filter((q) => q.difficulty === "mudah"),
    rng
  );
  const menengahPool = shuffleArray(
    questions.filter((q) => q.difficulty === "menengah"),
    rng
  );

  const totalAvailable = mudahPool.length + menengahPool.length;
  const limit = Math.min(count, totalAvailable);
  const targetMudah = Math.ceil(limit / 2);
  const targetMenengah = Math.floor(limit / 2);

  const pickedMudah = mudahPool.slice(0, targetMudah);
  const pickedMenengah = menengahPool.slice(0, targetMenengah);

  let chosen = [...pickedMudah, ...pickedMenengah];
  if (chosen.length < limit) {
    const leftovers = [
      ...mudahPool.slice(pickedMudah.length),
      ...menengahPool.slice(pickedMenengah.length),
    ];
    chosen = chosen.concat(leftovers.slice(0, limit - chosen.length));
  }

  return {
    selected: shuffleArray(chosen, rng),
    cappedFrom: count > totalAvailable ? count : null,
    availablePoolSize: totalAvailable,
  };
}

function splitNonEmptyLines(text) {
  return String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Rewrites continuation lines (line index >= 1) that would otherwise be
 * misinterpreted by src/lib/docx-parser.ts as a new question number, option,
 * or answer marker (e.g. "1. Step one" -> "(1) Step one").
 */
export function sanitizeContinuationLine(line) {
  const numMatch = /^\s*(\d{1,4})\s*[.)]\s*(.*)$/.exec(line);
  if (numMatch) {
    return `(${numMatch[1]}) ${numMatch[2]}`.trim();
  }
  const optMatch = /^\s*([A-Da-d])\s*[.)]\s*(.*)$/.exec(line);
  if (optMatch) {
    return `(${optMatch[1]}) ${optMatch[2]}`.trim();
  }
  return line;
}

export function normalizeDocxStem(questionText) {
  const lines = splitNonEmptyLines(questionText);
  return lines.map((l, idx) => (idx === 0 ? l : sanitizeContinuationLine(l)));
}

export async function buildDocxBuffer(selectedQuestions) {
  const children = [];

  for (let i = 0; i < selectedQuestions.length; i++) {
    const q = selectedQuestions[i];
    const num = i + 1;
    const stemLines = normalizeDocxStem(q.questionText);

    children.push(
      new Paragraph({
        children: [new TextRun(`${num}. ${stemLines[0]}`)],
      })
    );
    for (let l = 1; l < stemLines.length; l++) {
      children.push(new Paragraph({ children: [new TextRun(stemLines[l])] }));
    }

    for (const key of OPTION_KEYS) {
      const optLines = splitNonEmptyLines(q.options[key]);
      children.push(
        new Paragraph({
          children: [new TextRun(`${key}. ${optLines[0]}`)],
        })
      );
      for (let l = 1; l < optLines.length; l++) {
        children.push(
          new Paragraph({
            children: [new TextRun(sanitizeContinuationLine(optLines[l]))],
          })
        );
      }
    }

    children.push(
      new Paragraph({
        children: [new TextRun(`Jawaban : ${q.correctOption}`)],
      })
    );

    if (i < selectedQuestions.length - 1) {
      children.push(new Paragraph({ children: [] }));
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}

export async function generateForTarget({
  baseDir = __dirname,
  outDir,
  levelSlug,
  subjectSlug,
  count,
  difficulty,
  seed,
}) {
  const levelCfg = LEVEL_CONFIG[levelSlug];
  const subjectCfg = SUBJECT_CONFIG[subjectSlug];
  if (!levelCfg) throw new Error(`Level tidak dikenal: "${levelSlug}"`);
  if (!subjectCfg) throw new Error(`Mapel tidak dikenal: "${subjectSlug}"`);

  const materialPath = path.join(
    baseDir,
    "materials",
    levelCfg.materialDir,
    `${subjectCfg.slug}.json`
  );
  const bankPath = path.join(
    baseDir,
    "bank",
    levelCfg.bankDir,
    `${subjectCfg.slug}.json`
  );

  if (!fs.existsSync(materialPath)) {
    throw new Error(`File materi tidak ditemukan: ${materialPath}`);
  }
  if (!fs.existsSync(bankPath)) {
    throw new Error(`File bank soal tidak ditemukan: ${bankPath}`);
  }

  const material = readJsonFile(materialPath);
  const bank = readJsonFile(bankPath);

  const matCheck = validateMaterial(material, levelCfg, subjectCfg);
  if (matCheck.errors.length > 0) {
    throw new Error(
      `Validasi materi gagal (${materialPath}):\n  - ${matCheck.errors.join("\n  - ")}`
    );
  }

  const bankCheck = validateBank(bank, matCheck.topicMap, levelCfg, subjectCfg);
  if (bankCheck.errors.length > 0) {
    throw new Error(
      `Validasi bank soal gagal (${bankPath}):\n  - ${bankCheck.errors.join("\n  - ")}`
    );
  }

  const { selected, cappedFrom, availablePoolSize } = selectQuestions(
    bank.questions,
    {
      count,
      difficulty,
      seed,
      salt: `${levelSlug}:${subjectSlug}`,
    }
  );

  if (cappedFrom !== null) {
    console.warn(
      `[WARN] ${levelSlug}-${subjectSlug}: --count ${cappedFrom} melebihi pool tersedia (${availablePoolSize}); menggunakan ${selected.length} soal.`
    );
  }

  fs.mkdirSync(outDir, { recursive: true });
  const fileName = `${levelSlug}-${subjectSlug}.docx`;
  const outputPath = path.join(outDir, fileName);
  const buffer = await buildDocxBuffer(selected);
  fs.writeFileSync(outputPath, buffer);

  let mudahCount = 0;
  let menengahCount = 0;
  const topicStats = new Map();

  selected.forEach((q, idx) => {
    if (q.difficulty === "mudah") mudahCount += 1;
    else if (q.difficulty === "menengah") menengahCount += 1;

    const topic = matCheck.topicMap.get(q.topicId);
    if (!topicStats.has(q.topicId)) {
      topicStats.set(q.topicId, {
        topicId: q.topicId,
        chapter: topic?.chapter ?? q.topicId,
        mudah: 0,
        menengah: 0,
        numbers: [],
      });
    }
    const entry = topicStats.get(q.topicId);
    entry[q.difficulty] += 1;
    entry.numbers.push(idx + 1);
  });

  return {
    fileName,
    outputPath,
    levelSlug,
    levelLabel: levelCfg.targetExamLevel,
    subjectSlug,
    subjectLabel: subjectCfg.label,
    totalQuestions: selected.length,
    mudahCount,
    menengahCount,
    topicCoverage: Array.from(topicStats.values()),
    selectedQuestions: selected,
  };
}

export function buildKisiKisiMarkdown(results, { count, difficulty, seed }) {
  const lines = [
    "# Kisi-Kisi Paket Soal Generated (.docx)",
    "",
    `- **Waktu Generate**: ${new Date().toISOString()}`,
    `- **Target Jumlah Soal per File**: ${count}`,
    `- **Mode Kesulitan**: \`${difficulty}\``,
    `- **Seed**: ${seed !== undefined && seed !== null && String(seed).length > 0 ? `\`${seed}\`` : "_acak (crypto random)_"}`,
    "",
    "## Ringkasan File `.docx`",
    "",
    "| File | Jenjang | Mata Pelajaran | Total Soal | Mudah | Menengah |",
    "| :--- | :--- | :--- | ---: | ---: | ---: |",
  ];

  for (const r of results) {
    lines.push(
      `| \`${r.fileName}\` | ${r.levelLabel} | ${r.subjectLabel} | ${r.totalQuestions} | ${r.mudahCount} | ${r.menengahCount} |`
    );
  }

  lines.push("", "## Cakupan Topik per Paket", "");

  for (const r of results) {
    lines.push(`### ${r.fileName} (${r.levelLabel} - ${r.subjectLabel})`, "");
    lines.push("| Topic ID | Bab / Topik | Mudah | Menengah | Total | Nomor Soal |");
    lines.push("| :--- | :--- | ---: | ---: | ---: | :--- |");

    const sortedTopics = [...r.topicCoverage].sort((a, b) =>
      a.topicId.localeCompare(b.topicId)
    );
    for (const t of sortedTopics) {
      const total = t.mudah + t.menengah;
      lines.push(
        `| \`${t.topicId}\` | ${t.chapter} | ${t.mudah} | ${t.menengah} | ${total} | ${t.numbers.join(", ")} |`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

function printHelp() {
  console.log(`Penggunaan:
  node generate.mjs [opsi]

Opsi:
  --level <smp|sma|all>                Jenjang target (default: all)
  --subject <mapel|all>                Mata pelajaran (default: all)
                                       Pilihan: ${SUBJECT_SLUGS.join(", ")}, all
  --count <angka>                      Jumlah soal per file (default: 25, maks sesuai bank)
  --difficulty <mixed|mudah|menengah>  Komposisi kesulitan (default: mixed)
  --seed <angka|teks>                  Seed acak deterministik (opsional)
  --out <direktori>                    Direktori output (default: ./output)
  -h, --help                           Tampilkan bantuan ini`);
}

function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      level: { type: "string", default: "all" },
      subject: { type: "string", default: "all" },
      count: { type: "string", default: "25" },
      difficulty: { type: "string", default: "mixed" },
      seed: { type: "string" },
      out: { type: "string", default: "./output" },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });

  if (values.help) {
    printHelp();
    process.exit(0);
  }

  const level = values.level.toLowerCase();
  if (level !== "all" && !LEVEL_CONFIG[level]) {
    throw new Error(
      `Nilai --level tidak valid: "${values.level}". Pilih: smp, sma, all.`
    );
  }

  const subject = values.subject.toLowerCase();
  if (subject !== "all" && !SUBJECT_CONFIG[subject]) {
    throw new Error(
      `Nilai --subject tidak valid: "${values.subject}". Pilih: ${SUBJECT_SLUGS.join(", ")}, all.`
    );
  }

  const count = Number(values.count);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(
      `Nilai --count harus bilangan bulat positif (>= 1), diterima: "${values.count}".`
    );
  }

  const difficulty = values.difficulty.toLowerCase();
  if (!DIFFICULTIES.includes(difficulty)) {
    throw new Error(
      `Nilai --difficulty tidak valid: "${values.difficulty}". Pilih: ${DIFFICULTIES.join(", ")}.`
    );
  }

  return {
    level,
    subject,
    count,
    difficulty,
    seed: values.seed,
    outDir: path.resolve(process.cwd(), values.out),
  };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const targetLevels = opts.level === "all" ? LEVEL_SLUGS : [opts.level];
  const targetSubjects = opts.subject === "all" ? SUBJECT_SLUGS : [opts.subject];

  const results = [];
  for (const levelSlug of targetLevels) {
    for (const subjectSlug of targetSubjects) {
      const res = await generateForTarget({
        baseDir: __dirname,
        outDir: opts.outDir,
        levelSlug,
        subjectSlug,
        count: opts.count,
        difficulty: opts.difficulty,
        seed: opts.seed,
      });
      results.push(res);
      console.log(
        `[OK] ${res.fileName} -> ${res.totalQuestions} soal (${res.mudahCount} mudah, ${res.menengahCount} menengah)`
      );
    }
  }

  const kisiPath = path.join(opts.outDir, "kisi-kisi.md");
  fs.writeFileSync(kisiPath, buildKisiKisiMarkdown(results, opts), "utf8");
  console.log(`[OK] Kisi-kisi ditulis ke ${kisiPath}`);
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
