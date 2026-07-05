import { Injectable } from '@nestjs/common';
import { isPassing } from '@ums/shared';
import type { RepoContext } from '../database/types';
import type { PrerequisiteChecker } from '../enrollment/prerequisite.port';
import { GradeRepository } from './grade.repository';

/**
 * Read model of a student's completed coursework — the enrollment-free half of grading. Depends only
 * on the grade repository, so it can back enrollment's prerequisite port WITHOUT pulling in
 * `GradingService` (which imports enrollment and would otherwise form a dependency cycle).
 */
@Injectable()
export class AcademicHistoryService implements PrerequisiteChecker {
  constructor(private readonly repo: GradeRepository) {}

  /** Course ids the student has passed (published, non-F). */
  async passedCourseIds(studentId: string, ctx: RepoContext): Promise<string[]> {
    const grades = await this.repo.publishedForStudent(studentId, ctx);
    return [...new Set(grades.filter((g) => isPassing(g.letter)).map((g) => g.courseId))];
  }
}
