import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  type EmployeeCreate,
  type EmployeeStatus,
  type EmployeeUpdate,
  type PaginationQuery,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { StatusEventDocument } from '../database/status-event.schema';
import type { RepoContext } from '../database/types';
import { DepartmentService } from '../org/org.services';
import { PersonService } from '../people/person.service';
import { EmployeeRepository } from './employee.repository';
import type { EmployeeDocument } from './schemas/employee.schema';

/** Allowed status transitions. `terminated` is terminal. */
const EMPLOYEE_FLOW: Record<EmployeeStatus, EmployeeStatus[]> = {
  active: ['on_leave', 'terminated'],
  on_leave: ['active', 'terminated'],
  terminated: [],
};

@Injectable()
export class EmployeeService {
  constructor(
    private readonly repo: EmployeeRepository,
    private readonly people: PersonService,
    private readonly departments: DepartmentService,
  ) {}

  list(
    q: PaginationQuery,
    ctx: RepoContext,
    departmentId?: string,
  ): Promise<[EmployeeDocument[], number]> {
    return this.repo.list(q, ctx, {
      searchFields: ['employeeNo', 'designation'],
      sortable: ['employeeNo', 'designation', 'createdAt'],
      defaultSort: { createdAt: -1 },
      baseFilter: departmentId ? { departmentId } : undefined,
    });
  }

  async get(id: string, ctx: RepoContext): Promise<EmployeeDocument> {
    const e = await this.repo.findById(id, ctx);
    if (!e) throw new NotFoundError('Employee not found');
    return e;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  /** Resolve the Employee record backing a Person (e.g. a faculty user acting on their own sections). */
  findByPersonId(personId: string, ctx: RepoContext): Promise<EmployeeDocument | null> {
    return this.repo.findOne({ personId }, ctx);
  }

  history(id: string, ctx: RepoContext): Promise<StatusEventDocument[]> {
    return this.repo.history(id, ctx);
  }

  async create(input: EmployeeCreate, ctx: RepoContext): Promise<EmployeeDocument> {
    if (!(await this.people.exists(input.personId, ctx))) {
      throw new ValidationError('personId does not reference an existing person');
    }
    if (!(await this.departments.exists(input.departmentId, ctx))) {
      throw new ValidationError('departmentId does not reference an existing department');
    }
    if (await this.repo.exists({ personId: input.personId }, ctx)) {
      throw new ConflictError('This person is already an employee');
    }
    try {
      return await this.repo.create({ ...input, status: 'active' }, ctx);
    } catch (err) {
      throw asConflict(err, `Employee number ${input.employeeNo} already exists`);
    }
  }

  async update(id: string, input: EmployeeUpdate, ctx: RepoContext): Promise<EmployeeDocument> {
    const e = await this.get(id, ctx);
    if (input.departmentId && !(await this.departments.exists(input.departmentId, ctx))) {
      throw new ValidationError('departmentId does not reference an existing department');
    }
    Object.assign(e, input);
    try {
      return await e.save();
    } catch (err) {
      throw asConflict(err, 'Employee was modified concurrently; please retry');
    }
  }

  async changeStatus(
    id: string,
    to: EmployeeStatus,
    reason: string | undefined,
    ctx: RepoContext,
  ): Promise<EmployeeDocument> {
    const e = await this.get(id, ctx);
    if (e.status === to) return e;
    if (!EMPLOYEE_FLOW[e.status].includes(to)) {
      throw new ConflictError(`Cannot move an employee from ${e.status} to ${to}`);
    }
    const updated = await this.repo.transitionStatus(id, e.status, to, reason, ctx);
    if (!updated) throw new ConflictError('Employee status changed concurrently; please retry');
    return updated;
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Employee not found');
  }
}
