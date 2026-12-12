import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

// ============================================================================
// 1. ENUMS
// ============================================================================

export const subjectCodeEnum = pgEnum("subject_code", ["IPA", "INF"]);

export const taskCategoryEnum = pgEnum("task_category", [
  "FORMATIF", // Penambah kecil pada nilai Lingkup Materi (LM)
  "SUMATIF_CLOSE", // Sumatif Lingkup Materi - Close Book
  "SUMATIF_OPEN", // Sumatif Lingkup Materi - Open Book
  "SAS", // Sumatif Akhir Semester (bobot 30%)
]);

export const storageFileKindEnum = pgEnum("storage_file_kind", [
  "SOAL_TUGAS", // Lampiran soal tugas reguler / asesmen
  "SOAL_REMEDIAL", // Bank soal khusus perbaikan / tugas pengganti
  "MATERI_JURNAL", // Bahan ajar / modul pendukung jurnal pertemuan
  "JAWABAN_SISWA", // Unggahan lembar jawaban siswa (opsional)
]);

export const remedialRequestTypeEnum = pgEnum("remedial_request_type", [
  "MISSING_MAKEUP", // Tugas terlewat -> minta tugas pengganti
  "SCORE_IMPROVEMENT", // Nilai sudah ada -> minta perbaikan nilai
]);

export const remedialStatusEnum = pgEnum("remedial_status", [
  "NONE", // Belum ada pengajuan perbaikan
  "REQUESTED", // Siswa mengajukan tugas pengganti / perbaikan
  "SENT", // Guru sudah mengirim soal (teks atau file dari SeaweedFS)
  "SUBMITTED", // Siswa sudah mengumpulkan hasil perbaikan
  "GRADED", // Nilai perbaikan sudah dikunci (kuota 1x habis)
]);

export const remedialCapPolicyEnum = pgEnum("remedial_cap_policy", [
  "CAP_AT_KKTP", // Nilai akhir perbaikan maksimal sebesar KKTP (75)
  "HIGHEST_RAW", // Ambil nilai tertinggi murni antara nilai awal vs perbaikan
]);

// ============================================================================
// 2. MASTER ROMBEL & SISWA (Single Source of Truth untuk Kelas 8 Multi-Mapel)
// ============================================================================

export const classes = pgTable(
  "classes",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(), // Contoh: "7A", "7B", "8A", "9A"
    gradeLevel: integer("grade_level").notNull(), // 7, 8, atau 9
    academicYear: text("academic_year").notNull(), // Contoh: "2026/2027"
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("class_name_year_idx").on(t.name, t.academicYear)],
);

export const students = pgTable(
  "students",
  {
    id: serial("id").primaryKey(),
    nisn: text("nisn").notNull().unique(),
    fullName: text("full_name").notNull(),
    classId: integer("class_id")
      .references(() => classes.id, { onDelete: "cascade" })
      .notNull(),
    pinCode: text("pin_code").notNull(), // 4-6 digit PIN portal siswa
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("students_class_idx").on(t.classId)],
);

// ============================================================================
// 3. PENGAMPUAN MAPEL PER KELAS (Memisahkan IPA Terpadu & Informatika)
// ============================================================================

export const classSubjects = pgTable(
  "class_subjects",
  {
    id: serial("id").primaryKey(),
    classId: integer("class_id")
      .references(() => classes.id, { onDelete: "cascade" })
      .notNull(),
    subjectCode: subjectCodeEnum("subject_code").notNull(), // 'IPA' | 'INF'
    subjectName: text("subject_name").notNull(), // "IPA Terpadu" | "Informatika"
    semester: integer("semester").notNull(), // 1 atau 2

    // Parameter Penilaian Kurikulum
    kktp: integer("kktp").default(75).notNull(),
    slmWeight: integer("slm_weight").default(70).notNull(), // Bobot rata-rata LM (%)
    sasWeight: integer("sas_weight").default(30).notNull(), // Bobot SAS (%)
    formativeMaxBonus: real("formative_max_bonus").default(5).notNull(), // Maks penambah kecil dari formatif per LM

    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("class_subject_sem_idx").on(
      t.classId,
      t.subjectCode,
      t.semester,
    ),
  ],
);

// ============================================================================
// 4. LINGKUP MATERI (LM)
// ============================================================================

export const learningScopes = pgTable(
  "learning_scopes",
  {
    id: serial("id").primaryKey(),
    classSubjectId: integer("class_subject_id")
      .references(() => classSubjects.id, { onDelete: "cascade" })
      .notNull(),
    scopeNumber: integer("scope_number").notNull(), // 1, 2, 3, dst.
    title: text("title").notNull(), // Contoh: "Sistem Pencernaan" / "Berpikir Komputasional"
    description: text("description"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("scope_subject_num_idx").on(t.classSubjectId, t.scopeNumber),
  ],
);

// ============================================================================
// 5. KATALOG PENYIMPANAN FILE SEAWEEDFS (Reusable untuk Tugas, Jurnal & Remedial)
// ============================================================================

export const storageFiles = pgTable(
  "storage_files",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(), // Nama ramah pencarian, misal: "Soal Remedial LM1 IPA 8"
    kind: storageFileKindEnum("kind").default("SOAL_TUGAS").notNull(),
    subjectCode: subjectCodeEnum("subject_code"), // 'IPA' | 'INF' | null (umum)
    gradeLevel: integer("grade_level"), // 7, 8, atau 9
    objectKey: text("object_key").notNull().unique(), // Path di bucket SeaweedFS: "IPA/8A/IPA-8A-LM1-F01.webp"
    mimeType: text("mime_type").notNull(), // "application/pdf" atau "image/webp"
    fileSize: integer("file_size").notNull(), // Ukuran dalam bytes
    uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  },
  (t) => [
    index("storage_files_filter_idx").on(t.subjectCode, t.gradeLevel, t.kind),
  ],
);

// ============================================================================
// 6. JURNAL MENGAJAR & RENCANA PERTEMUAN BERIKUTNYA
// ============================================================================

export const teachingJournals = pgTable(
  "teaching_journals",
  {
    id: serial("id").primaryKey(),
    classSubjectId: integer("class_subject_id")
      .references(() => classSubjects.id, { onDelete: "cascade" })
      .notNull(),
    meetingNumber: integer("meeting_number").notNull(),
    meetingDate: timestamp("meeting_date").notNull(),

    // Progres Pertemuan Saat Ini
    topicCovered: text("topic_covered").notNull(),
    activityNotes: text("activity_notes"), // Catatan kelas, kendala, refleksi

    // Rencana Pertemuan yang Akan Datang (Tampil di Portal Siswa)
    nextMeetingPlan: text("next_meeting_plan").notNull(),
    nextMeetingPrep: text("next_meeting_prep"), // Alat/bahan praktikum atau modul yang perlu dibawa

    materialFileId: integer("material_file_id").references(
      () => storageFiles.id,
      {
        onDelete: "set null",
      },
    ),
    isPublished: boolean("is_published").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("journal_subject_meeting_idx").on(
      t.classSubjectId,
      t.meetingNumber,
    ),
  ],
);

// ============================================================================
// 7. TUGAS & ASESMEN DENGAN KODE TUGAS UNIK
// ============================================================================

export const assignments = pgTable(
  "assignments",
  {
    id: serial("id").primaryKey(),
    classSubjectId: integer("class_subject_id")
      .references(() => classSubjects.id, { onDelete: "cascade" })
      .notNull(),
    scopeId: integer("scope_id").references(() => learningScopes.id, {
      onDelete: "set null",
    }), // Null khusus kategori 'SAS'
    journalId: integer("journal_id").references(() => teachingJournals.id, {
      onDelete: "set null",
    }), // Pertemuan saat tugas diberikan

    taskCode: text("task_code").notNull().unique(), // Contoh: "IPA-8A-LM1-F01"
    title: text("title").notNull(),
    description: text("description").notNull(), // Keterangan detail tugas/asesmen
    category: taskCategoryEnum("category").notNull(),
    maxScore: real("max_score").default(100).notNull(),
    dueDate: timestamp("due_date"),

    // Lampiran Soal Utama dari SeaweedFS (Foto / PDF)
    attachmentFileId: integer("attachment_file_id").references(
      () => storageFiles.id,
      {
        onDelete: "set null",
      },
    ),

    // Pengaturan Perbaikan / Tugas Pengganti Bawaan
    remedialCapPolicy: remedialCapPolicyEnum("remedial_cap_policy")
      .default("CAP_AT_KKTP")
      .notNull(),
    defaultRemedialText: text("default_remedial_text"),
    defaultRemedialFileId: integer("default_remedial_file_id").references(
      () => storageFiles.id,
      { onDelete: "set null" },
    ),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("assignments_subject_scope_idx").on(t.classSubjectId, t.scopeId),
  ],
);

// ============================================================================
// 8. NILAI SISWA PER ITEM TUGAS (Mengunci Kuota 1x Perbaikan)
// ============================================================================

export const studentScores = pgTable(
  "student_scores",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .references(() => assignments.id, { onDelete: "cascade" })
      .notNull(),
    studentId: integer("student_id")
      .references(() => students.id, { onDelete: "cascade" })
      .notNull(),

    // Nilai Awal vs Nilai Perbaikan vs Nilai Final
    initialScore: real("initial_score"), // Null jika tugas terlewat / belum dinilai
    remedialScore: real("remedial_score"), // Diisi setelah perbaikan dinilai
    finalScore: real("final_score"), // Nilai sah yang masuk kalkulasi LM / SAS

    isMissing: boolean("is_missing").default(true).notNull(), // True = siswa terlewat tugas ini

    // Kunci Kuota Perbaikan (Maksimal 1x per item nilai)
    remedialUsed: boolean("remedial_used").default(false).notNull(),
    remedialStatus: remedialStatusEnum("remedial_status")
      .default("NONE")
      .notNull(),

    teacherFeedback: text("teacher_feedback"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("assignment_student_idx").on(t.assignmentId, t.studentId),
    index("student_scores_remedial_idx").on(t.remedialStatus),
  ],
);

// ============================================================================
// 9. PENGAJUAN & PENGIRIMAN TUGAS PENGGANTI / PERBAIKAN (1-to-1 = Maks 1x)
// ============================================================================

export const remedialAttempts = pgTable("remedial_attempts", {
  id: serial("id").primaryKey(),
  scoreId: integer("score_id")
    .references(() => studentScores.id, { onDelete: "cascade" })
    .notNull()
    .unique(), // UNIQUE menjamin setiap nilai hanya bisa diperbaiki 1 kali

  requestType: remedialRequestTypeEnum("request_type").notNull(),
  studentReason: text("student_reason").notNull(), // Alasan terlewat / minta perbaikan

  // Soal yang dikirim guru (bisa teks, file dari SeaweedFS, atau keduanya)
  instructionText: text("instruction_text"),
  storageFileId: integer("storage_file_id").references(() => storageFiles.id, {
    onDelete: "set null",
  }),

  // Pengumpulan jawaban dari siswa (opsional)
  studentSubmissionNote: text("student_submission_note"),
  studentSubmissionFileId: integer("student_submission_file_id").references(
    () => storageFiles.id,
    { onDelete: "set null" },
  ),

  requestedAt: timestamp("requested_at").defaultNow().notNull(),
  sentAt: timestamp("sent_at"),
  submittedAt: timestamp("submitted_at"),
  gradedAt: timestamp("graded_at"),
});

// ============================================================================
// 10. DRIZZLE RELATIONS (Untuk Relational Queries db.query.*)
// ============================================================================

export const classesRelations = relations(classes, ({ many }) => ({
  students: many(students),
  classSubjects: many(classSubjects),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  class: one(classes, {
    fields: [students.classId],
    references: [classes.id],
  }),
  scores: many(studentScores),
}));

export const classSubjectsRelations = relations(
  classSubjects,
  ({ one, many }) => ({
    class: one(classes, {
      fields: [classSubjects.classId],
      references: [classes.id],
    }),
    learningScopes: many(learningScopes),
    teachingJournals: many(teachingJournals),
    assignments: many(assignments),
  }),
);

export const learningScopesRelations = relations(
  learningScopes,
  ({ one, many }) => ({
    classSubject: one(classSubjects, {
      fields: [learningScopes.classSubjectId],
      references: [classSubjects.id],
    }),
    assignments: many(assignments),
  }),
);

export const teachingJournalsRelations = relations(
  teachingJournals,
  ({ one, many }) => ({
    classSubject: one(classSubjects, {
      fields: [teachingJournals.classSubjectId],
      references: [classSubjects.id],
    }),
    materialFile: one(storageFiles, {
      fields: [teachingJournals.materialFileId],
      references: [storageFiles.id],
    }),
    assignments: many(assignments),
  }),
);

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  classSubject: one(classSubjects, {
    fields: [assignments.classSubjectId],
    references: [classSubjects.id],
  }),
  scope: one(learningScopes, {
    fields: [assignments.scopeId],
    references: [learningScopes.id],
  }),
  journal: one(teachingJournals, {
    fields: [assignments.journalId],
    references: [teachingJournals.id],
  }),
  attachmentFile: one(storageFiles, {
    fields: [assignments.attachmentFileId],
    references: [storageFiles.id],
  }),
  defaultRemedialFile: one(storageFiles, {
    fields: [assignments.defaultRemedialFileId],
    references: [storageFiles.id],
  }),
  scores: many(studentScores),
}));

export const studentScoresRelations = relations(studentScores, ({ one }) => ({
  assignment: one(assignments, {
    fields: [studentScores.assignmentId],
    references: [assignments.id],
  }),
  student: one(students, {
    fields: [studentScores.studentId],
    references: [students.id],
  }),
  remedialAttempt: one(remedialAttempts, {
    fields: [studentScores.id],
    references: [remedialAttempts.scoreId],
  }),
}));

export const remedialAttemptsRelations = relations(
  remedialAttempts,
  ({ one }) => ({
    score: one(studentScores, {
      fields: [remedialAttempts.scoreId],
      references: [studentScores.id],
    }),
    storageFile: one(storageFiles, {
      fields: [remedialAttempts.storageFileId],
      references: [storageFiles.id],
    }),
    studentSubmissionFile: one(storageFiles, {
      fields: [remedialAttempts.studentSubmissionFileId],
      references: [storageFiles.id],
    }),
  }),
);

// ============================================================================
// 11. INFERRED TYPESCRIPT TYPES
// ============================================================================

export type ClassRow = typeof classes.$inferSelect;
export type StudentRow = typeof students.$inferSelect;
export type ClassSubjectRow = typeof classSubjects.$inferSelect;
export type LearningScopeRow = typeof learningScopes.$inferSelect;
export type StorageFileRow = typeof storageFiles.$inferSelect;
export type TeachingJournalRow = typeof teachingJournals.$inferSelect;
export type AssignmentRow = typeof assignments.$inferSelect;
export type StudentScoreRow = typeof studentScores.$inferSelect;
export type RemedialAttemptRow = typeof remedialAttempts.$inferSelect;
