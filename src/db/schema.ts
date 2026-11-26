import {
  sqliteTable,
  integer,
  text,
  real,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { ExamLevel, OptionKey, SubjectCode, ViolationType } from "@/lib/constants";

export type ExamSessionStatus = "IN_PROGRESS" | "SUBMITTED";

export const admins = sqliteTable("admins", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const questions = sqliteTable(
  "questions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    level: text("level").$type<ExamLevel>().notNull(),
    subject: text("subject").$type<SubjectCode>().notNull(),
    questionText: text("question_text").notNull(),
    optionA: text("option_a").notNull(),
    optionB: text("option_b").notNull(),
    optionC: text("option_c").notNull(),
    optionD: text("option_d").notNull(),
    correctOption: text("correct_option").$type<OptionKey>().notNull(),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (table) => [
    index("idx_questions_level_subject_archived").on(
      table.level,
      table.subject,
      table.isArchived
    ),
  ]
);

export const examTokens = sqliteTable("exam_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  label: text("label").notNull(),
  level: text("level").$type<ExamLevel>().notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(90),
  questionsPerSubject: integer("questions_per_subject").notNull().default(10),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  expiresAt: integer("expires_at"),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const examSessions = sqliteTable(
  "exam_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tokenId: integer("token_id")
      .notNull()
      .references(() => examTokens.id),
    level: text("level").$type<ExamLevel>().notNull(),
    studentName: text("student_name").notNull(),
    originSchool: text("origin_school").notNull(),
    normalizedName: text("normalized_name").notNull(),
    normalizedSchool: text("normalized_school").notNull(),
    resumeCode: text("resume_code").notNull(),
    sessionSecret: text("session_secret"),
    takeoverUnlocked: integer("takeover_unlocked", { mode: "boolean" })
      .notNull()
      .default(false),
    status: text("status").$type<ExamSessionStatus>().notNull().default("IN_PROGRESS"),
    startedAt: integer("started_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    expiresAt: integer("expires_at").notNull(),
    submittedAt: integer("submitted_at"),
    violationCount: integer("violation_count").notNull().default(0),
    lockedUntil: integer("locked_until"),
    totalScore: real("total_score"),
    correctCount: integer("correct_count"),
    subjectScoresJson: text("subject_scores_json"),
    ipAddress: text("ip_address").notNull(),
    userAgent: text("user_agent").notNull(),
  },
  (table) => [
    uniqueIndex("idx_exam_sessions_identity").on(
      table.tokenId,
      table.normalizedName,
      table.normalizedSchool
    ),
    index("idx_exam_sessions_status").on(table.status),
  ]
);

export const sessionQuestions = sqliteTable(
  "session_questions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: integer("session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    questionId: integer("question_id").references(() => questions.id, {
      onDelete: "set null",
    }),
    subject: text("subject").$type<SubjectCode>().notNull(),
    orderIndex: integer("order_index").notNull(),
    questionTextSnapshot: text("question_text_snapshot").notNull(),
    optionsSnapshotJson: text("options_snapshot_json").notNull(),
    correctOptionSnapshot: text("correct_option_snapshot").$type<OptionKey>().notNull(),
    optionOrderJson: text("option_order_json").notNull(),
    selectedOption: text("selected_option").$type<OptionKey>(),
    isCorrect: integer("is_correct", { mode: "boolean" }),
    answeredAt: integer("answered_at"),
  },
  (table) => [
    uniqueIndex("idx_session_questions_order").on(table.sessionId, table.orderIndex),
    index("idx_session_questions_subject").on(table.sessionId, table.subject),
  ]
);

export const violationLogs = sqliteTable(
  "violation_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: integer("session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    type: text("type").$type<ViolationType>().notNull(),
    detail: text("detail"),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (table) => [index("idx_violation_logs_session").on(table.sessionId, table.createdAt)]
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
