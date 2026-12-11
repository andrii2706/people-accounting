import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, EntityScope, Roles } from '../common/decorators/auth.decorators.js';
import { assertInScope } from '../common/utils/entity-scope.utils.js';
import { ENTITY_NOT_FOUND } from '../legal-entities/legal-entities.constants.js';
import { docxFile } from '../common/utils/file-response.utils.js';
import { parsePastReportDate } from '../reports/utils/report-params.utils.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';
import type {
  VtoDeadlineView,
  VtoDriverView,
  VtoPreview,
  VtoSettingsView,
  VtoVehicleView,
} from '../shared/interfaces/vto.interface.js';
import { ENTITY_ROLES } from '../users/users.constants.js';
import { CreateVtoVehicleDto, UpdateVtoVehicleDto, VtoSettingsDto } from './vto.dto.js';
import { VtoService } from './vto.service.js';

/**
 * «Транспорт (ВТО)» of a legal entity: its vehicles and machinery, the settings of the statement, the preview on a date
 * and the deadline. Like the reports and the letters: HR, the director, the administrator of the legal entity — within
 * it, the main administrator — any; the accountant never (403 by the guard). The journal keeps ids only.
 */
@ApiTags('legal-entities')
@Controller('legal-entities/:id/vto')
export class VtoController {
  constructor(
    private readonly vto: VtoService,
    private readonly audit: AuditService,
  ) {}

  @Get('vehicles')
  @Roles('ADMIN', ...ENTITY_ROLES)
  vehicles(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope): Promise<VtoVehicleView[]> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    return this.vto.vehicles(id);
  }

  @Post('vehicles')
  @Roles('ADMIN', ...ENTITY_ROLES)
  async createVehicle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateVtoVehicleDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<VtoVehicleView> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    const view = await this.vto.createVehicle(id, dto);
    await this.audit.log('vto-vehicle', view.id, 'CREATE', { legalEntityId: [null, id] }, user);
    return view;
  }

  @Patch('vehicles/:vehicleId')
  @Roles('ADMIN', ...ENTITY_ROLES)
  async updateVehicle(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Body() dto: UpdateVtoVehicleDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<VtoVehicleView> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    const view = await this.vto.updateVehicle(id, vehicleId, dto);
    // the names of the fields sent, never their values
    await this.audit.log('vto-vehicle', vehicleId, 'UPDATE', { fields: [null, Object.keys(dto).join(', ')] }, user);
    return view;
  }

  /** A vehicle entered by mistake; one sold or written off gets the date it was taken off the books instead. */
  @Delete('vehicles/:vehicleId')
  @HttpCode(204)
  @Roles('ADMIN', ...ENTITY_ROLES)
  async removeVehicle(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<void> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    await this.vto.removeVehicle(id, vehicleId);
    await this.audit.log('vto-vehicle', vehicleId, 'DELETE', { legalEntityId: [id, null] }, user);
  }

  @Get('settings')
  @Roles('ADMIN', ...ENTITY_ROLES)
  settings(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope): Promise<VtoSettingsView> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    return this.vto.settings(id);
  }

  @Put('settings')
  @Roles('ADMIN', ...ENTITY_ROLES)
  async saveSettings(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VtoSettingsDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<VtoSettingsView> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    const view = await this.vto.saveSettings(id, dto);
    await this.audit.log('vto-settings', id, 'UPDATE', { fields: [null, Object.keys(dto).join(', ')] }, user);
    return view;
  }

  /** What the statement on the date would hold (not saved) and what to check before forming it. */
  @ApiQuery({ name: 'date', required: false, description: 'РРРР-ММ-ДД, не пізніше сьогодні; без неї — сьогодні' })
  @Get('preview')
  @Roles('ADMIN', ...ENTITY_ROLES)
  preview(
    @Param('id', ParseUUIDPipe) id: string,
    @EntityScope() scope: Scope,
    @Query('date') date?: string,
  ): Promise<VtoPreview> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    return this.vto.preview(id, parsePastReportDate(date));
  }

  /** The statement on the date as a Word file (the statement alone, without a letter). */
  @ApiQuery({ name: 'date', required: false, description: 'РРРР-ММ-ДД, не пізніше сьогодні; без неї — сьогодні' })
  @Get('statement/docx')
  @Roles('ADMIN', ...ENTITY_ROLES)
  async statementDocx(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
    @Query('date') date?: string,
  ) {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    const d = parsePastReportDate(date);
    const { buffer, filename } = await this.vto.statementDocx(id, d);
    await this.audit.log('vto-statement', id, 'EXPORT', { reportDate: [null, d] }, user);
    return docxFile(buffer, filename);
  }

  /** The drivers working today (marked «Водій» in the card) with the vehicles assigned to them. */
  @Get('drivers')
  @Roles('ADMIN', ...ENTITY_ROLES)
  drivers(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope): Promise<VtoDriverView[]> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    return this.vto.drivers(id);
  }

  @Get('deadline')
  @Roles('ADMIN', ...ENTITY_ROLES)
  deadline(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope): Promise<VtoDeadlineView> {
    assertInScope(scope, id, ENTITY_NOT_FOUND);
    return this.vto.deadline(id);
  }
}
