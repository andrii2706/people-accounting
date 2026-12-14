import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  type Relation,
  UpdateDateColumn,
  type ValueTransformer,
} from 'typeorm';
import { encrypted } from '../../common/crypto/field-encryption.js';
import { Tck } from '../../dictionaries/tck.entity.js';
import { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import type { VtoContact, VtoContainers, VtoRepairRow } from '../../shared/interfaces/vto.interface.js';

/**
 * The heads to be notified carry their own addresses and phones: the list is kept as one value encrypted by the same
 * transformer as the fields of the employee card (AES-256-GCM, DATA_ENCRYPTION_KEY).
 */
const encryptedContacts: ValueTransformer = {
  to: (value: VtoContact[] | null | undefined) =>
    value === undefined ? value : encrypted.to(value?.length ? JSON.stringify(value) : ''),
  from: (stored: string | null | undefined) => {
    const plain = encrypted.from(stored) as string | null | undefined;
    return plain ? (JSON.parse(plain) as VtoContact[]) : [];
  },
};

/** The settings of the statement of the military transport duty of one legal entity («Реквізити відомості»). */
@Entity('vto_settings')
export class VtoSettings {
  @PrimaryColumn({ type: 'uuid' })
  legalEntityId: string;

  @OneToOne(() => LegalEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'legalEntityId' })
  legalEntity: Relation<LegalEntity>;

  /** The TCK the statement is addressed to; null — the main TCK of the legal entity is offered. */
  @ManyToOne(() => Tck, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'tckId' })
  tck: Relation<Tck> | null;

  @Column({ type: 'uuid', nullable: true })
  tckId: string | null;

  @Column({ type: 'varchar', length: 300, default: '' })
  ownershipForm: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  garageLocation: string;

  @Column({ type: 'text', default: '', transformer: encryptedContacts })
  contacts: VtoContact[];

  @Column({ type: 'varchar', length: 20, default: '' })
  alertPhone: string;

  @Column({ type: 'jsonb', nullable: true })
  containers: VtoContainers | null;

  @Column({ type: 'jsonb', default: [] })
  repairs: VtoRepairRow[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
