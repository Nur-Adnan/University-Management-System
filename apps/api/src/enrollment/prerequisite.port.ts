import type { RepoContext } from '../database/types';

/** DI token for the prerequisite-completion checker (bound to grading's academic-history read model). */
export const PREREQUISITE_PORT = Symbol('PREREQUISITE_PORT');

/**
 * The seam enrollment consults to enforce prerequisite-by-completion WITHOUT importing grading —
 * grading already imports enrollment, so a direct dependency would cycle. Implemented by an
 * enrollment-free read model (`AcademicHistoryService`) and injected optionally + globally, so
 * enrollment still boots/tests standalone (no port → no prerequisite gate).
 */
export interface PrerequisiteChecker {
  /** Course ids the student has completed with a passing, published grade. */
  passedCourseIds(studentId: string, ctx: RepoContext): Promise<string[]>;
}
