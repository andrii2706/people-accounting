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
import type { EmployeeFileKind } from '../../shared/interfaces/employee-file.interface.js';
import { Employee } from './employee.entity.js';

/**
 * A file of the card: a copy of the military registration document (п. 37, 38 of Procedure No. 1487) — kept with
 * the lists, and in a case of its own once the person is removed from the registration. The file is in the storage,
 * encrypted by the application (AES-256-GCM); the name is personal data too — never in the journal or the logs.
 */
@Entity('employee_files')
@Index(['employeeId', 'sha256'], { unique: true })
export class EmployeeFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employeeId' })
  employee: Relation<Employee>;

  @Column({ type: 'varchar', length: 20, default: 'VOD_COPY' })
  kind: EmployeeFileKind;

  /** Storage key of the encrypted file. */
  @Column({ type: 'varchar', length: 500 })
  fileKey: string;

  @Column({ type: 'varchar', length: 200 })
  filename: string;

  @Column({ type: 'varchar', length: 50 })
  mime: string;

  /** Size of the file as uploaded (not of the encrypted one). */
  @Column({ type: 'int' })
  size: number;

  /** SHA-256 of the file as uploaded: integrity on download and protection against duplicates. */
  @Column({ type: 'varchar', length: 64 })
  sha256: string;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
