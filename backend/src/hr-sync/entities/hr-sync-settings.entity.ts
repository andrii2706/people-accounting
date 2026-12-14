import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { encrypted } from '../../common/crypto/field-encryption.js';
import type {
  HrBatchStatus,
  HrMilitaryPolicy,
  HrSyncMode,
  HrSystem,
} from '../../shared/interfaces/hr-sync.interface.js';

/**
 * Where a legal entity takes its employees from (1C ЗУП / BAS) and how. The OData password is encrypted
 * (AES-256-GCM, DATA_ENCRYPTION_KEY); of the push key only its SHA-256 is kept — it is shown once.
 */
@Entity('hr_sync_settings')
export class HrSyncSettings {
  @PrimaryColumn({ type: 'uuid' })
  legalEntityId: string;

  @Column({ type: 'varchar', length: 20, default: 'ZUP' })
  system: HrSystem;

  @Column({ type: 'varchar', length: 10, default: 'PUSH' })
  mode: HrSyncMode;

  /**
   * When the data of 1C were taken (the latest fetch). Set — further fetches are locked: each needs a request
   * approved by the director (HrSyncFetchRequest). Changing the connection never clears it.
   */
  @Column({ type: 'timestamptz', nullable: true })
  fetchedAt: Date | null;

  /** PUSH: the first push of a fetch — the parts of a big company are accepted for HR_PUSH_WINDOW_MS after it. */
  @Column({ type: 'timestamptz', nullable: true })
  firstPushAt: Date | null;

  /** The integration was switched off after a fetch: the connection is wiped, the row stays to keep the lock. */
  @Column({ type: 'boolean', default: false })
  disconnected: boolean;

  @Column({ type: 'varchar', length: 500, default: '' })
  odataUrl: string;

  @Column({ type: 'varchar', length: 100, default: '' })
  odataUser: string;

  @Column({ type: 'text', transformer: encrypted, default: '' })
  odataPassword: string;

  @Column({ type: 'varchar', length: 10, default: '' })
  organizationCode: string;

  @Column({ type: 'boolean', default: true })
  autoApply: boolean;

  @Column({ type: 'varchar', length: 12, default: 'FILL_EMPTY' })
  militaryPolicy: HrMilitaryPolicy;

  @Column({ type: 'boolean', default: false })
  importDismissed: boolean;

  /** SHA-256 (hex) of the secret part of the push key. */
  @Column({ type: 'varchar', length: 64, default: '' })
  tokenHash: string;

  /** The public start of the key («mr1c_3f9a1c2b») — finds the settings without a scan. */
  @Column({ type: 'varchar', length: 20, default: '' })
  tokenPrefix: string;

  @Column({ type: 'timestamptz', nullable: true })
  tokenIssuedAt: Date | null;

  /** The key stops working after this moment; null — until it is revoked. */
  @Column({ type: 'timestamptz', nullable: true })
  tokenExpiresAt: Date | null;

  /** Addresses / networks the key is accepted from, comma-separated; '' — any. */
  @Column({ type: 'varchar', length: 500, default: '' })
  pushAllowedIps: string;

  /** Whose name the deliveries applied at once carry in the journal and the TCK queue. */
  @Column({ type: 'uuid', nullable: true })
  configuredById: string | null;

  @Column({ type: 'varchar', length: 200, default: '' })
  configuredBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastRunAt: Date | null;

  @Column({ type: 'varchar', length: 12, nullable: true })
  lastStatus: HrBatchStatus | null;

  @Column({ type: 'varchar', length: 500, default: '' })
  lastMessage: string;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
