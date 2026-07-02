import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'ums:isPublic';

/** Marks a route as public — AuthGuard skips authentication for it. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
