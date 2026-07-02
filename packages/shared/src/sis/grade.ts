import { z } from 'zod';
import { isoDate, objectIdSchema } from './common';

/**
 * Letter grades on a 4.0 scale, best-to-worst. Every letter carries GPA weight (F = 0.0 still
 * counts). Non-GPA marks (W withdrawn, I incomplete) are deliberately out of scope for now — they
 * add a resolution lifecycle we don't need yet. See CLAUDE.md "Phase 4".
 */
export const GRADE_LETTERS = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F'] as const;
export type GradeLetter = (typeof GRADE_LETTERS)[number];

/** Letter → grade points (the institutional grade scale). */
export const GRADE_POINTS: Record<GradeLetter, number> = {
  A: 4.0,
  'A-': 3.7,
  'B+': 3.3,
  B: 3.0,
  'B-': 2.7,
  'C+': 2.3,
  C: 2.0,
  'C-': 1.7,
  'D+': 1.3,
  D: 1.0,
  F: 0.0,
};

export function gradePoints(letter: GradeLetter): number {
  return GRADE_POINTS[letter];
}

/** A grade is passing if it earns any points (i.e. not an F). Used for prerequisite-by-completion. */
export function isPassing(letter: GradeLetter): boolean {
  return gradePoints(letter) > 0;
}

/** Credit-weighted GPA over graded items, rounded to two decimals. 0 when there are no credits. */
export function computeGpa(items: { points: number; credits: number }[]): number {
  const totalCredits = items.reduce((sum, i) => sum + i.credits, 0);
  if (totalCredits === 0) return 0;
  const weighted = items.reduce((sum, i) => sum + i.points * i.credits, 0);
  return Math.round((weighted / totalCredits) * 100) / 100;
}

/**
 * Grade lifecycle. Faculty `submit` (and may correct while submitted); a Registrar `publish`es,
 * after which the grade is immutable and counts toward the transcript/GPA (append-only history).
 */
export const GRADE_STATUSES = ['submitted', 'published'] as const;
export type GradeStatus = (typeof GRADE_STATUSES)[number];

/** Faculty enters/updates a single student's grade for one of their enrollments. */
export const gradeSubmitSchema = z
  .object({ enrollmentId: objectIdSchema, letter: z.enum(GRADE_LETTERS) })
  .strict();

export const gradeViewSchema = z.object({
  id: z.string(),
  enrollmentId: z.string(),
  studentId: z.string(),
  sectionId: z.string(),
  courseId: z.string(),
  termId: z.string(),
  termName: z.string(),
  courseCode: z.string(),
  courseTitle: z.string(),
  credits: z.number(),
  letter: z.enum(GRADE_LETTERS),
  points: z.number(),
  status: z.enum(GRADE_STATUSES),
  createdAt: isoDate,
  publishedAt: isoDate.optional(),
});

/** A term's published results plus its GPA, for the transcript. */
export const transcriptTermSchema = z.object({
  termId: z.string(),
  termName: z.string(),
  gpa: z.number(),
  credits: z.number(),
  courses: z.array(
    z.object({
      courseCode: z.string(),
      courseTitle: z.string(),
      credits: z.number(),
      letter: z.enum(GRADE_LETTERS),
      points: z.number(),
    }),
  ),
});

export const transcriptSchema = z.object({
  studentId: z.string(),
  cgpa: z.number(),
  totalCredits: z.number(),
  terms: z.array(transcriptTermSchema),
});

export type GradeSubmit = z.infer<typeof gradeSubmitSchema>;
export type GradeView = z.infer<typeof gradeViewSchema>;
export type TranscriptTerm = z.infer<typeof transcriptTermSchema>;
export type Transcript = z.infer<typeof transcriptSchema>;
