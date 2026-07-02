import { z } from 'zod';
import { codeSchema, isoDate, objectIdSchema, shortText } from './common';

export const CURRICULUM_STATUSES = ['draft', 'active', 'archived'] as const;
export type CurriculumStatus = (typeof CURRICULUM_STATUSES)[number];

export const REQUIREMENT_KINDS = ['core', 'elective', 'general'] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/**
 * A required course named by CODE, not a course id. This keeps the curriculum (org context)
 * decoupled from the catalog (course context) so the dependency graph stays acyclic — binding a
 * code to a live Course doc is a read-time join, done by a higher-level read model later.
 */
export const requirementSchema = z
  .object({
    courseCode: codeSchema,
    title: shortText,
    credits: z.number().int().min(1).max(20),
    kind: z.enum(REQUIREMENT_KINDS),
  })
  .strict();

// Create a NEW curriculum version. `version` is assigned by the service (max+1), never by the client.
export const curriculumCreateSchema = z
  .object({
    programId: objectIdSchema,
    requirements: z.array(requirementSchema).min(1).max(200),
  })
  .strict();

export const curriculumViewSchema = z.object({
  id: z.string(),
  programId: z.string(),
  version: z.number(),
  status: z.enum(CURRICULUM_STATUSES),
  requirements: z.array(requirementSchema),
  totalCredits: z.number(),
  createdAt: isoDate,
});

export type Requirement = z.infer<typeof requirementSchema>;
export type CurriculumCreate = z.infer<typeof curriculumCreateSchema>;
export type CurriculumView = z.infer<typeof curriculumViewSchema>;
