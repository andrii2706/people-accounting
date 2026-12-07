import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { encrypted } from '../../common/crypto/field-encryption.js';
import type { HrFetchRequestStatus } from '../../shared/interfaces/hr-sync.interface.js';

/**
 * A request to take the data of 1C once more: the data are taken once per legal entity, every repeat needs
 * the approval of its director. An approval permits exactly one fetch (USED after it) and expires after
 * HR_FETCH_APPROVAL_DAYS days. The reason and the comment are free text — stored encrypted.
 */
@Entity('hr_sync_fetch_requests')
@Index(['legalEntityId', 'requestedAt'])
export class HrSyncFetchRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  legalEntityId: string;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status: HrFetchRequestStatus;

  @Column({ type: 'text', transformer: encrypted })
  reason: string;

  @Column({ type: 'uuid' })
  requestedById: string;

  @Column({ type: 'varchar', length: 200, default: '' })
  requestedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  requestedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @Column({ type: 'varchar', length: 200, default: '' })
  decidedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'text', transformer: encrypted, default: '' })
  decisionComment: string;

  /** APPROVED: the fetch must be done before this moment. */
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;
}
