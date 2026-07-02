import { Injectable } from '@nestjs/common';
import {
  NotFoundError,
  type PaginationQuery,
  type PersonCreate,
  type PersonUpdate,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { PersonRepository } from './person.repository';
import type { PersonDocument } from './schemas/person.schema';

@Injectable()
export class PersonService {
  constructor(private readonly repo: PersonRepository) {}

  list(q: PaginationQuery, ctx: RepoContext): Promise<[PersonDocument[], number]> {
    return this.repo.list(q, ctx, {
      searchFields: ['fullName', 'email'],
      sortable: ['fullName', 'createdAt'],
      defaultSort: { fullName: 1 },
    });
  }

  async get(id: string, ctx: RepoContext): Promise<PersonDocument> {
    const p = await this.repo.findById(id, ctx);
    if (!p) throw new NotFoundError('Person not found');
    return p;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  /** Bulk id → fullName resolution for cross-module role views. */
  namesByIds(ids: string[], ctx: RepoContext): Promise<Map<string, string>> {
    return this.repo.namesByIds(ids, ctx);
  }

  async create(input: PersonCreate, ctx: RepoContext): Promise<PersonDocument> {
    try {
      return await this.repo.create(input, ctx);
    } catch (err) {
      throw asConflict(err, 'A person with this national ID already exists');
    }
  }

  async update(id: string, input: PersonUpdate, ctx: RepoContext): Promise<PersonDocument> {
    const p = await this.get(id, ctx);
    Object.assign(p, input);
    try {
      return await p.save();
    } catch (err) {
      throw asConflict(err, 'A person with this national ID already exists');
    }
  }

  // ponytail: the cross-module "block delete while a Student/Employee references this person" rule
  // would invert the dependency direction (people is built before students/employees) — defer it to
  // an orchestrating service / domain event when the event bus lands, rather than create a cycle.
  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Person not found');
  }
}
