import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  type ValueTransformer,
} from 'typeorm';
import { decryptField, encryptField } from '../../common/crypto/field-encryption.js';
import type { EmployeeSnapshot, VersionSource } from '../../shared/interfaces/employee-version.interface.js';
import { withSnapshotDefaults } from '../versions/utils/snapshot-defaults.utils.js';
import { Employee } from './employee.entity.js';

/** The whole snapshot is personal data: kept as one encrypted value (AES-256-GCM), like the fields of the card. */
const encryptedJson: ValueTransformer = {
  to: (value: EmployeeSnapshot | null | undefined) => (value ? encryptField(JSON.stringify(value)) : value),
  from: (stored: string | null | undefined) =>
    stored ? withSnapshotDefaults(JSON.parse(decryptField(stored) as string) as EmployeeSnapshot) : stored,
};

/**
 * A full copy of an employee card as it was saved: every save (by hand, an import, a restore) adds one, nothing is
 * ever changed or removed. «Дані станом на дату» and «Повернути попередні дані» read from here.
 */
@Entity('employee_versions')
@Index('UQ_employee_versions_number', ['employeeId', 'number'], { unique: true })
@Index('IDX_employee_versions_effective', ['employeeId', 'effectiveDate'])
export class EmployeeVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employeeId' })
  employee: Relation<Employee>;

  @Column({ type: 'uuid' })
  employeeId: string;

  /** 1, 2, 3 … within the employee. */
  @Column({ type: 'int' })
  number: number;

  /** BASELINE | CREATE | IMPORT | UPDATE | DISMISS | RESTORE */
  @Column({ type: 'varchar', length: 20 })
  source: VersionSource;

  /** The day the data of this version took effect (never later than the day it was saved). */
  @Column({ type: 'date' })
  effectiveDate: string;

  /** Grounds of the change, when given (the order, the statement). */
  @Column({ type: 'text', default: '' })
  basis: string;

  /** Why the earlier data was restored (RESTORE only). */
  @Column({ type: 'text', default: '' })
  reason: string;

  /** The version the data was restored from (RESTORE only). */
  @Column({ type: 'uuid', nullable: true })
  restoredFromId: string | null;

  /** The entry of «Історія змін» written by the same save. */
  @Index('IDX_employee_versions_audit')
  @Column({ type: 'uuid', nullable: true })
  auditLogId: string | null;

  @Column({ type: 'text', transformer: encryptedJson })
  data: EmployeeSnapshot;

  /** Keys of the fields that differ from the previous version — no values. */
  @Column({ type: 'jsonb', default: [] })
  changedFields: string[];

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ type: 'varchar', length: 200, default: '' })
  createdByName: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
