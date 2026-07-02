import { AbilityBuilder, createMongoAbility, type MongoAbility } from '@casl/ability';
import { permissionsForRoles, PRIVILEGED_ROLES, type Role } from '@ums/shared';

// Default MongoAbility tuple ([string action, Subject]); permissive enough for string subjects
// and `subject('Student', { ownerId })`-tagged objects used in scope checks.
export type AppAbility = MongoAbility;

/** Subjects whose records are "owned" by a user; self-scoped roles only act on their own. */
const OWNED_SUBJECTS = new Set(['Student', 'Invoice', 'Grade']);

export interface AbilityContext {
  userId: string;
}

function toSubject(resource: string): string {
  return resource.charAt(0).toUpperCase() + resource.slice(1);
}

/**
 * Build a CASL ability from the user's roles. Privileged roles (campus/dept-wide) act
 * unconditionally; self-scoped roles can only act on records they own (ownerId === userId).
 * This is the ABAC scope layer; route-level permission gating is handled by PermissionsGuard.
 */
export function buildAbility(roles: Role[], ctx: AbilityContext): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);
  const privileged = roles.some((r) => PRIVILEGED_ROLES.includes(r));

  for (const permission of permissionsForRoles(roles)) {
    const [resource, action] = permission.split('.') as [string, string];
    const subject = toSubject(resource);
    if (OWNED_SUBJECTS.has(subject) && !privileged) {
      can(action, subject, { ownerId: ctx.userId });
    } else {
      can(action, subject);
    }
  }
  return build();
}
