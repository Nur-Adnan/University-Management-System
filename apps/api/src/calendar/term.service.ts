import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  termDateOrderingError,
  type PaginationQuery,
  type TermCreate,
  type TermStatus,
  type TermUpdate,
} from '@ums/shared';
import { isDuplicateKeyError } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { TermRepository } from './term.repository';
import type { TermDocument } from './schemas/term.schema';

/** Forward-only lifecycle: a term may only advance one step. `null` = terminal. */
const TERM_FLOW: Record<TermStatus, TermStatus | null> = {
  Planned: 'RegistrationOpen',
  RegistrationOpen: 'AddDrop',
  AddDrop: 'InProgress',
  InProgress: 'Closed',
  Closed: null,
};

@Injectable()
export class TermService {
  constructor(private readonly repo: TermRepository) {}

  list(query: PaginationQuery, ctx: RepoContext): Promise<[TermDocument[], number]> {
    return this.repo.list(query, ctx, {
      searchFields: ['name'],
      sortable: ['name', 'year', 'startDate', 'createdAt'],
      defaultSort: { year: -1, startDate: -1 },
    });
  }

  async get(id: string, ctx: RepoContext): Promise<TermDocument> {
    const term = await this.repo.findById(id, ctx);
    if (!term) throw new NotFoundError('Term not found');
    return term;
  }

  /** Cross-module read for offerings: does a non-deleted term exist in scope? */
  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  async create(input: TermCreate, ctx: RepoContext): Promise<TermDocument> {
    try {
      return await this.repo.create({ ...input, status: 'Planned' }, ctx);
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new ConflictError(`A ${input.type} ${input.year} term already exists`);
      }
      throw err;
    }
  }

  async update(id: string, input: TermUpdate, ctx: RepoContext): Promise<TermDocument> {
    const term = await this.get(id, ctx);
    Object.assign(term, input);
    // Re-validate the merged dates: a single-field patch can invert an ordering against a stored
    // value that create had enforced. termUpdateSchema alone can't see the untouched fields.
    const orderingError = termDateOrderingError(term);
    if (orderingError) throw new ValidationError(orderingError);
    return this.save(term);
  }

  /** Advance the lifecycle by exactly one legal step. Optimistic concurrency guards the bump. */
  async changeStatus(id: string, next: TermStatus, ctx: RepoContext): Promise<TermDocument> {
    const term = await this.get(id, ctx);
    if (term.status === next) return term;
    if (TERM_FLOW[term.status] !== next) {
      throw new ConflictError(`Cannot move a term from ${term.status} to ${next}`);
    }
    term.status = next;
    return this.save(term);
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Term not found');
  }

  private async save(term: TermDocument): Promise<TermDocument> {
    try {
      return await term.save();
    } catch (err) {
      if ((err as Error).name === 'VersionError') {
        throw new ConflictError('Term was modified concurrently; please retry');
      }
      throw err;
    }
  }
}
