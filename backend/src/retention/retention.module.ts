import { Module } from '@nestjs/common';
import { EmployeesModule } from '../employees/employees.module.js';
import { EmployeeFilesService } from '../employees/files/employee-files.service.js';
import { EMPLOYEE_FILES_REMOVER, RetentionService } from './retention.service.js';

/** The retention term of personal data, run by the daily job (DailyJobService). */
@Module({
  imports: [EmployeesModule],
  providers: [RetentionService, { provide: EMPLOYEE_FILES_REMOVER, useExisting: EmployeeFilesService }],
  exports: [RetentionService],
})
export class RetentionModule {}
