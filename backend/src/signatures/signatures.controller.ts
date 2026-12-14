import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, EntityScope } from '../common/decorators/auth.decorators.js';
import { LettersService } from '../letters/letters.service.js';
import { documentMime, P7S_MIME } from '../common/constants/mime.constants.js';
import { attachmentFile } from '../common/utils/file-response.utils.js';
import { AddSignatureDto } from './signatures.dto.js';
import { SignaturesService } from './signatures.service.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';

@ApiTags('signatures')
@Controller()
export class SignaturesController {
  constructor(
    private readonly signatures: SignaturesService,
    private readonly letters: LettersService,
    private readonly audit: AuditService,
  ) {}

  /** Signing settings for the frontend (IIT widget, verification service). */
  @Get('signatures/config')
  config() {
    return this.signatures.config();
  }

  @Get('letters/:id/signatures')
  async state(@Param('id', ParseUUIDPipe) id: string, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    return this.signatures.state(id);
  }

  /** Freeze the document: from now on exactly this file is signed and sent. */
  @Post('letters/:id/freeze')
  @HttpCode(200)
  async freeze(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    return this.signatures.freeze(id, user);
  }

  @Delete('letters/:id/freeze')
  async unfreeze(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @EntityScope() scope: Scope) {
    await this.letters.assertAccess(id, scope);
    return this.signatures.unfreeze(id, user);
  }

  /** Document bytes to sign (exactly these must be signed). */
  @Get('letters/:id/signing-file')
  async signingFile(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    const { buffer, filename } = await this.signatures.frozenDocument(id);
    await this.audit.log('letter', id, 'EXPORT', { file: [null, filename] }, user);
    return attachmentFile(buffer, filename, documentMime(filename));
  }

  @Post('letters/:id/signatures')
  async add(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddSignatureDto,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    return this.signatures.add(id, dto.signature, dto.method, user);
  }

  /** «Перевірити ще раз»: the full KEP check (the chain, OCSP) of a kept signature now. */
  @Post('letters/:id/signatures/:signatureId/check')
  @HttpCode(200)
  async recheck(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('signatureId', ParseUUIDPipe) signatureId: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    return this.signatures.recheck(id, signatureId, user);
  }

  @Get('letters/:id/signatures/:signatureId/file')
  async signatureFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('signatureId', ParseUUIDPipe) signatureId: string,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    const { buffer, filename } = await this.signatures.signatureFile(id, signatureId);
    return attachmentFile(buffer, filename, P7S_MIME);
  }

  @Get('letters/:id/signed-package')
  async signedPackage(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @EntityScope() scope: Scope,
  ) {
    await this.letters.assertAccess(id, scope);
    const { buffer, filename } = await this.signatures.signedPackage(id);
    await this.audit.log('letter', id, 'EXPORT', { file: [null, filename] }, user);
    return attachmentFile(buffer, filename, 'application/zip');
  }
}
