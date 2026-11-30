import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { BankTxStatus } from '../shared/interfaces/subscription.interface.js';
import { decimalColumn } from '../common/utils/column.utils.js';

/**
 * One payment to the account of the seller, read from the bank (or a statement file) — kept once whatever how often
 * it is read again. MATCHED — paid an invoice; UNMATCHED — waits for the vendor; IGNORED — not for this module.
 */
@Entity('bank_transactions')
@Index(['status', 'bookedOn'])
export class BankTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  fingerprint: string;

  @Column({ type: 'date' })
  bookedOn: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalColumn })
  amount: number;

  @Column({ type: 'varchar', length: 300, default: '' })
  payerName: string;

  @Column({ type: 'varchar', length: 12, default: '' })
  payerCode: string;

  @Column({ type: 'varchar', length: 34, default: '' })
  payerIban: string;

  @Column({ type: 'varchar', length: 1000, default: '' })
  purpose: string;

  @Column({ type: 'varchar', length: 60, default: '' })
  docNumber: string;

  /** api — the bank itself; file — a statement the vendor uploaded. */
  @Column({ type: 'varchar', length: 10 })
  source: 'api' | 'file';

  @Column({ type: 'varchar', length: 12 })
  status: BankTxStatus;

  @Column({ type: 'uuid', nullable: true })
  invoiceId: string | null;

  @Column({ type: 'uuid', nullable: true })
  legalEntityId: string | null;

  /** Why it was not recognised, an overpayment, how it was tied by hand. */
  @Column({ type: 'varchar', length: 300, default: '' })
  note: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
