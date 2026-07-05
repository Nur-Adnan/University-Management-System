import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  buildCurriculumLockSchema,
  CURRICULUM_ACTIVATION_LOCK,
  Curriculum,
  CurriculumSchema,
  Department,
  DepartmentSchema,
  Faculty,
  FacultySchema,
  Program,
  ProgramSchema,
} from './org.schemas';
import {
  CurriculumRepository,
  DepartmentRepository,
  FacultyRepository,
  ProgramRepository,
} from './org.repositories';
import {
  CurriculumService,
  DepartmentService,
  FacultyService,
  ProgramService,
} from './org.services';
import {
  CurriculumController,
  DepartmentController,
  FacultyController,
  ProgramController,
} from './org.controllers';

/**
 * Organization bounded context: Faculty → Department → Program → Curriculum. Services inject
 * one another in that acyclic direction for cross-entity existence checks (no event bus yet).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Faculty.name, schema: FacultySchema },
      { name: Department.name, schema: DepartmentSchema },
      { name: Program.name, schema: ProgramSchema },
      { name: Curriculum.name, schema: CurriculumSchema },
      {
        name: CURRICULUM_ACTIVATION_LOCK,
        schema: buildCurriculumLockSchema(),
        collection: 'curriculum_activation_locks',
      },
    ]),
  ],
  controllers: [FacultyController, DepartmentController, ProgramController, CurriculumController],
  providers: [
    FacultyRepository,
    DepartmentRepository,
    ProgramRepository,
    CurriculumRepository,
    FacultyService,
    DepartmentService,
    ProgramService,
    CurriculumService,
  ],
  exports: [FacultyService, DepartmentService, ProgramService, CurriculumService],
})
export class OrgModule {}
