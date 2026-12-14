import { Controller, Get, Query } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { NIL_UUID } from '../common/constants/common.constants.js';
import { formatUa } from '../common/utils/dates.utils.js';
import { docxFile, fileNamePart, listsFile } from '../common/utils/file-response.utils.js';
import { EXTRACT_FILE_NAME } from './lists/lists.constants.js';
import { parseEntityId, parseListGroups, parseReportDate, parseTckId } from './utils/report-params.utils.js';
import { CurrentUser, EntityScope } from '../common/decorators/auth.decorators.js';
import { scopedEntity } from '../common/utils/entity-scope.utils.js';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { ReportsService } from './reports.service.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly audit: AuditService,
  ) {}

  @Get('dashboard')
  dashboard(@EntityScope() scope: Scope, @Query('date') date?: string) {
    return this.reports.dashboard(parseReportDate(date), scope);
  }

  @ApiQuery({ name: 'groups', required: false, description: 'G1,G1R,G2,…' })
  @ApiQuery({ name: 'entity', required: false, description: 'id юридичної особи; без нього — усі' })
  @Get('lists')
  lists(
    @EntityScope() scope: Scope,
    @Query('date') date?: string,
    @Query('groups') groups?: string,
    @Query('entity') entity?: string,
  ) {
    return this.reports.lists(parseReportDate(date), {
      groups: parseListGroups(groups),
      legalEntityId: scopedEntity(scope, parseEntityId(entity)),
    });
  }

  @ApiQuery({ name: 'entity', required: false, description: 'id юридичної особи; без нього — усі' })
  @Get('extracts')
  extracts(@EntityScope() scope: Scope, @Query('date') date?: string, @Query('entity') entity?: string) {
    return this.reports.extracts(parseReportDate(date), scopedEntity(scope, parseEntityId(entity)));
  }

  @ApiQuery({ name: 'ids', required: false, description: 'id працівників для витягу через кому' })
  @ApiQuery({ name: 'tck', required: false, description: 'id ТЦК — витяг про осіб, які перебувають там на обліку' })
  @Get('lists/docx')
  async listsDocx(
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
    @Query('date') date?: string,
    @Query('groups') groups?: string,
    @Query('ids') ids?: string,
    @Query('entity') entity?: string,
    @Query('tck') tck?: string,
  ) {
    const d = parseReportDate(date);
    const tckId = parseTckId(tck);
    await this.audit.log(
      'report',
      NIL_UUID,
      'EXPORT',
      { lists: [null, `${d} ${groups ?? 'all'}${ids ? ` ids=${ids}` : ''}${tckId ? ` tck=${tckId}` : ''}`] },
      user,
    );
    const doc = await this.reports.listsDocx(d, {
      groups: parseListGroups(groups),
      onlyIds: ids?.split(',').filter(Boolean),
      legalEntityId: scopedEntity(scope, parseEntityId(entity)),
      tckId,
    });
    // an extract — named as the page: «Витяг зі списків персонального обліку для звірок <ТЦК> 02.12.2026»
    const name =
      ids || tckId
        ? [EXTRACT_FILE_NAME, doc.tckName ? fileNamePart(doc.tckName) : '', formatUa(d)].filter(Boolean).join(' ')
        : `Списки військового обліку ${d}`;
    return listsFile(doc, name);
  }

  @Get('operational')
  operational(@EntityScope() scope: Scope, @Query('date') date?: string, @Query('entity') entity?: string) {
    return this.reports.operational(parseReportDate(date), scopedEntity(scope, parseEntityId(entity)));
  }

  @Get('operational/docx')
  async operationalDocx(
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
    @Query('date') date?: string,
    @Query('entity') entity?: string,
  ) {
    const d = parseReportDate(date);
    await this.audit.log('report', NIL_UUID, 'EXPORT', { operational: [null, d] }, user);
    return docxFile(
      await this.reports.operationalDocx(d, null, scopedEntity(scope, parseEntityId(entity))),
      `Відомість оперативного обліку ${d}.docx`,
    );
  }

  /** «Кандидати на бронювання»: liable employees not reserved and without a deferral in force (.docx). */
  @ApiQuery({ name: 'entity', required: false, description: 'id юридичної особи; без нього — усі' })
  @Get('reservation-candidates/docx')
  async reservationCandidatesDocx(
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
    @Query('date') date?: string,
    @Query('entity') entity?: string,
  ) {
    const d = parseReportDate(date);
    await this.audit.log('report', NIL_UUID, 'EXPORT', { reservationCandidates: [null, d] }, user);
    return docxFile(
      await this.reports.reservationCandidatesDocx(d, scopedEntity(scope, parseEntityId(entity))),
      `Кандидати на бронювання ${d}.docx`,
    );
  }
}
