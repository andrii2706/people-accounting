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
import { EmployeeFile } from './entities/employee-file.entity.js';
import { EmployeeFilesController } from './files/employee-files.controller.js';
import { EmployeeFilesService } from './files/employee-files.service.js';
import { EmployeeRulesController } from './rules/employee-rules.controller.js';
import { EmployeeRulesService } from './rules/employee-rules.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Employee, FamilyMember, EmployeeChange, AuditLog, Tck, EmployeeVersion, EmployeeFile]),
  ],
  // the import, rules and files controllers first: their fixed paths (employees/import/…, employees/rules.docx…)
  // must not be taken by employees/:id
  controllers: [
    EmployeeImportController,
    EmployeeRulesController,
    EmployeeFilesController,
    EmployeeVersionsController,
    EmployeesController,
  ],
  providers: [
    EmployeesService,
    EmployeeImportService,
    EmployeeVersionStore,
    EmployeeVersionsService,
    EmployeeRulesService,
    EmployeeFilesService,
  ],
  // EmployeeFilesService.removeAllForEmployee — for the anonymisation after the retention term
  exports: [EmployeesService, EmployeeVersionStore, EmployeeFilesService, TypeOrmModule],
})
export class EmployeesModule {}
