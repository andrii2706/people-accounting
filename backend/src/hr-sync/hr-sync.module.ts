import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tck } from '../dictionaries/tck.entity.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { User } from '../users/user.entity.js';
import { HrSyncBatch } from './entities/hr-sync-batch.entity.js';
import { HrSyncFetchRequest } from './entities/hr-sync-fetch-request.entity.js';
import { HrSyncSettings } from './entities/hr-sync-settings.entity.js';
import { HrPushController, HrSyncController } from './hr-sync.controller.js';
import { HrFetchRequestsService } from './hr-fetch-requests.service.js';
import { HrSyncService } from './hr-sync.service.js';

/**
 * Employees from 1C / BAS (ЗУП, Бухгалтерія): push with a key or OData reading — once per legal entity;
 * a repeat only with the approval of the director. No scheduled runs.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([HrSyncSettings, HrSyncBatch, HrSyncFetchRequest, Tck, LegalEntity, User]),
    EmployeesModule,
  ],
  providers: [HrSyncService, HrFetchRequestsService],
  controllers: [HrSyncController, HrPushController],
  exports: [HrSyncService],
})
export class HrSyncModule {}
