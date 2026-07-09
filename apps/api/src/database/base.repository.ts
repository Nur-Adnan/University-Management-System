import type { ClientSession, QueryFilter, Model, SortOrder } from 'mongoose';
import { Types } from 'mongoose';
import type { PaginationQuery } from '@ums/shared';
import type { BaseDocument, RepoContext } from './types';
import { escapeRegex } from './mongoose.utils';

export interface ListOptions<TDoc> {
  /** Fields matched case-insensitively against `query.search`. */
  searchFields?: (keyof TDoc & string)[];
  /** Extra filter ANDed with the tenant + soft-delete scope. */
  baseFilter?: QueryFilter<TDoc>;
  /** Allowlist of fields the client may sort by, via `field:asc|desc`. */
  sortable?: string[];
  /** Sort applied when none is requested or the requested field is not allowlisted. */
  defaultSort?: Record<string, SortOrder>;
}

/**
 * Generic, tenant-scoped, soft-delete-aware data access. Every read filters `deletedAt:null` and
 * `tenantId`; concrete repositories extend this and add their own concurrency-safe writes. The only
 * place a context's collection is touched is its own repository (CLAUDE.md §5).
 */
export abstract class BaseRepository<TDoc extends BaseDocument> {
  protected constructor(protected readonly model: Model<TDoc>) {}

  /** tenant + soft-delete scope, merged with an optional extra filter. */
  protected scope(ctx: RepoContext, extra?: QueryFilter<TDoc>): QueryFilter<TDoc> {
    // ponytail: campus is not auto-filtered here — a campus-scoped role adds it in its service.
    // Guards spread LAST so a caller filter can never override tenant isolation / soft-delete scope.
    return { ...(extra ?? {}), tenantId: ctx.tenantId, deletedAt: null } as QueryFilter<TDoc>;
  }

  findById(id: string, ctx: RepoContext): Promise<TDoc | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.model.findOne(this.scope(ctx, { _id: id } as QueryFilter<TDoc>)).exec();
  }

  findOne(filter: QueryFilter<TDoc>, ctx: RepoContext): Promise<TDoc | null> {
    return this.model.findOne(this.scope(ctx, filter)).exec();
  }

  async exists(filter: QueryFilter<TDoc>, ctx: RepoContext): Promise<boolean> {
    return (await this.model.exists(this.scope(ctx, filter)).exec()) !== null;
  }

  count(filter: QueryFilter<TDoc>, ctx: RepoContext): Promise<number> {
    return this.model.countDocuments(this.scope(ctx, filter)).exec();
  }

  /** Paginated, searchable, sorted list within scope. Returns `[rows, total]` (mirrors users.list). */
  async list(
    query: PaginationQuery,
    ctx: RepoContext,
    opts: ListOptions<TDoc> = {},
  ): Promise<[TDoc[], number]> {
    const and: QueryFilter<TDoc>[] = [];
    if (opts.baseFilter) and.push(opts.baseFilter);
    if (query.search && opts.searchFields?.length) {
      const rx = { $regex: escapeRegex(query.search), $options: 'i' };
      and.push({ $or: opts.searchFields.map((f) => ({ [f]: rx })) } as QueryFilter<TDoc>);
    }
    const filter = this.scope(ctx, and.length ? ({ $and: and } as QueryFilter<TDoc>) : undefined);
    const skip = (query.page - 1) * query.pageSize;
    return Promise.all([
      this.model
        .find(filter)
        .sort(this.sort(query.sort, opts))
        .skip(skip)
        .limit(query.pageSize)
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
  }

  protected sort(sort: string | undefined, opts: ListOptions<TDoc>): Record<string, SortOrder> {
    const fallback = opts.defaultSort ?? { createdAt: -1 };
    if (!sort || !opts.sortable?.length) return fallback;
    const [field, dir] = sort.split(':');
    if (!field || !opts.sortable.includes(field)) return fallback;
    return { [field]: dir === 'asc' ? 1 : -1 };
  }

  /** Stamp tenant/campus/createdBy and insert. Throws on duplicate keys (caller maps to Conflict). */
  async create(data: Record<string, unknown>, ctx: RepoContext): Promise<TDoc> {
    const doc = await this.model.create({
      ...data,
      tenantId: ctx.tenantId,
      campusId: data.campusId ?? ctx.campusId,
      createdBy: ctx.userId,
    } as unknown as TDoc);
    return doc as unknown as TDoc;
  }

  /** Soft delete within scope. Returns false if nothing matched (already gone / wrong tenant). */
  async softDelete(id: string, ctx: RepoContext): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const res = await this.model
      .updateOne(this.scope(ctx, { _id: id } as QueryFilter<TDoc>), {
        $set: { deletedAt: new Date() },
      })
      .exec();
    return res.modifiedCount > 0;
  }

  /** Run `fn` in a multi-document transaction (replica set), for cross-document invariants. */
  async withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.model.db.startSession();
    try {
      let out!: T;
      await session.withTransaction(async () => {
        out = await fn(session);
      });
      return out;
    } finally {
      await session.endSession();
    }
  }
}
