import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@ums/shared';

export const PERMISSIONS_KEY = 'ums:permissions';

/** Route-level permission requirement, enforced by PermissionsGuard (all must be held). */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
