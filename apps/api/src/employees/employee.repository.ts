import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { EmployeeStatus } from '@ums/shared';
import { BaseRepository } from '../database/base.repository';
import type { StatusEventDocument } from '../database/status-event.schema';
import type { RepoContext } from '../database/types';
import { Employee, EMPLOYEE_STATUS_EVENT, type EmployeeDocument } from './schemas/employee.schema';

/** The only place that touches the employees + employee_status_events collections. */
@Injectable()
export class EmployeeRepository extends BaseRepository<EmployeeDocument> {
  constructor(
    @InjectModel(Employee.name) model: Model<EmployeeDocument>,
    @InjectModel(EMPLOYEE_STATUS_EVENT) private readonly events: Model<StatusEventDocument>,
  ) {
    super(model);
  }

  /**
   * Atomically advance status AND append the immutable history event. The `status: from` guard in
   * the update is the concurrency control: if another writer already moved it, `matchedCount` is 0
   * and we return null (the service surfaces a Conflict) — no lost update, no orphaned history.
   */
  async transitionStatus(
    id: string,
    from: EmployeeStatus,
    to: EmployeeStatus,
    reason: string | undefined,
    ctx: RepoContext,
  ): Promise<EmployeeDocument | null> {
    return this.withTransaction(async (session) => {
      const res = await this.model
        .updateOne(
          this.scope(ctx, { _id: id, status: from }),
          { $set: { status: to } },
          { session },
        )
        .exec();
      if (res.matchedCount === 0) return null;
      await this.events.create(
        [{ subjectId: id, from, to, reason, by: ctx.userId, tenantId: ctx.tenantId }],
        { session },
      );
      return this.model
        .findOne(this.scope(ctx, { _id: id }))
        .session(session)
        .exec();
    });
  }

  history(id: string, ctx: RepoContext): Promise<StatusEventDocument[]> {
    return this.events
      .find({ subjectId: id, tenantId: ctx.tenantId })
      .sort({ createdAt: 1 })
      .exec();
  }
}
