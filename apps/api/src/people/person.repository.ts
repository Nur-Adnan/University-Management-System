import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import { Person, type PersonDocument } from './schemas/person.schema';

/** The only place that touches the people collection. */
@Injectable()
export class PersonRepository extends BaseRepository<PersonDocument> {
  constructor(@InjectModel(Person.name) model: Model<PersonDocument>) {
    super(model);
  }

  /** Bulk id → fullName resolution, so role views (student/employee) avoid N+1 person lookups. */
  async namesByIds(ids: string[], ctx: RepoContext): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const docs = await this.model
      .find(this.scope(ctx, { _id: { $in: ids } }))
      .select('fullName')
      .exec();
    return new Map(docs.map((d) => [String(d._id), d.fullName]));
  }
}
