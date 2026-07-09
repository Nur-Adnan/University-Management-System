import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { NotFoundError, type GradePublishedEvent, type PaginationQuery } from '@ums/shared';
import type { RepoContext } from '../database/types';
import { DomainEventBus } from '../events/domain-event-bus';
import { StudentService } from '../students/student.service';
import { NotificationRepository, type NotificationInsert } from './notification.repository';
import type { NotificationDocument } from './schemas/notification.schema';

/** Self-scoped inbox context (RequestContext satisfies it structurally). */
export interface NotificationScope extends RepoContext {
  personId: string | null;
}

@Injectable()
export class NotificationService implements OnModuleInit {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly repo: NotificationRepository,
    private readonly students: StudentService,
    private readonly bus: DomainEventBus,
  ) {}

  onModuleInit(): void {
    // Return a Promise<void> so the bus's error isolation still catches a failed fan-out.
    this.bus.on('grade.published', async (event) => {
      await this.onGradePublished(event);
    });
  }

  /**
   * Fan a published-grade event out to one notification per affected student. Best-effort and
   * system-generated (no request user): the bus isolates any failure here from the grade publish.
   */
  async onGradePublished(event: GradePublishedEvent): Promise<NotificationDocument[]> {
    const ctx: RepoContext = { tenantId: event.tenantId, campusId: null, userId: 'system' };
    const personIds = await this.students.personIdsByIds(event.studentIds, ctx);
    const items: NotificationInsert[] = [];
    for (const studentId of event.studentIds) {
      const personId = personIds.get(studentId);
      if (!personId) {
        this.logger.warn(`grade.published: could not resolve a person for student ${studentId}`);
        continue;
      }
      items.push({
        personId,
        type: 'grade.published',
        title: 'Grade published',
        body: `Your grade for ${event.courseCode} — ${event.courseTitle} (${event.termName}) is now available.`,
        link: '/transcript',
      });
    }
    return this.repo.createMany(items, ctx);
  }

  list(
    query: PaginationQuery,
    scope: NotificationScope,
  ): Promise<[NotificationDocument[], number]> {
    if (!scope.personId) return Promise.resolve([[], 0]);
    return this.repo.listForPerson(scope.personId, query, scope);
  }

  unreadCount(scope: NotificationScope): Promise<number> {
    if (!scope.personId) return Promise.resolve(0);
    return this.repo.unreadCount(scope.personId, scope);
  }

  /** Mark one of the caller's notifications read. 404 (not 403) if it isn't theirs — don't leak. */
  async markRead(id: string, scope: NotificationScope): Promise<void> {
    if (!scope.personId || !(await this.repo.markRead(id, scope.personId, scope))) {
      throw new NotFoundError('Notification not found');
    }
  }

  markAllRead(scope: NotificationScope): Promise<number> {
    if (!scope.personId) return Promise.resolve(0);
    return this.repo.markAllRead(scope.personId, scope);
  }
}
