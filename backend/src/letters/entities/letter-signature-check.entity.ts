import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { LetterSignature } from './letter-signature.entity.js';
import type { KepLevel, KepOcspStatus, KepReason, KepStatus } from '../../shared/interfaces/kep.interface.js';

/**
 * A full KEP check (jkurwa: the chain to a qualified provider, OCSP) of a letter signature — at the upload and at
 * every «Перевірити ще раз». The signature itself is immutable, so each check is a new row; the latest one counts.
 * Append-only as the signatures are.
 */
@Entity('letter_signature_checks')
@Index('IDX_letter_signature_checks_signature', ['signatureId', 'checkedAt'])
export class LetterSignatureCheck {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  signatureId: string;

  @ManyToOne(() => LetterSignature, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'signatureId' })
  signature: Relation<LetterSignature>;

  @Index('IDX_letter_signature_checks_letter')
  @Column({ type: 'uuid' })
  letterId: string;

  @Column({ type: 'varchar', length: 20 })
  status: KepStatus;

  /** QUALIFIED — jkurwa; null — nothing beyond the structure was checked. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  level: KepLevel | null;

  /** Why the status is not VALID (a code; the text is in LETTER_KEP_NOTES). */
  @Column({ type: 'varchar', length: 40, nullable: true })
  reason: KepReason | null;

  /** The signer as the qualified provider certified him ('' — the chain was not built). */
  @Column({ type: 'varchar', length: 300, default: '' })
  signerName: string;

  /** The qualified trust service provider that issued the certificate. */
  @Column({ type: 'varchar', length: 300, default: '' })
  provider: string;

  @Column({ type: 'varchar', length: 100, default: '' })
  certificateSerial: string;

  /** The chain to a qualified provider: true — built, false — refused, null — not checked. */
  @Column({ type: 'boolean', nullable: true })
  chainOk: boolean | null;

  /** null — the status was not asked (the chain failed or the check is not possible here). */
  @Column({ type: 'varchar', length: 20, nullable: true })
  ocspStatus: KepOcspStatus | null;

  /** When the provider vouched for the status. */
  @Column({ type: 'timestamptz', nullable: true })
  ocspAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  checkedById: string | null;

  @Column({ type: 'timestamptz' })
  checkedAt: Date;
}
