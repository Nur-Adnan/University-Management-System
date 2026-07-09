import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { OrgModule } from '../org/org.module';
import {
  COURSE_PREREQ_LOCK,
  Course,
  CourseSchema,
  buildCoursePrereqLockSchema,
} from './schemas/course.schema';
import { CourseRepository } from './course.repository';
import { CourseService } from './course.service';
import { CourseController } from './course.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Course.name, schema: CourseSchema },
      {
        name: COURSE_PREREQ_LOCK,
        schema: buildCoursePrereqLockSchema(),
        collection: 'course_prereq_locks',
      },
    ]),
    OrgModule, // for DepartmentService (departmentId existence check)
  ],
  controllers: [CourseController],
  providers: [CourseRepository, CourseService],
  exports: [CourseService],
})
export class CatalogModule {}
