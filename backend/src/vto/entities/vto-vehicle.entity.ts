import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { encrypted } from '../../common/crypto/field-encryption.js';
import { decimalColumn } from '../../common/utils/column.utils.js';
import { Employee } from '../../employees/entities/employee.entity.js';
import { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import type { VtoDisposalBasis } from '../../shared/interfaces/vto.interface.js';

/**
 * A vehicle or a piece of machinery of a legal entity, trailers included (section 5 of the statement of the military
 * transport duty). Taken off the books (sold, written off) — `disposedAt`; it stays for the statements of earlier dates.
 */
@Entity('vto_vehicles')
@Index('IDX_vto_vehicles_entity', ['legalEntityId'])
export class VtoVehicle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => LegalEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'legalEntityId' })
  legalEntity: Relation<LegalEntity>;

  @Column({ type: 'uuid' })
  legalEntityId: string;

  /** «Легковий автомобіль», «Вантажний автомобіль», «Автобус», «Причіп», «Трактор»… */
  @Column({ type: 'varchar', length: 100, default: '' })
  type: string;

  @Column({ type: 'varchar', length: 200, default: '' })
  brand: string;

  /**
   * Upper case, no spaces; unique within the legal entity among the vehicles not taken off the books
   * (the partial index UQ_vto_vehicles_plate, see the migration VtoTransport).
   */
  @Column({ type: 'varchar', length: 20, default: '' })
  plateNumber: string;

  @Column({ type: 'varchar', length: 200, default: '' })
  technicalCondition: string;

  @Column({ type: 'int', nullable: true })
  manufactureYear: number | null;

  /** Residual (balance) value, thousand UAH. */
  @Column({ type: 'numeric', precision: 14, scale: 3, nullable: true, transformer: decimalColumn })
  residualValue: number | null;

  @Column({ type: 'date', nullable: true })
  acquiredAt: string | null;

  @Column({ type: 'date', nullable: true })
  disposedAt: string | null;

  /** Sold, written off, handed over — for the notice to the TCK (p. 15 of the Regulation); null — not said. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  disposalBasis: VtoDisposalBasis | null;

  /** The new owner (name, code); may name a person, so it is encrypted like the fields of the employee card. */
  @Column({ type: 'text', default: '', transformer: encrypted })
  disposedTo: string;

  /** The employee working on it; the card going away leaves the vehicle without one. */
  @ManyToOne(() => Employee, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'driverEmployeeId' })
  driver: Relation<Employee> | null;

  @Index('IDX_vto_vehicles_driver')
  @Column({ type: 'uuid', nullable: true })
  driverEmployeeId: string | null;

  @Column({ type: 'varchar', length: 1000, default: '' })
  notes: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
