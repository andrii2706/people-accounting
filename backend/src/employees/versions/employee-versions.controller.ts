import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, EntityScope } from '../../common/decorators/auth.decorators.js';
import type { AuthUser, Scope } from '../../shared/interfaces/auth.interface.js';
import { EmployeesService } from '../employees.service.js';
import { RestoreVersionDto, VersionAsOfQueryDto } from './employee-versions.dto.js';
import { EmployeeVersionsService } from './employee-versions.service.js';

/**
 * «Дані станом на дату» and «Повернути попередні дані». The same access as the card itself: the staff roles of
 * the legal entity of the employee (the accountant and the vendor never reach these routes — AuthGuard), and
 * whoever may edit a card may restore one.
 */
@ApiTags('employees')
@Controller('employees/:id/versions')
export class EmployeeVersionsController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly versions: EmployeeVersionsService,
  ) {}

  @Get()
  async list(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope) {
    await this.employees.assertAccess(id, scope);
    return this.versions.list(id);
  }

  @Get('as-of')
  async asOf(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: VersionAsOfQueryDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.employees.assertAccess(id, scope);
    return this.versions.asOf(id, query.date, user);
  }

  @Get(':versionId')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.employees.assertAccess(id, scope);
    return this.versions.get(id, versionId, user);
  }

  @Post(':versionId/restore')
  @HttpCode(200)
  async restore(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body() dto: RestoreVersionDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.employees.assertAccess(id, scope);
    return this.versions.restore(id, versionId, dto, user);
  }
}
