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
import { OutgoingLetter } from './outgoing-letter.entity.js';

/**
 * Proof that a letter was handed over to the TCK: a scan of the copy with the TCK stamp and incoming number,
 * the Ukrposhta receipt with the inventory (form 107), the delivery notice, a screenshot of the sent e-mail.
 * The file itself is write-once in the storage; removing the record is written to the audit journal.
 */
@Entity('letter_proofs')
@Index(['letterId', 'sha256'], { unique: true })
export class LetterProof {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  letterId: string;

  @ManyToOne(() => OutgoingLetter, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'letterId' })
  letter: Relation<OutgoingLetter>;

  /** Storage key of the file. */
  @Column({ type: 'varchar', length: 500 })
  fileKey: string;

  @Column({ type: 'varchar', length: 200 })
  fileName: string;

  @Column({ type: 'varchar', length: 50 })
  mime: string;

  @Column({ type: 'int' })
  size: number;

  /** SHA-256 of the file: integrity on download and protection against duplicates. */
  @Column({ type: 'varchar', length: 64 })
  sha256: string;

  @Column({ type: 'uuid', nullable: true })
  uploadedById: string | null;

  @Column({ type: 'varchar', length: 300, default: '' })
  uploadedByName: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
