import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  personCreateSchema,
  personUpdateSchema,
  type PaginatedResult,
  type PersonView,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { PersonService } from './person.service';
import type { PersonDocument } from './schemas/person.schema';

/** Maps a Person doc to its view. nationalId is never exposed — only whether one is on file. */
function toView(p: PersonDocument): PersonView {
  return {
    id: String(p._id),
    fullName: p.fullName,
    gender: p.gender,
    dateOfBirth: p.dateOfBirth?.toISOString(),
    email: p.email,
    phone: p.phone,
    hasNationalId: Boolean(p.nationalId),
    createdAt: p.createdAt.toISOString(),
  };
}

@Controller('people')
export class PersonController {
  constructor(private readonly people: PersonService) {}

  @Get()
  @RequirePermissions('person.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<PersonView>> {
    const query = parsePagination(q);
    return toPaginated(await this.people.list(query, user), query, toView);
  }

  @Get(':id')
  @RequirePermissions('person.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<PersonView> {
    return toView(await this.people.get(id, user));
  }

  @Post()
  @RequirePermissions('person.manage')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<PersonView> {
    return toView(await this.people.create(personCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('person.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<PersonView> {
    return toView(await this.people.update(id, personUpdateSchema.parse(body), user));
  }

  @Delete(':id')
  @RequirePermissions('person.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.people.remove(id, user);
    return { success: true };
  }
}
