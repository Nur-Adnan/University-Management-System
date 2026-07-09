import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StudentsModule } from '../students/students.module';
import { Notification, NotificationSchema } from './schemas/notification.schema';
import { NotificationRepository } from './notification.repository';
import { NotificationService } from './notification.service';
import { NotificationController } from './notification.controller';

/**
 * In-app notifications — a persisted, self-scoped inbox. Subscribes to domain events on the global
 * `DomainEventBus` (currently `grade.published`) and fans them out to the affected students. Nothing
 * imports this module; it depends on `students` only to resolve studentId → personId recipients.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Notification.name, schema: NotificationSchema }]),
    StudentsModule, // StudentService (studentId -> personId resolution)
  ],
  controllers: [NotificationController],
  providers: [NotificationRepository, NotificationService],
})
export class NotificationsModule {}
