import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tck } from '../dictionaries/tck.entity.js';
import { EmployeesController } from './employees.controller.js';
import { EmployeesService } from './employees.service.js';
import { AuditLog } from './entities/audit-log.entity.js';
import { EmployeeChange } from './entities/employee-change.entity.js';
import { Employee } from './entities/employee.entity.js';
import { FamilyMember } from './entities/family-member.entity.js';
import { EmployeeImportController } from './import/employee-import.controller.js';
import { EmployeeImportService } from './import/employee-import.service.js';
import { EmployeeVersion } from './entities/employee-version.entity.js';
import { EmployeeVersionStore } from './versions/employee-version-store.service.js';
import { EmployeeVersionsController } from './versions/employee-versions.controller.js';
import { EmployeeVersionsService } from './versions/employee-versions.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Employee, FamilyMember, EmployeeChange, AuditLog, Tck, EmployeeVersion])],
  // the import controller first: its fixed paths (employees/import/…) must not be taken by employees/:id
  controllers: [EmployeeImportController, EmployeeVersionsController, EmployeesController],
  providers: [EmployeesService, EmployeeImportService, EmployeeVersionStore, EmployeeVersionsService],
  exports: [EmployeesService, EmployeeVersionStore, TypeOrmModule],
})
export class EmployeesModule {}
