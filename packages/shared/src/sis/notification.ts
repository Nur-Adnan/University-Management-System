import { z } from 'zod';
import { isoDate } from './common';

/** Notification kinds. v1 has one; the list grows as more producers are wired. */
export const NOTIFICATION_TYPES = ['grade.published'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** A notification as returned to its recipient. `read` is derived from `readAt` server-side. */
export const notificationViewSchema = z.object({
  id: z.string(),
  type: z.enum(NOTIFICATION_TYPES),
  title: z.string(),
  body: z.string(),
  link: z.string().optional(),
  read: z.boolean(),
  createdAt: isoDate,
});
export type NotificationView = z.infer<typeof notificationViewSchema>;

export const unreadCountSchema = z.object({ count: z.number().int().nonnegative() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;

/**
 * Payload of the `grade.published` domain event. Carries the minimal denormalized data a subscriber
 * needs so it never has to re-query across modules. Emitted by grading after a section is published.
 */
export interface GradePublishedEvent {
  /** The tenant the publish happened in — the subscriber creates notifications in this tenant. */
  tenantId: string;
  sectionId: string;
  courseCode: string;
  courseTitle: string;
  termName: string;
  studentIds: string[];
}

/** Event-name constants — the single source of truth shared by producers and subscribers. */
export const DOMAIN_EVENTS = {
  gradePublished: 'grade.published',
} as const;

/** Event name → payload. The in-process `DomainEventBus` is typed against this map. */
export interface DomainEventMap {
  'grade.published': GradePublishedEvent;
}
