# Question Generator Data Schema

## 1. Material Database (`materials/kelas-{5|8}/<subject>.json`)
```json
{
  "targetExamLevel": "SMP", // "SMP" for kelas-5, "SMA" for kelas-8
  "grade": 5,               // 5 or 8
  "curriculum": "Kurikulum Merdeka",
  "subject": "MATEMATIKA",  // MATEMATIKA | BAHASA_INDONESIA | BAHASA_INGGRIS | IPAS | AGAMA_ISLAM
  "subjectLabel": "Matematika",
  "sources": [
    { "title": "...", "url": "..." }
  ],
  "topics": [
    {
      "topicId": "k5-mtk-01",
      "chapter": "Bab 1: Bilangan Cacah sampai 100.000",
      "summary": "Ringkasan materi inti...",
      "keyPoints": ["...", "..."]
    }
  ]
}
```

## 2. Question Bank (`bank/kelas-{5-smp|8-sma}/<subject>.json`)
Each bank file MUST contain **40 questions** (`20` with `"difficulty": "mudah"` and `20` with `"difficulty": "menengah"`).
```json
{
  "targetExamLevel": "SMP",
  "grade": 5,
  "subject": "MATEMATIKA",
  "questions": [
    {
      "id": "smp-mtk-001",
      "topicId": "k5-mtk-01",
      "difficulty": "mudah",
      "questionText": "Nilai tempat angka 7 pada bilangan 47.520 adalah ...",
      "options": {
        "A": "Puluh ribuan",
        "B": "Ribuan",
        "C": "Ratusan",
        "D": "Puluhan"
      },
      "correctOption": "B",
      "explanation": "Angka 7 menempati posisi ribuan (7.000)."
    }
  ]
}
```

## Strict Content Rules (CBT Importer Compatibility)
- **Plain text ONLY**: NO images, NO LaTeX (`$...$`), NO Unicode math blocks or Arabic script (`\u0600-\u06FF`). Write fractions as `3/4`, exponents in plain text like `2 pangkat 3` or `2^3`, degrees as `derajat` or `°`, and Islamic/Arabic terms in Indonesian transliteration (e.g., `Al-Ma'un`, `Al-Qawiyyu`, `tawakal`, `ikhlas`).
- **Self-contained**: Every question stands completely alone (no shared passage across multiple numbers).
- **4 distinct options (`A`–`D`)**: All 4 options must be non-empty and unique (`A !== B !== C !== D` after trimming/lowercasing).
- **No leading option/number prefixes** inside `questionText` or `options.A..D` (the `.docx` generator adds `1. `, `A. `, `Jawaban : X` automatically).
- **Verified accuracy**: Double-check every math calculation, grammar rule, science/social fact, and Islamic studies answer!
