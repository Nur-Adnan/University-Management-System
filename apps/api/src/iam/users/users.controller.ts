import { Controller, Get, Query } from '@nestjs/common';
import {
  paginationMeta,
  paginationQuerySchema,
  type PaginatedResult,
  type Role,
  type UserStatus,
} from '@ums/shared';
import { RequirePermissions } from '../rbac/require-permissions.decorator';
import { UsersService } from './users.service';

interface UserListItem {
  id: string;
  email: string;
  roles: Role[];
  status: UserStatus;
}

@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /** Directory of domain users. Registrar/Admin only (a Student is denied). */
  @Get()
  @RequirePermissions('user.read')
  async list(@Query() query: Record<string, unknown>): Promise<PaginatedResult<UserListItem>> {
    const { page, pageSize } = paginationQuerySchema.parse(query);
    const [docs, total] = await this.users.list((page - 1) * pageSize, pageSize);
    return {
      data: docs.map((u) => ({
        id: String(u._id),
        email: u.email,
        roles: u.roles,
        status: u.status,
      })),
      meta: paginationMeta(total, { page, pageSize }),
    };
  }
}
