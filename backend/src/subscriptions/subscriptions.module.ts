import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LegalEntitiesModule } from '../legal-entities/legal-entities.module.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { SignupRequest } from '../signup/signup-request.entity.js';
import { ServiceContract } from './service-contract.entity.js';
import { HeadSignerService } from './head-signer.service.js';
import { ServiceContractService } from './service-contract.service.js';
import { User } from '../users/user.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { Invoice } from './invoice.entity.js';
import { OfferGateService } from './offer-gate.service.js';
import { OfferSignature } from './offer-signature.entity.js';
import { ContractMailOutbox } from './contract-mail-outbox.entity.js';
import { ContractMailService } from './contract-mail.service.js';
import { OfferService } from './offer.service.js';
import { Subscription } from './subscription.entity.js';
import { SubscriptionGateService } from './subscription-gate.service.js';
import { SubscriptionsController, TermsController } from './subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions.service.js';
import { BankTickController, VendorBillingController } from './vendor-billing.controller.js';
import { BankService } from './bank/bank.service.js';
import { BankSyncRun } from './bank-sync-run.entity.js';
import { BankTransaction } from './bank-transaction.entity.js';

/** Global: the AuthGuard asks the gate on every request. */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Subscription,
      Invoice,
      BillingSettings,
      LegalEntity,
      User,
      OfferSignature,
      ContractMailOutbox,
      SignupRequest,
      ServiceContract,
      BankTransaction,
      BankSyncRun,
    ]),
    LegalEntitiesModule,
  ],
  providers: [
    SubscriptionsService,
    SubscriptionGateService,
    OfferGateService,
    OfferService,
    BankService,
    ContractMailService,
    HeadSignerService,
    ServiceContractService,
  ],
  controllers: [TermsController, SubscriptionsController, VendorBillingController, BankTickController],
  exports: [SubscriptionGateService, SubscriptionsService, OfferGateService, ContractMailService],
})
export class SubscriptionsModule {}
