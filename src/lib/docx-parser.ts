import crypto from "node:crypto";
import { OPTION_KEYS, type OptionKey } from "@/lib/constants";

export interface ParsedQuestionDraft {
  tempId: string;
  sourceNumber: string | null;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionKey | "";
  warnings: string[];
  isValid: boolean;
}

interface ListFrame {
  tag: "ol" | "ul";
  type: string;
  counter: number;
  olDepth: number;
}

const NAMED_ENTITIES: Record<string, string> = {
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

function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (full, entity: string) => {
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

function indexToAlpha(index: number, lowercase: boolean): string {
  let n = Math.max(1, index);
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode((lowercase ? 97 : 65) + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function formatListMarker(frame: ListFrame): string {
  if (frame.type === "A") return `${indexToAlpha(frame.counter, false)}. `;
  if (frame.type === "a") return `${indexToAlpha(frame.counter, true)}. `;
  return `${frame.counter}. `;
}

function parseAttr(tagStr: string, name: string): string | null {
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

/**
 * Converts mammoth HTML output into ordered plain-text lines, reconstructing
 * Word <ol><li> question numbers and nested option letters cleanly.
 */
export function htmlToLogicalLines(html: string): string[] {
  if (!html) return [];

  const lines: string[] = [];
  const listStack: ListFrame[] = [];
  let currentLine = "";
  let pendingListPrefix: string | null = null;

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
            // Nested Word option lists often omit the HTML type attribute.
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

interface DraftBuilder {
  sourceNumber: string | null;
  questionLines: string[];
  options: Record<OptionKey, string>;
  hasSeenOption: boolean;
  lastOptionKey: OptionKey | null;
  correctOption: OptionKey | "";
  rawInvalidAnswer: string | null;
  hasSeenAnswer: boolean;
}

function createDraftBuilder(sourceNumber: string | null): DraftBuilder {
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

function hasDraftContent(builder: DraftBuilder): boolean {
  return (
    builder.questionLines.length > 0 ||
    builder.hasSeenOption ||
    builder.hasSeenAnswer
  );
}

function finalizeDraft(builder: DraftBuilder): ParsedQuestionDraft {
  const questionText = builder.questionLines.join("\n").trim();
  const optionA = builder.options.A.trim();
  const optionB = builder.options.B.trim();
  const optionC = builder.options.C.trim();
  const optionD = builder.options.D.trim();

  const optionMap: Record<OptionKey, string> = {
    A: optionA,
    B: optionB,
    C: optionC,
    D: optionD,
  };

  const warnings: string[] = [];
  let isValid = true;

  if (!questionText) {
    warnings.push("Teks soal kosong.");
    isValid = false;
  }

  const seenTexts = new Map<string, OptionKey[]>();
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
      warnings.push(
        `Teks opsi duplikat pada pilihan ${keys.join(" dan ")}.`
      );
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

function parseAnswerLine(line: string): { matched: boolean; raw: string } {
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

/**
 * Parses logical plain-text lines into validated multiple-choice question drafts.
 */
export function parseQuestionLines(lines: string[]): ParsedQuestionDraft[] {
  const drafts: ParsedQuestionDraft[] = [];
  let current: DraftBuilder | null = null;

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
      if (OPTION_KEYS.includes(cleaned as OptionKey)) {
        current.correctOption = cleaned as OptionKey;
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
      const key = optionMatch[1].toUpperCase() as OptionKey;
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

/**
 * Parses a .docx file buffer into question drafts using mammoth HTML conversion.
 */
export async function parseDocxBuffer(
  buffer: Buffer
): Promise<{ questions: ParsedQuestionDraft[]; totalBlocks: number }> {
  const { default: mammoth } = await import("mammoth");
  const result = await mammoth.convertToHtml({ buffer });
  const lines = htmlToLogicalLines(result.value);
  const questions = parseQuestionLines(lines);
  return {
    questions,
    totalBlocks: lines.length,
  };
}
