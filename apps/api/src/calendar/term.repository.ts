import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import { Term, type TermDocument } from './schemas/term.schema';

/** The only place that touches the terms collection. */
@Injectable()
export class TermRepository extends BaseRepository<TermDocument> {
  constructor(@InjectModel(Term.name) model: Model<TermDocument>) {
    super(model);
  }
}
