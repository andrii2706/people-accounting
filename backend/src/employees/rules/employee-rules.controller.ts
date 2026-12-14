import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditService } from '../../audit/audit.service.js';
import { NIL_UUID } from '../../common/constants/common.constants.js';
import { CurrentUser, EntityScope, Roles } from '../../common/decorators/auth.decorators.js';
import { todayIso } from '../../common/utils/dates.utils.js';
import { docxFile } from '../../common/utils/file-response.utils.js';
import { buildMilitaryRules } from '../../documents/employee-rules.builder.js';
import { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import { parseEntityId } from '../../reports/utils/report-params.utils.js';
import type { AuthUser, Scope } from '../../shared/interfaces/auth.interface.js';
import type { RulesAcknowledgeResult } from '../../shared/interfaces/employee-rules.interface.js';
import { ENTITY_ROLES } from '../../users/users.constants.js';
import { EmployeesService } from '../employees.service.js';
import { RULES_BULK_MAX, RULES_ONE_ENTITY } from './employee-rules.constants.js';
import { AcknowledgeRulesDto } from './employee-rules.dto.js';
import { EmployeeRulesService } from './employee-rules.service.js';
import { oneEntity } from './utils/entity-choice.utils.js';

/**
 * «Правила військового обліку» (Annex 2, п. 34): the text to hand out, the acknowledgement sheet and the bulk mark
 * «ознайомлені». Like the employee card: HR, the director, the administrator of the legal entity — within it, the
 * main administrator — any; the accountant never. The journal keeps ids only.
 */
@ApiTags('employees')
@Controller('employees')
@Roles('ADMIN', ...ENTITY_ROLES)
export class EmployeeRulesController {
  constructor(
    private readonly rules: EmployeeRulesService,
    private readonly employees: EmployeesService,
    private readonly legalEntities: LegalEntitiesService,
    private readonly audit: AuditService,
  ) {}

  /** Annex 2 word for word — no personal data. */
  @Get('rules.docx')
  async rulesDocx() {
    return docxFile(await buildMilitaryRules(), 'Правила військового обліку.docx');
  }

  @ApiQuery({ name: 'ids', required: false, description: 'id працівників через кому; без них — усі не ознайомлені' })
  @ApiQuery({ name: 'entity', required: false, description: 'id юридичної особи' })
  @Get('rules-sheet.docx')
  async rulesSheet(
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
    @Query('ids') ids?: string,
    @Query('entity') entity?: string,
  ) {
    const chosen = ids?.split(',').filter(Boolean) ?? [];
    if (chosen.length > RULES_BULK_MAX) throw new BadRequestException(`Не більше ${RULES_BULK_MAX} працівників за раз`);
    await this.employees.assertAccessMany(chosen, scope);
    const legalEntityId = chosen.length
      ? null
      : await oneEntity(this.legalEntities, scope, parseEntityId(entity), RULES_ONE_ENTITY);
    const buffer = await this.rules.sheet(legalEntityId, chosen.length ? chosen : null);
    await this.audit.log(
      'report',
      NIL_UUID,
      'EXPORT',
      { rulesSheet: [null, chosen.length ? `ids=${chosen.join(',')}` : `entity=${legalEntityId}`] },
      user,
    );
    return docxFile(buffer, `Аркуш ознайомлення з правилами військового обліку ${todayIso()}.docx`);
  }

  /** The chosen employees signed the rules on this day (each card through its usual save). */
  @Post('rules-acknowledged')
  @HttpCode(200)
  async acknowledge(
    @Body() dto: AcknowledgeRulesDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<RulesAcknowledgeResult> {
    await this.employees.assertAccessMany(dto.employeeIds, scope);
    return this.rules.acknowledge(dto.employeeIds, dto.rulesAcknowledgedAt, user);
  }
}
