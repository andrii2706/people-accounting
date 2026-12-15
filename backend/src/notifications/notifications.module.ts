import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Employee } from '../employees/entities/employee.entity.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { VtoVehicle } from '../vto/entities/vto-vehicle.entity.js';
import { QuotaRecalculation } from '../legal-entities/quota-recalculation.entity.js';
import { Organization } from '../organization/organization.entity.js';
import { User } from '../users/user.entity.js';
import { UsersModule } from '../users/users.module.js';
import { DailyJobService } from './daily-job.service.js';
import { MailService } from './mail.service.js';
import { NotificationLog } from './notification-log.entity.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { QuotaWatchService } from './quota-watch.service.js';
import { RetentionModule } from '../retention/retention.module.js';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Organization,
      NotificationLog,
      Employee,
      LegalEntity,
      QuotaRecalculation,
      OutgoingLetter,
      VtoVehicle,
    ]),
    UsersModule,
    RetentionModule,
  ],
  controllers: [NotificationsController],
  providers: [MailService, NotificationsService, DailyJobService, QuotaWatchService],
  // MailService: the outbox of signed contracts needs the SMTP answer itself (accepted / the error) to retry
  exports: [MailService, NotificationsService, DailyJobService, QuotaWatchService],
})
export class NotificationsModule {}
