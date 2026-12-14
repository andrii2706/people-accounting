import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { ReconciliationPart } from '../shared/interfaces/document.interface.js';
import type { LabelPrintData } from '../shared/interfaces/label-settings.interface.js';
import { ApiTags } from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, EntityScope } from '../common/decorators/auth.decorators.js';
import { attachmentFile, docxFile, documentFile } from '../common/utils/file-response.utils.js';
import {
  CreateChangeNoticeDto,
  CreateChangeNoticesDto,
  CreateExternalNoticeDto,
  NoticeQueryDto,
  CreateReportLetterDto,
  CreateVtoLetterDto,
  CreateVtoDisposalLetterDto,
  LetterQueryDto,
  MarkSentDto,
  NoticeRegistryQueryDto,
  UpdateDeliveryDto,
  UpdateLetterDto,
} from './letters.dto.js';
import { PROOF_MAX_BYTES } from './letters.constants.js';
import { LettersService } from './letters.service.js';
import { letterIds } from './utils/letters.utils.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';
import type { UploadedProof } from '../shared/interfaces/letter.interface.js';
import { scopedEntity } from '../common/utils/entity-scope.utils.js';

@ApiTags('letters')
@Controller('letters')
export class LettersController {
  constructor(
    private readonly letters: LettersService,
    private readonly audit: AuditService,
  ) {}

  /** Letters of the user's legal entity (the main administrator — of all). */
  @Get()
  list(@Query() query: LetterQueryDto, @EntityScope() scope: Scope) {
    return this.letters.list(query, scope);
  }

  /** Notices for several employees: one letter per TCK. Returns the created letters. */
  @Post('change-notices')
  async createChangeNotices(
    @Body() dto: CreateChangeNoticesDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertEmployees(dto.employeeIds, scope);
    return this.letters.createChangeNotices(dto, user);
  }

  @Post('change-notice')
  async createChangeNotice(
    @Body() dto: CreateChangeNoticeDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertEmployees([dto.employeeId], scope);
    return this.letters.createChangeNotice(dto, user);
  }

  /** A notice sent before the system — entered by hand with its real number and date. */
  @Post('external-notice')
  async createExternalNotice(
    @Body() dto: CreateExternalNoticeDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertEmployees([dto.employeeId], scope);
    return this.letters.createExternalNotice(dto, user);
  }

  /** Register a letter with the lists / operational report. */
  @Post('report')
  async createReport(@Body() dto: CreateReportLetterDto, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    // a report is formed for the user's legal entity (the main administrator chooses it)
    dto.legalEntityId = scopedEntity(scope, dto.legalEntityId) ?? undefined;
    await this.letters.assertEmployees(dto.employeeIds ?? [], scope);
    return this.letters.createReportLetter(dto, user);
  }

  /** «Відомість ВТО»: the statement on the date frozen into a new letter (the user's legal entity). */
  @Post('vto')
  createVto(@Body() dto: CreateVtoLetterDto, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    dto.legalEntityId = scopedEntity(scope, dto.legalEntityId) ?? undefined;
    return this.letters.createVtoLetter(dto, user);
  }

  /** «Повідомлення про відчуження»: the vehicles taken off the books frozen into a new letter (p. 15, 7 days). */
  @Post('vto-disposal')
  createVtoDisposal(
    @Body() dto: CreateVtoDisposalLetterDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    dto.legalEntityId = scopedEntity(scope, dto.legalEntityId) ?? undefined;
    return this.letters.createVtoDisposalLetter(dto, user);
  }

  /** Envelope labels for one or many letters (.docx): ?ids=<uuid>,<uuid> */
  @Get('labels')
  async labels(@Query('ids') ids: string | undefined, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    const list = letterIds(ids);
    const { buffer, filename } = await this.letters.labels(list, scope);
    await this.audit.log(
      'letter',
      list.length === 1 ? list[0] : null,
      'EXPORT',
      { labels: [null, list.join(',')] },
      user,
    );
    return docxFile(buffer, filename);
  }

  /** The same labels as data — printed from the browser with the settings of each legal entity. */
  @Get('labels/print')
  async labelsPrint(
    @Query('ids') ids: string | undefined,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ): Promise<LabelPrintData> {
    const list = letterIds(ids);
    const data = await this.letters.labelPrintData(list, scope);
    await this.audit.log(
      'letter',
      list.length === 1 ? list[0] : null,
      'EXPORT',
      { labelsPrint: [null, list.join(',')] },
      user,
    );
    return data;
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    return this.letters.get(id);
  }

  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLetterDto, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    return this.letters.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    return this.letters.remove(id);
  }

  @Get(':id/docx')
  async docx(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    const { buffer, filename } = await this.letters.document(id);
    await this.audit.log('letter', id, 'EXPORT', { file: [null, filename] }, user);
    return documentFile(buffer, filename);
  }

  /**
   * Reconciliation: the cover letter with the inventory (?part=cover), the inventory form 107 (?part=inventory)
   * or a .zip with the cover letter, the extract, the inventory form 107 and the envelope label (all).
   */
  @Get(':id/reconciliation')
  async reconciliation(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('part') part: string | undefined,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    const which: ReconciliationPart = part === 'cover' || part === 'inventory' ? part : 'all';
    const { buffer, filename } = await this.letters.reconciliation(id, which);
    await this.audit.log('letter', id, 'EXPORT', { file: [null, filename] }, user);
    return documentFile(buffer, filename);
  }

  /** The inventory for the post office (form 107) — the operational report and other letters. */
  @Get(':id/inventory')
  async inventory(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    const { buffer, filename } = await this.letters.inventory(id);
    await this.audit.log('letter', id, 'EXPORT', { file: [null, filename] }, user);
    return documentFile(buffer, filename);
  }

  /** Everything for the envelope in one .zip, each document a file of its own (letter, form 107, label). */
  @Get(':id/post-package')
  async postPackage(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    const { buffer, filename } = await this.letters.postPackage(id);
    await this.audit.log('letter', id, 'EXPORT', { file: [null, filename] }, user);
    return documentFile(buffer, filename);
  }

  /** Mark as handed over to the TCK (Ukrposhta, by hand, document management system, e-cabinet). */
  @Post(':id/mark-sent')
  @HttpCode(200)
  async markSent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkSentDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    return this.letters.markSent(id, user, dto);
  }

  /** Delivery details added later: the tracking number, the TCK incoming number and date. */
  @Patch(':id/delivery')
  async updateDelivery(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliveryDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    return this.letters.updateDelivery(id, user, dto);
  }

  /** Proof of handing over: a stamped copy, a post receipt, a delivery notice (PDF / JPG / PNG, ≤ 5 MB). */
  @Post(':id/proofs')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PROOF_MAX_BYTES, files: 1 } }))
  async addProof(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedProof | undefined,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    return this.letters.addProof(id, file, user);
  }

  @Get(':id/proofs/:proofId')
  async proofFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('proofId', ParseUUIDPipe) proofId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    const { buffer, fileName, mime } = await this.letters.proofFile(id, proofId);
    await this.audit.log('letter', id, 'EXPORT', { proof: [null, fileName] }, user);
    return attachmentFile(buffer, fileName, mime);
  }

  @Delete(':id/proofs/:proofId')
  @HttpCode(204)
  async removeProof(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('proofId', ParseUUIDPipe) proofId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    await this.letters.removeProof(id, proofId, user);
  }
}

/** Stored change notices (Annex 4) — history per employee and re-printing of a single notice. */
@ApiTags('letters')
@Controller('change-notices')
export class ChangeNoticesController {
  constructor(
    private readonly letters: LettersService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@Query() query: NoticeQueryDto, @EntityScope() scope: Scope) {
    return this.letters.notices(query, scope);
  }

  /** All notices of the scope, page by page — «Надіслані» on «Повідомлення ТЦК». */
  @Get('registry')
  registry(@Query() query: NoticeRegistryQueryDto, @EntityScope() scope: Scope) {
    return this.letters.noticeRegistry(query, scope);
  }

  /** «Створити таке саме»: a new draft letter with the same notice for the same employee (data from the card now). */
  @Post(':id/copy')
  copy(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    return this.letters.copyNotice(id, user, scope);
  }

  @Get(':id/docx')
  async docx(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    const { buffer, filename, letterId } = await this.letters.noticeDocument(id, scope);
    await this.audit.log('letter', letterId, 'EXPORT', { notice: [null, filename] }, user);
    return docxFile(buffer, filename);
  }
}
