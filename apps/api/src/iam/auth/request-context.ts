import type { Permission, Role, UserStatus } from '@ums/shared';
import type { AppAbility } from '../rbac/ability.factory';

/**
 * Per-request authenticated identity, built by AuthGuard and consumed downstream. Carries
 * `tenantId`/`campusId`/`userId` so it is structurally a `RepoContext` (scope passes straight
 * through to repositories without a converter).
 */
export interface RequestContext {
  userId: string;
  supabaseId: string;
  email: string;
  roles: Role[];
  permissions: Permission[];
  tenantId: string;
  campusId: string | null;
  /** Link to the user's Person record, if any — used for record-level "owns this" scope checks. */
  personId: string | null;
  status: UserStatus;
  ability: AppAbility;
}

/**
 * Structural subset of the Express request we rely on, plus our attached context. Defined
 * structurally so the IAM layer doesn't take a direct dependency on Express types.
 */
export interface AuthedRequest {
  headers: { authorization?: string };
  ip?: string;
  method: string;
  path: string;
  context?: RequestContext;
}
