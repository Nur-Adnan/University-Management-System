import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import { Course, type CourseDocument } from './schemas/course.schema';

/** The only place that touches the courses collection. */
@Injectable()
export class CourseRepository extends BaseRepository<CourseDocument> {
  constructor(@InjectModel(Course.name) model: Model<CourseDocument>) {
    super(model);
  }
}
