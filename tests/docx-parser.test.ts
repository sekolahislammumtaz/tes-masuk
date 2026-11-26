import { describe, it, expect, vi, afterEach } from "vitest";
import mammoth from "mammoth";
import {
  htmlToLogicalLines,
  parseQuestionLines,
  parseDocxBuffer,
} from "@/lib/docx-parser";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("docx-parser", () => {
  it("parses standard format with tolerant spacing and flags suspicious typo warnings without invalidating", () => {
    const lines = [
      "1. Berapakah hasil dari 3 x 6?",
      "A. 15",
      "B. 16",
      "C.!7",
      "D.18",
      "Jawaban : D",
    ];

    const drafts = parseQuestionLines(lines);
    expect(drafts).toHaveLength(1);

    const q = drafts[0];
    expect(q.tempId).toBeTruthy();
    expect(q.sourceNumber).toBe("1");
    expect(q.questionText).toBe("Berapakah hasil dari 3 x 6?");
    expect(q.optionA).toBe("15");
    expect(q.optionB).toBe("16");
    expect(q.optionC).toBe("!7");
    expect(q.optionD).toBe("18");
    expect(q.correctOption).toBe("D");
    expect(q.isValid).toBe(true);
    expect(q.warnings.some((w) => w.includes("!7"))).toBe(true);
  });

  it("handles multiline question stem and invalid answer (Jawaban: Z) by marking isValid = false", () => {
    const lines = [
      "2) Perhatikan kalimat berikut dengan saksama!",
      "Ibu pergi ke pasar membeli buah-buahan segar.",
      "Sinonim kata 'segar' pada kalimat tersebut adalah...",
      "a. layu",
      "b. busuk",
      "c) bugar",
      "d) kering",
      "Jawaban: Z",
    ];

    const drafts = parseQuestionLines(lines);
    expect(drafts).toHaveLength(1);

    const q = drafts[0];
    expect(q.sourceNumber).toBe("2");
    expect(q.questionText).toBe(
      [
        "Perhatikan kalimat berikut dengan saksama!",
        "Ibu pergi ke pasar membeli buah-buahan segar.",
        "Sinonim kata 'segar' pada kalimat tersebut adalah...",
      ].join("\n")
    );
    expect(q.optionA).toBe("layu");
    expect(q.optionB).toBe("busuk");
    expect(q.optionC).toBe("bugar");
    expect(q.optionD).toBe("kering");
    expect(q.correctOption).toBe("");
    expect(q.isValid).toBe(false);
    expect(q.warnings.length).toBeGreaterThan(0);
  });

  it("reconstructs Word automatic <ol><li> nested lists and HTML entities into a valid draft", () => {
    const html = `
      <ol>
        <li>
          Hasil dari 5 &times; (4 &ndash; 1) &amp; &quot;uji&quot; adalah&hellip;
          <ol type="A">
            <li>10</li>
            <li>12</li>
            <li>15</li>
            <li>20</li>
          </ol>
          <p>Kunci : C</p>
        </li>
      </ol>
    `;

    const lines = htmlToLogicalLines(html);
    expect(lines).toEqual([
      '1. Hasil dari 5 × (4 – 1) & "uji" adalah…',
      "A. 10",
      "B. 12",
      "C. 15",
      "D. 20",
      "Kunci : C",
    ]);

    const drafts = parseQuestionLines(lines);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      sourceNumber: "1",
      questionText: 'Hasil dari 5 × (4 – 1) & "uji" adalah…',
      optionA: "10",
      optionB: "12",
      optionC: "15",
      optionD: "20",
      correctOption: "C",
      isValid: true,
      warnings: [],
    });
  });

  it("reconstructs nested <ol> without type attribute and <br> line breaks inside <p>", () => {
    const html = `
      <ol start="3">
        <li>
          <p>Baris pertama soal<br />Baris kedua soal</p>
          <ol>
            <li>Opsi satu</li>
            <li>Opsi dua</li>
            <li>Opsi tiga</li>
            <li>Opsi empat</li>
          </ol>
        </li>
      </ol>
      <p>Jawaban: b</p>
    `;

    const lines = htmlToLogicalLines(html);
    const drafts = parseQuestionLines(lines);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      sourceNumber: "3",
      questionText: "Baris pertama soal\nBaris kedua soal",
      optionA: "Opsi satu",
      optionB: "Opsi dua",
      optionC: "Opsi tiga",
      optionD: "Opsi empat",
      correctOption: "B",
      isValid: true,
    });
  });

  it("warns on duplicate options and marks missing options invalid", () => {
    const drafts = parseQuestionLines([
      "1. Soal duplikat",
      "A. Sama",
      "B. Sama",
      "C. Beda",
      "D. Lain",
      "Jawaban: A",
      "2. Soal kurang opsi",
      "A. Hanya A",
      "B. Hanya B",
      "Jawaban: A",
    ]);

    expect(drafts).toHaveLength(2);
    expect(drafts[0].isValid).toBe(true);
    expect(drafts[0].warnings.some((w) => /duplikat/i.test(w))).toBe(true);

    expect(drafts[1].isValid).toBe(false);
    expect(drafts[1].optionC).toBe("");
    expect(drafts[1].optionD).toBe("");
    expect(drafts[1].warnings.some((w) => /Opsi C/i.test(w))).toBe(true);
    expect(drafts[1].warnings.some((w) => /Opsi D/i.test(w))).toBe(true);
  });

  it("parseDocxBuffer converts buffer via mammoth and returns drafts with totalBlocks", async () => {
    const spy = vi.spyOn(mammoth, "convertToHtml").mockResolvedValue({
      value:
        "<p>1. Ibu kota Indonesia saat ini adalah...</p><p>A. Bandung</p><p>B. Jakarta</p><p>C. Surabaya</p><p>D. Medan</p><p>Jawaban: B</p>",
      messages: [],
    });

    const result = await parseDocxBuffer(Buffer.from("fake-docx"));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.totalBlocks).toBe(6);
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0]).toMatchObject({
      sourceNumber: "1",
      questionText: "Ibu kota Indonesia saat ini adalah...",
      optionB: "Jakarta",
      correctOption: "B",
      isValid: true,
    });
  });
});
