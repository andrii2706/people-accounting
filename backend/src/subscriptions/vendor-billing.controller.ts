import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  StreamableFile,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { AllowVendor, CurrentUser, Public, Roles } from '../common/decorators/auth.decorators.js';
import { loadEnv } from '../config/env.js';
import { BankService } from './bank/bank.service.js';
import {
  CONTRACT_MAIL_KIND,
  SERVICE_CONTRACT_MAX_BYTES,
  SERVICE_CONTRACT_PARTY,
  SERVICE_CONTRACT_SIGNATURE_MAX_BYTES,
  STATEMENT_MAX_BYTES,
} from './subscriptions.constants.js';
import { CreateServiceContractDto } from './service-contract.dto.js';
import { ServiceContractService } from './service-contract.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type {
  BillingSettingsView,
  ContractMailKind,
  InvoiceView,
  ServiceContractParty,
  ServiceContractView,
  VendorContractRow,
  VendorContractsView,
  VendorEntityRow,
  VendorSubscriptionRow,
} from '../shared/interfaces/subscription.interface.js';
import { ZIP_MIME } from '../common/constants/mime.constants.js';
import { attachmentFile } from '../common/utils/file-response.utils.js';
import { ContractMailService } from './contract-mail.service.js';
import { OfferGateService } from './offer-gate.service.js';
import {
  BillingRequiredDto,
  BillingSettingsDto,
  ExtendTrialDto,
  IgnoreTransactionDto,
  LinkTransactionDto,
  MarkPaidDto,
  SendInvoiceDto,
  VendorInvoiceDto,
} from './subscriptions.dto.js';
import { SubscriptionsService } from './subscriptions.service.js';

/**
 * The vendor (ТОВ «ПАВ ІТ»): prices and requisites, the subscriptions of the clients, their invoices.
 * No personal data of employees here — only the requisites of the legal entities and who signed up.
 */
@ApiTags('billing')
@AllowVendor()
@Roles('VENDOR', 'ADMIN')
@Controller('billing')
export class VendorBillingController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly bank: BankService,
    private readonly offers: OfferGateService,
    private readonly contractMail: ContractMailService,
    private readonly contractUploads: ServiceContractService,
  ) {}

  /** The legal entities and whether each pays in the module — the vendor's switch. */
  @Get('entities')
  entities(): Promise<VendorEntityRow[]> {
    return this.subscriptions.vendorEntities();
  }

  @Post('entities/:id/required')
  @HttpCode(200)
  async required(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BillingRequiredDto,
    @CurrentUser() user: AuthUser,
  ): Promise<VendorEntityRow> {
    const row = await this.subscriptions.setBillingRequired(id, dto.required, user);
    this.offers.forget(id);
    return row;
  }

  // ── signed documents (sign-up statements, offers, service contracts): the letters to the vendor ─────────────

  @Get('contracts')
  contracts(): Promise<VendorContractsView> {
    return this.contractMail.view();
  }

  /** The signed document and its signature(s) (.zip), byte for byte as stored. */
  @Get('contracts/:kind/:id/download')
  async downloadContract(
    @Param('kind', new ParseEnumPipe(CONTRACT_MAIL_KIND)) kind: ContractMailKind,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    const { buffer, filename } = await this.contractMail.download(kind, id, user);
    return attachmentFile(buffer, filename, ZIP_MIME);
  }

  /** «Надіслати ще раз»: a new letter (an earlier SENT stays in the history), audited. */
  @Post('contracts/:kind/:id/resend')
  @HttpCode(200)
  resendContract(
    @Param('kind', new ParseEnumPipe(CONTRACT_MAIL_KIND)) kind: ContractMailKind,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<VendorContractRow> {
    return this.contractMail.resend(kind, id, user);
  }

  // ── bilateral service contracts: the PDF and both parties' KEP signatures ─────────────────────────────────────

  @Get('service-contracts')
  serviceContracts(): Promise<ServiceContractView[]> {
    return this.contractUploads.list();
  }

  /** «Додати договір», step 1: the final PDF (only PDF) with its number and date. */
  @Post('service-contracts')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: SERVICE_CONTRACT_MAX_BYTES + 1, files: 1, fields: 3 } }),
  )
  createServiceContract(
    @Body() dto: CreateServiceContractDto,
    @UploadedFile() file: { buffer: Buffer; size: number; originalname?: string } | undefined,
    @CurrentUser() user: AuthUser,
  ): Promise<ServiceContractView> {
    return this.contractUploads.create(dto, file, user);
  }

  /** Steps 2 and 3: the customer's and the vendor's .p7s, each verified against the stored PDF. */
  @Post('service-contracts/:id/signatures/:party')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: SERVICE_CONTRACT_SIGNATURE_MAX_BYTES, files: 1, fields: 0 } }),
  )
  addServiceContractSignature(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('party', new ParseEnumPipe(SERVICE_CONTRACT_PARTY)) party: ServiceContractParty,
    @UploadedFile() file: { buffer: Buffer; size: number; originalname?: string } | undefined,
    @CurrentUser() user: AuthUser,
  ): Promise<ServiceContractView> {
    return this.contractUploads.addSignature(id, party, file, user);
  }

  /** «Скасувати» a contract not signed by both yet — its number is free again. */
  @Delete('service-contracts/:id')
  @HttpCode(204)
  async cancelServiceContract(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.contractUploads.cancel(id, user);
  }

  @Post('invoices/:id/send')
  @HttpCode(200)
  send(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SendInvoiceDto, @CurrentUser() user: AuthUser) {
    return this.subscriptions.sendInvoice(id, dto.email, user);
  }

  // ── the bank: read by itself twice a working day ─────────────────────────────────────────────────────────────

  @Get('bank')
  bankStatus() {
    return this.bank.status();
  }

  @Post('bank/sync')
  @HttpCode(200)
  syncNow(@CurrentUser() user: AuthUser) {
    return this.bank.syncNow(user);
  }

  /** The statement file of the bank (1C / CSV): the file stays in memory, never on the disk of the server. */
  @Post('bank/statement')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: STATEMENT_MAX_BYTES + 1, files: 1, fields: 2 } }))
  statement(
    @UploadedFile() file: { buffer: Buffer; size: number; originalname?: string } | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bank.upload(file, user);
  }

  @Post('bank/transactions/:id/link')
  @HttpCode(200)
  link(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkTransactionDto, @CurrentUser() user: AuthUser) {
    return this.bank.link(id, dto, user);
  }

  @Post('bank/transactions/:id/ignore')
  @HttpCode(200)
  ignore(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IgnoreTransactionDto, @CurrentUser() user: AuthUser) {
    return this.bank.ignore(id, dto.note ?? '', user);
  }

  @Get('settings')
  settings(): Promise<BillingSettingsView> {
    return this.subscriptions.settings();
  }

  @Put('settings')
  update(@Body() dto: BillingSettingsDto, @CurrentUser() user: AuthUser): Promise<BillingSettingsView> {
    return this.subscriptions.updateSettings(dto, user);
  }

  @Get('subscriptions')
  list(): Promise<VendorSubscriptionRow[]> {
    return this.subscriptions.list();
  }

  @Post('subscriptions/:id/trial')
  @HttpCode(200)
  trial(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExtendTrialDto,
    @CurrentUser() user: AuthUser,
  ): Promise<VendorSubscriptionRow> {
    return this.subscriptions.extendTrial(id, dto.until, user);
  }

  @Post('subscriptions/:id/invoices')
  invoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VendorInvoiceDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InvoiceView> {
    return this.subscriptions.vendorInvoice(id, dto, user);
  }

  @Get('invoices')
  invoices(@Query('subscription') subscription?: string): Promise<InvoiceView[]> {
    const id = subscription && /^[0-9a-f-]{36}$/i.test(subscription) ? subscription : undefined;
    return this.subscriptions.vendorInvoices(id);
  }

  @Post('invoices/:id/paid')
  @HttpCode(200)
  paid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPaidDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InvoiceView> {
    return this.subscriptions.markPaid(id, dto.paidAt, user);
  }

  @Post('invoices/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<InvoiceView> {
    return this.subscriptions.cancel(id, user);
  }
}

/** BANK_TICK=external: Cloud Scheduler calls it at 9:00 and 17:00 on working days with the header X-Bank-Token. */
@ApiTags('billing')
@Controller('internal/bank')
export class BankTickController {
  private readonly env = loadEnv();

  constructor(private readonly bank: BankService) {}

  @Public()
  @Post('tick')
  @HttpCode(200)
  async tick(@Headers('x-bank-token') token: string | undefined) {
    if (this.env.bankTick !== 'external') throw new NotFoundException();
    const want = Buffer.from(this.env.bankTickToken);
    const got = Buffer.from(token ?? '');
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new UnauthorizedException();
    return (await this.bank.tick()) ?? { skipped: true };
  }
}
