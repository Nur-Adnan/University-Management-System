import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  type CurriculumCreate,
  type DepartmentCreate,
  type DepartmentUpdate,
  type FacultyCreate,
  type FacultyUpdate,
  type PaginationQuery,
  type ProgramCreate,
  type ProgramUpdate,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import {
  CurriculumRepository,
  DepartmentRepository,
  FacultyRepository,
  ProgramRepository,
} from './org.repositories';
import type {
  CurriculumDocument,
  DepartmentDocument,
  FacultyDocument,
  ProgramDocument,
} from './org.schemas';

@Injectable()
export class FacultyService {
  constructor(private readonly repo: FacultyRepository) {}

  list(q: PaginationQuery, ctx: RepoContext): Promise<[FacultyDocument[], number]> {
    return this.repo.list(q, ctx, {
      searchFields: ['name', 'code'],
      sortable: ['name', 'code', 'createdAt'],
      defaultSort: { name: 1 },
    });
  }

  async get(id: string, ctx: RepoContext): Promise<FacultyDocument> {
    const f = await this.repo.findById(id, ctx);
    if (!f) throw new NotFoundError('Faculty not found');
    return f;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  async create(input: FacultyCreate, ctx: RepoContext): Promise<FacultyDocument> {
    try {
      return await this.repo.create(input, ctx);
    } catch (err) {
      throw asConflict(err, `Faculty code ${input.code} already exists`);
    }
  }

  async update(id: string, input: FacultyUpdate, ctx: RepoContext): Promise<FacultyDocument> {
    const f = await this.get(id, ctx);
    Object.assign(f, input);
    try {
      return await f.save();
    } catch (err) {
      throw asConflict(err, 'Faculty code already exists');
    }
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Faculty not found');
  }
}

@Injectable()
export class DepartmentService {
  constructor(
    private readonly repo: DepartmentRepository,
    private readonly faculties: FacultyService,
  ) {}

  list(
    q: PaginationQuery,
    ctx: RepoContext,
    facultyId?: string,
  ): Promise<[DepartmentDocument[], number]> {
    return this.repo.list(q, ctx, {
      searchFields: ['name', 'code'],
      sortable: ['name', 'code', 'createdAt'],
      defaultSort: { name: 1 },
      baseFilter: facultyId ? { facultyId } : undefined,
    });
  }

  async get(id: string, ctx: RepoContext): Promise<DepartmentDocument> {
    const d = await this.repo.findById(id, ctx);
    if (!d) throw new NotFoundError('Department not found');
    return d;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  async create(input: DepartmentCreate, ctx: RepoContext): Promise<DepartmentDocument> {
    if (!(await this.faculties.exists(input.facultyId, ctx))) {
      throw new ValidationError('facultyId does not reference an existing faculty');
    }
    try {
      return await this.repo.create(input, ctx);
    } catch (err) {
      throw asConflict(err, `Department code ${input.code} already exists`);
    }
  }

  async update(id: string, input: DepartmentUpdate, ctx: RepoContext): Promise<DepartmentDocument> {
    const d = await this.get(id, ctx);
    Object.assign(d, input);
    try {
      return await d.save();
    } catch (err) {
      throw asConflict(err, 'Department code already exists');
    }
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Department not found');
  }
}

@Injectable()
export class ProgramService {
  constructor(
    private readonly repo: ProgramRepository,
    private readonly departments: DepartmentService,
  ) {}

  list(
    q: PaginationQuery,
    ctx: RepoContext,
    departmentId?: string,
  ): Promise<[ProgramDocument[], number]> {
    return this.repo.list(q, ctx, {
      searchFields: ['name', 'code'],
      sortable: ['name', 'code', 'totalCredits', 'createdAt'],
      defaultSort: { name: 1 },
      baseFilter: departmentId ? { departmentId } : undefined,
    });
  }

  async get(id: string, ctx: RepoContext): Promise<ProgramDocument> {
    const p = await this.repo.findById(id, ctx);
    if (!p) throw new NotFoundError('Program not found');
    return p;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  async create(input: ProgramCreate, ctx: RepoContext): Promise<ProgramDocument> {
    if (!(await this.departments.exists(input.departmentId, ctx))) {
      throw new ValidationError('departmentId does not reference an existing department');
    }
    try {
      return await this.repo.create(input, ctx);
    } catch (err) {
      throw asConflict(err, `Program code ${input.code} already exists`);
    }
  }

  async update(id: string, input: ProgramUpdate, ctx: RepoContext): Promise<ProgramDocument> {
    const p = await this.get(id, ctx);
    Object.assign(p, input);
    try {
      return await p.save();
    } catch (err) {
      throw asConflict(err, 'Program code already exists');
    }
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Program not found');
  }
}

@Injectable()
export class CurriculumService {
  constructor(
    private readonly repo: CurriculumRepository,
    private readonly programs: ProgramService,
  ) {}

  list(
    q: PaginationQuery,
    ctx: RepoContext,
    programId?: string,
  ): Promise<[CurriculumDocument[], number]> {
    return this.repo.list(q, ctx, {
      sortable: ['version', 'createdAt'],
      defaultSort: { version: -1 },
      baseFilter: programId ? { programId } : undefined,
    });
  }

  async get(id: string, ctx: RepoContext): Promise<CurriculumDocument> {
    const c = await this.repo.findById(id, ctx);
    if (!c) throw new NotFoundError('Curriculum not found');
    return c;
  }

  /** A new curriculum is always a NEW version (append-only); requirements are never edited in place. */
  async create(input: CurriculumCreate, ctx: RepoContext): Promise<CurriculumDocument> {
    if (!(await this.programs.exists(input.programId, ctx))) {
      throw new ValidationError('programId does not reference an existing program');
    }
    const version = await this.repo.nextVersion(input.programId, ctx);
    const totalCredits = input.requirements.reduce((sum, r) => sum + r.credits, 0);
    try {
      return await this.repo.create(
        {
          programId: input.programId,
          version,
          status: 'draft',
          requirements: input.requirements,
          totalCredits,
        },
        ctx,
      );
    } catch (err) {
      throw asConflict(err, `Curriculum version ${version} already exists for this program`);
    }
  }

  /** Make this version the single active one for its program (archives any other active). */
  async activate(id: string, ctx: RepoContext): Promise<CurriculumDocument> {
    const c = await this.get(id, ctx);
    if (c.status === 'archived') throw new ConflictError('Cannot activate an archived curriculum');
    try {
      if (!(await this.repo.activate(id, c.programId, ctx)))
        throw new NotFoundError('Curriculum not found');
    } catch (err) {
      // The partial-unique (programId, status:'active') index rejects a concurrent activation race.
      throw asConflict(err, 'Another version was activated concurrently; please retry');
    }
    return this.get(id, ctx);
  }

  async archive(id: string, ctx: RepoContext): Promise<CurriculumDocument> {
    const c = await this.get(id, ctx);
    c.status = 'archived';
    try {
      return await c.save();
    } catch (err) {
      throw asConflict(err, 'Curriculum was modified concurrently; please retry');
    }
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    const c = await this.get(id, ctx);
    if (c.status === 'active')
      throw new ConflictError('Cannot delete the active curriculum; archive it first');
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Curriculum not found');
  }
}
