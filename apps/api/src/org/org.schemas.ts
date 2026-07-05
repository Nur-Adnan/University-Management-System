import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import {
  CURRICULUM_STATUSES,
  DEGREE_TYPES,
  type CurriculumStatus,
  type DegreeType,
  type Requirement,
} from '@ums/shared';
import { applyBaseSchema } from '../database/base.schema';
import { uniqueWhenActive } from '../database/mongoose.utils';
import type { DocOf } from '../database/types';

// ── Faculty ──────────────────────────────────────────────────────────────────
export type FacultyDocument = DocOf<Faculty>;
@Schema({ timestamps: true, collection: 'faculties', optimisticConcurrency: true })
export class Faculty {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) code!: string;
}
export const FacultySchema = SchemaFactory.createForClass(Faculty);
applyBaseSchema(FacultySchema);
uniqueWhenActive(FacultySchema, { tenantId: 1, code: 1 });
FacultySchema.index({ tenantId: 1, name: 1 });

// ── Department ───────────────────────────────────────────────────────────────
export type DepartmentDocument = DocOf<Department>;
@Schema({ timestamps: true, collection: 'departments', optimisticConcurrency: true })
export class Department {
  @Prop({ required: true, index: true }) facultyId!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) code!: string;
}
export const DepartmentSchema = SchemaFactory.createForClass(Department);
applyBaseSchema(DepartmentSchema);
uniqueWhenActive(DepartmentSchema, { tenantId: 1, code: 1 });
DepartmentSchema.index({ tenantId: 1, facultyId: 1 });

// ── Program ──────────────────────────────────────────────────────────────────
export type ProgramDocument = DocOf<Program>;
@Schema({ timestamps: true, collection: 'programs', optimisticConcurrency: true })
export class Program {
  @Prop({ required: true, index: true }) departmentId!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) code!: string;
  @Prop({ required: true, type: String, enum: DEGREE_TYPES }) degreeType!: DegreeType;
  @Prop({ required: true }) totalCredits!: number;
}
export const ProgramSchema = SchemaFactory.createForClass(Program);
applyBaseSchema(ProgramSchema);
uniqueWhenActive(ProgramSchema, { tenantId: 1, code: 1 });
ProgramSchema.index({ tenantId: 1, departmentId: 1 });

// ── Curriculum (append-only, versioned) ──────────────────────────────────────
export type CurriculumDocument = DocOf<Curriculum>;
@Schema({ timestamps: true, collection: 'curricula', optimisticConcurrency: true })
export class Curriculum {
  @Prop({ required: true, index: true }) programId!: string;
  @Prop({ required: true }) version!: number;
  @Prop({ required: true, type: String, enum: CURRICULUM_STATUSES, default: 'draft' })
  status!: CurriculumStatus;
  @Prop({
    type: [{ courseCode: String, title: String, credits: Number, kind: String }],
    default: [],
    _id: false,
  })
  requirements!: Requirement[];
  @Prop({ required: true, default: 0 }) totalCredits!: number;
}
export const CurriculumSchema = SchemaFactory.createForClass(Curriculum);
applyBaseSchema(CurriculumSchema);
// One row per (program, version); partial so soft-deleted versions free their number.
uniqueWhenActive(CurriculumSchema, { tenantId: 1, programId: 1, version: 1 });
// Data-integrity backstop: at most one active version per program, enforced at the database level.
// (The actual concurrency-safety mechanism is CurriculumRepository.withProgramLock — see below —
// since two different DRAFT versions activating concurrently touch two distinct documents and have
// no shared row to write-conflict on; this index alone doesn't reliably catch that interleaving.)
uniqueWhenActive(CurriculumSchema, { tenantId: 1, programId: 1 }, { status: 'active' });
CurriculumSchema.index({ tenantId: 1, programId: 1, status: 1 });

/** Model name for the curriculum-activation coordination collection (org-owned). */
export const CURRICULUM_ACTIVATION_LOCK = 'CurriculumActivationLock';

/**
 * A tiny coordination doc per (tenant, program). Concurrent `activate()` calls for the same program
 * all `$inc` the same lock document inside their transaction, forcing a write-write conflict so the
 * loser retries and re-reads the winner's committed active version before re-deciding what to
 * archive — mirrors `SectionSchedulingLock` / `EnrollmentSchedulingLock`.
 */
export function buildCurriculumLockSchema(): MongooseSchema {
  const schema = new MongooseSchema({
    tenantId: { type: String, required: true },
    programId: { type: String, required: true },
    seq: { type: Number, default: 0 },
  });
  schema.index({ tenantId: 1, programId: 1 }, { unique: true });
  return schema;
}
