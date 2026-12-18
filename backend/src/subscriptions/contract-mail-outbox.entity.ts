import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { ContractMailKind, ContractMailStatus } from '../shared/interfaces/subscription.interface.js';

/**
 * The letter to the vendor with a signed document (the document + its KEP signature(s)), kept until the SMTP server
 * accepts it: a signed document is never lost silently when the mail is off or fails.
 *
 * One automatic row per document (`kind` + `sourceId`, at the signing or by the backfill); «Надіслати ще раз»
 * adds a row of its own (`requestedById` set), so an earlier SENT stays in the history.
 */
@Entity('contract_mail_outbox')
@Index('UQ_contract_mail_outbox_auto', ['kind', 'sourceId'], { unique: true, where: '"requestedById" IS NULL' })
@Index('IDX_contract_mail_outbox_status', ['status', 'createdAt'])
export class ContractMailOutbox {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 16, default: 'OFFER' })
  kind: ContractMailKind;

  /** The document by kind: the offer signature, the sign-up request or the service contract. */
  @Column({ type: 'uuid' })
  sourceId: string;

  @Column({ type: 'uuid' })
  legalEntityId: string;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status: ContractMailStatus;

  /** Tries the SMTP server answered (accepted or refused); «mail is off» / «no addresses» are not counted. */
  @Column({ type: 'int', default: 0 })
  attempts: number;

  /** The last SMTP error, short: a code and a class of the error — never the document or names. */
  @Column({ type: 'varchar', length: 200, default: '' })
  lastError: string;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  /** The vendor who asked to send it again; null — queued by the signing or by the backfill. */
  @Column({ type: 'uuid', nullable: true })
  requestedById: string | null;

  /** When the alert «не вдалося надіслати» went to SECURITY_ALERT_EMAILS (once). */
  @Column({ type: 'timestamptz', nullable: true })
  alertedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
