import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditService } from '../../audit/audit.service.js';
import { CurrentUser, EntityScope, Roles } from '../../common/decorators/auth.decorators.js';
import { formatUa, todayIso } from '../../common/utils/dates.utils.js';
import { attachmentFile, docxFile } from '../../common/utils/file-response.utils.js';
import { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import { parseEntityId } from '../../reports/utils/report-params.utils.js';
import type { AuthUser, Scope } from '../../shared/interfaces/auth.interface.js';
import type { EmployeeFileView, UploadedEmployeeFile } from '../../shared/interfaces/employee-file.interface.js';
import { ENTITY_ROLES } from '../../users/users.constants.js';
import { EmployeesService } from '../employees.service.js';
import { oneEntity } from '../rules/utils/entity-choice.utils.js';
import { CASE_INVENTORY_ONE_ENTITY, EMPLOYEE_FILE_MAX_BYTES } from './employee-files.constants.js';
import { EmployeeFilesService } from './employee-files.service.js';

/**
 * «Копії військово-облікових документів» of a card and «Опис справи» (п. 37, 38). The access is the access to the
 * card: HR, the director, the administrator of the legal entity — within it, the main administrator — any; the
 * accountant never. The journal keeps ids only.
 */
@ApiTags('employees')
@Controller('employees')
@Roles('ADMIN', ...ENTITY_ROLES)
export class EmployeeFilesController {
  constructor(
    private readonly files: EmployeeFilesService,
    private readonly employees: EmployeesService,
    private readonly legalEntities: LegalEntitiesService,
    private readonly audit: AuditService,
  ) {}

  @ApiQuery({ name: 'entity', required: false, description: 'id юридичної особи' })
  @Get('case-inventory.docx')
  async caseInventory(@CurrentUser() user: AuthUser, @EntityScope() scope: Scope, @Query('entity') entity?: string) {
    const legalEntityId = await oneEntity(this.legalEntities, scope, parseEntityId(entity), CASE_INVENTORY_ONE_ENTITY);
    const date = todayIso();
    const buffer = await this.files.caseInventory(legalEntityId, date);
    await this.audit.log('report', legalEntityId, 'EXPORT', { caseInventory: [null, date] }, user);
    return docxFile(buffer, `Опис справи (копії ВОД) ${formatUa(date)}.docx`);
  }

  @Get(':id/files')
  async list(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope): Promise<EmployeeFileView[]> {
    await this.employees.assertAccess(id, scope);
    return this.files.list(id);
  }

  /** A scan / photo of a military registration document: PDF / JPG / PNG, ≤ 5 MB, ≤ 10 per card. */
  @Post(':id/files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: EMPLOYEE_FILE_MAX_BYTES, files: 1 } }))
  async upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedEmployeeFile | undefined,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<EmployeeFileView> {
    await this.employees.assertAccess(id, scope);
    return this.files.upload(id, file, user);
  }

  @Get(':id/files/:fileId')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.employees.assertAccess(id, scope);
    const { buffer, filename, mime } = await this.files.download(id, fileId, user);
    return attachmentFile(buffer, filename, mime);
  }

  @Delete(':id/files/:fileId')
  @HttpCode(204)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<void> {
    await this.employees.assertAccess(id, scope);
    await this.files.remove(id, fileId, user);
  }
}
