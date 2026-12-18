import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { KepLevel } from '../shared/interfaces/kep.interface.js';
import type { ServiceContractStatus } from '../shared/interfaces/subscription.interface.js';

/**
 * A bilateral service contract with a legal entity, instead of the public offer: the vendor uploads the PDF as
 * signed by both parties, and the detached KEP signatures of the customer's head and of the vendor. The PDF and the
 * signatures live in the storage (write-once); SIGNED — both signatures are checked against these bytes.
 */
@Entity('service_contracts')
@Index(['legalEntityId', 'number'], { unique: true })
export class ServiceContract {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => LegalEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'legalEntityId' })
  legalEntity: Relation<LegalEntity>;

  @Column({ type: 'uuid' })
  legalEntityId: string;

  /** The number of the contract as written in it, e.g. «12/2026». */
  @Column({ type: 'varchar', length: 50 })
  number: string;

  /** The date of the contract (YYYY-MM-DD). */
  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: ServiceContractStatus;

  /** The PDF in the storage (`contracts/<entity>/<id>.pdf`) — the bytes both parties signed. */
  @Column({ type: 'varchar', length: 300 })
  documentKey: string;

  @Column({ type: 'varchar', length: 64 })
  documentSha256: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  customerSignatureKey: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  vendorSignatureKey: string | null;

  @Column({ type: 'varchar', length: 300, default: '' })
  customerSignerName: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  customerSignerIssuer: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  customerKepLevel: KepLevel | null;

  @Column({ type: 'varchar', length: 300, default: '' })
  vendorSignerName: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  vendorSignerIssuer: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  vendorKepLevel: KepLevel | null;

  /** The vendor (or the administrator) who uploaded the contract. */
  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  /** When the second signature was accepted. */
  @Column({ type: 'timestamptz', nullable: true })
  signedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
