import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  NotFoundError,
  PRIVILEGED_ROLES,
  ValidationError,
  type PaginationQuery,
  type Role,
  type StudentCreate,
  type StudentStanding,
  type StudentStatus,
  type StudentUpdate,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { StatusEventDocument } from '../database/status-event.schema';
import type { RepoContext } from '../database/types';
import { TermService } from '../calendar/term.service';
import { EmployeeService } from '../employees/employee.service';
import { ProgramService } from '../org/org.services';
import { PersonService } from '../people/person.service';
import { StudentRepository } from './student.repository';
import type { StudentDocument } from './schemas/student.schema';

/** Status lifecycle. `graduated`/`withdrawn` are terminal. */
const STUDENT_FLOW: Record<StudentStatus, StudentStatus[]> = {
  prospective: ['active', 'withdrawn'],
  active: ['probation', 'suspended', 'graduated', 'withdrawn'],
  probation: ['active', 'suspended', 'withdrawn'],
  suspended: ['active', 'withdrawn'],
  graduated: [],
  withdrawn: [],
};

/** Roles that may read ANY student record. Everyone else (Student, Parent) is own-record only. */
const BROAD_READERS: ReadonlySet<Role> = new Set<Role>([...PRIVILEGED_ROLES, 'Advisor', 'Faculty']);

/** Minimal scope shape for record-level checks (RequestContext satisfies it structurally). */
export interface StudentScope extends RepoContext {
  roles: Role[];
  personId: string | null;
}

@Injectable()
export class StudentService {
  constructor(
    private readonly repo: StudentRepository,
    private readonly people: PersonService,
    private readonly programs: ProgramService,
    private readonly terms: TermService,
    private readonly employees: EmployeeService,
  ) {}

  private isBroadReader(scope: StudentScope): boolean {
    return scope.roles.some((r) => BROAD_READERS.has(r));
  }

  private canRead(student: StudentDocument, scope: StudentScope): boolean {
    return (
      this.isBroadReader(scope) || (scope.personId != null && student.personId === scope.personId)
    );
  }

  /** A Student/Parent only ever sees their own record; broad readers see the whole directory. */
  list(query: PaginationQuery, scope: StudentScope): Promise<[StudentDocument[], number]> {
    const baseFilter = this.isBroadReader(scope)
      ? undefined
      : { personId: scope.personId ?? '__no_person__' };
    return this.repo.list(query, scope, {
      searchFields: ['studentNo', 'batch'],
      sortable: ['studentNo', 'batch', 'status', 'createdAt'],
      defaultSort: { createdAt: -1 },
      baseFilter,
    });
  }

  async get(id: string, scope: StudentScope): Promise<StudentDocument> {
    const student = await this.repo.findById(id, scope);
    // Don't leak existence to an unauthorized self-scoped reader — surface 404, not 403.
    if (!student || !this.canRead(student, scope)) throw new NotFoundError('Student not found');
    return student;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  /** Cross-module read WITHOUT the own-profile scope check — callers enforce their own authorization. */
  getInternal(id: string, ctx: RepoContext): Promise<StudentDocument | null> {
    return this.repo.findById(id, ctx);
  }

  /** Resolve the Student record backing a Person (for a logged-in student's self-service). */
  findByPersonId(personId: string, ctx: RepoContext): Promise<StudentDocument | null> {
    return this.repo.findOne({ personId }, ctx);
  }

  fullNames(personIds: string[], ctx: RepoContext): Promise<Map<string, string>> {
    return this.people.namesByIds(personIds, ctx);
  }

  /** Resolve studentId -> personId for a set of students. Cross-module read; caller authorizes itself. */
  personIdsByIds(ids: string[], ctx: RepoContext): Promise<Map<string, string>> {
    return this.repo.personIdsByIds(ids, ctx);
  }

  statusHistory(id: string, ctx: RepoContext): Promise<StatusEventDocument[]> {
    return this.repo.statusHistory(id, ctx);
  }

  standingHistory(id: string, ctx: RepoContext): Promise<StatusEventDocument[]> {
    return this.repo.standingHistory(id, ctx);
  }

  async create(input: StudentCreate, ctx: RepoContext): Promise<StudentDocument> {
    if (!(await this.people.exists(input.personId, ctx))) {
      throw new ValidationError('personId does not reference an existing person');
    }
    if (!(await this.programs.exists(input.programId, ctx))) {
      throw new ValidationError('programId does not reference an existing program');
    }
    if (!(await this.terms.exists(input.admissionTermId, ctx))) {
      throw new ValidationError('admissionTermId does not reference an existing term');
    }
    if (input.advisorId && !(await this.employees.exists(input.advisorId, ctx))) {
      throw new ValidationError('advisorId does not reference an existing employee');
    }
    if (await this.repo.exists({ personId: input.personId }, ctx)) {
      throw new ConflictError('This person is already a student');
    }
    try {
      return await this.repo.create(
        { ...input, advisorId: input.advisorId ?? null, status: 'active', standing: 'good' },
        ctx,
      );
    } catch (err) {
      throw asConflict(err, `Student number ${input.studentNo} already exists`);
    }
  }

  async update(id: string, input: StudentUpdate, scope: StudentScope): Promise<StudentDocument> {
    const student = await this.get(id, scope);
    if (input.advisorId && !(await this.employees.exists(input.advisorId, scope))) {
      throw new ValidationError('advisorId does not reference an existing employee');
    }
    Object.assign(student, input);
    try {
      return await student.save();
    } catch (err) {
      throw asConflict(err, 'Student was modified concurrently; please retry');
    }
  }

  async changeStatus(
    id: string,
    to: StudentStatus,
    reason: string | undefined,
    scope: StudentScope,
  ): Promise<StudentDocument> {
    const student = await this.get(id, scope);
    if (student.status === to) return student;
    if (!STUDENT_FLOW[student.status].includes(to)) {
      throw new ConflictError(`Cannot move a student from ${student.status} to ${to}`);
    }
    const updated = await this.repo.transitionStatus(id, student.status, to, reason, scope);
    if (!updated) throw new ConflictError('Student status changed concurrently; please retry');
    return updated;
  }

  async changeStanding(
    id: string,
    to: StudentStanding,
    reason: string | undefined,
    scope: StudentScope,
  ): Promise<StudentDocument> {
    const student = await this.get(id, scope);
    if (student.standing === to) return student;
    const updated = await this.repo.transitionStanding(id, student.standing, to, reason, scope);
    if (!updated) throw new ConflictError('Student standing changed concurrently; please retry');
    return updated;
  }

  async remove(id: string, scope: StudentScope): Promise<void> {
    await this.get(id, scope); // scope check before delete
    if (!(await this.repo.softDelete(id, scope))) throw new NotFoundError('Student not found');
  }
}
