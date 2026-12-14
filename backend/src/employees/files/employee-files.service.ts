import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { decryptFile, encryptFile } from '../../common/crypto/file-encryption.js';
import { todayIso } from '../../common/utils/dates.utils.js';
import { sha256 } from '../../common/utils/hash.utils.js';
import { buildCaseInventory } from '../../documents/case-inventory.builder.js';
import { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import { proofFileName } from '../../letters/utils/letters.utils.js';
import { UploadGuardService } from '../../security/upload-guard.service.js';
import { sniff } from '../../security/utils/file-safety.utils.js';
import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { EmployeeFileView, UploadedEmployeeFile } from '../../shared/interfaces/employee-file.interface.js';
import { StorageService } from '../../storage/storage.service.js';
import { EmployeeFile } from '../entities/employee-file.entity.js';
import { Employee } from '../entities/employee.entity.js';
import {
  EMPLOYEE_FILE_AUDIT_ENTITY,
  EMPLOYEE_FILE_BROKEN,
  EMPLOYEE_FILE_DEFAULT_NAME,
  EMPLOYEE_FILE_DUPLICATE,
  EMPLOYEE_FILE_MAX_BYTES,
  EMPLOYEE_FILE_MIME,
  EMPLOYEE_FILE_NOT_FOUND,
  EMPLOYEE_FILE_PICK,
  EMPLOYEE_FILE_TOO_BIG,
  EMPLOYEE_FILE_TOO_MANY,
  EMPLOYEE_FILES_MAX,
} from './employee-files.constants.js';
import { caseInventoryParts } from './utils/case-inventory.utils.js';

const view = ({ id, kind, filename, mime, size, createdAt }: EmployeeFile): EmployeeFileView => ({
  id,
  kind,
  filename,
  mime,
  size,
  createdAt,
});

/**
 * «Копії військово-облікових документів» of a card (п. 37, 38): PDF / JPEG / PNG up to 5 MB, at most 10 per employee,
 * checked by their content, encrypted by the application in the storage of the letter proofs. The access is the access
 * to the card (the controller checks it); the journal keeps ids only — the name of a file may carry a surname.
 */
@Injectable()
export class EmployeeFilesService {
  private readonly logger = new Logger(EmployeeFilesService.name);

  constructor(
    @InjectRepository(EmployeeFile) private readonly repo: Repository<EmployeeFile>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly storage: StorageService,
    private readonly uploads: UploadGuardService,
    private readonly audit: AuditService,
    private readonly legalEntities: LegalEntitiesService,
  ) {}

  async list(employeeId: string): Promise<EmployeeFileView[]> {
    const rows = await this.repo.find({ where: { employeeId }, order: { createdAt: 'ASC' } });
    return rows.map(view);
  }

  async upload(employeeId: string, file: UploadedEmployeeFile | undefined, user: AuthUser): Promise<EmployeeFileView> {
    if (!file?.buffer?.length) throw new BadRequestException(EMPLOYEE_FILE_PICK);
    if (file.buffer.length > EMPLOYEE_FILE_MAX_BYTES) throw new BadRequestException(EMPLOYEE_FILE_TOO_BIG);
    if (!(await this.employees.existsBy({ id: employeeId }))) throw new NotFoundException('Працівника не знайдено');
    if ((await this.repo.countBy({ employeeId })) >= EMPLOYEE_FILES_MAX) {
      throw new BadRequestException(EMPLOYEE_FILE_TOO_MANY);
    }
    // multer gives the name in latin1
    const decoded = Buffer.from(file.originalname ?? '', 'latin1').toString('utf8');
    const filename = decoded.trim() ? proofFileName(decoded) : EMPLOYEE_FILE_DEFAULT_NAME;
    await this.uploads.assertSafe(file.buffer, filename, 'proof', { user });
    const kind = sniff(file.buffer) as keyof typeof EMPLOYEE_FILE_MIME;
    const mime = EMPLOYEE_FILE_MIME[kind];
    // the guard lets through only these three; a second line in case its rules change
    if (!mime) throw new BadRequestException(EMPLOYEE_FILE_PICK);
    const hash = sha256(file.buffer);
    if (await this.repo.existsBy({ employeeId, sha256: hash })) throw new ConflictException(EMPLOYEE_FILE_DUPLICATE);
    const fileKey = `employees/${employeeId}/vod-${randomUUID()}.enc`;
    await this.storage.put(fileKey, encryptFile(file.buffer));
    const saved = await this.repo.save(
      this.repo.create({
        employeeId,
        kind: 'VOD_COPY',
        fileKey,
        filename,
        mime,
        size: file.buffer.length,
        sha256: hash,
        createdById: user.id,
      }),
    );
    await this.audit.log(EMPLOYEE_FILE_AUDIT_ENTITY, saved.id, 'CREATE', { employeeId: [null, employeeId] }, user);
    return view(saved);
  }

  /** The file as uploaded; decrypted and checked against its hash, so a changed file is never handed out. */
  async download(employeeId: string, fileId: string, user: AuthUser) {
    const row = await this.repo.findOneBy({ id: fileId, employeeId });
    if (!row) throw new NotFoundException(EMPLOYEE_FILE_NOT_FOUND);
    let buffer: Buffer;
    try {
      buffer = decryptFile(await this.storage.get(row.fileKey));
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      throw new ConflictException(EMPLOYEE_FILE_BROKEN);
    }
    if (sha256(buffer) !== row.sha256) throw new ConflictException(EMPLOYEE_FILE_BROKEN);
    await this.audit.log(EMPLOYEE_FILE_AUDIT_ENTITY, row.id, 'EXPORT', { employeeId: [null, employeeId] }, user);
    return { buffer, filename: row.filename, mime: row.mime };
  }

  /** A file removed from the card goes from the storage too (unlike the write-once letter proofs). */
  async remove(employeeId: string, fileId: string, user: AuthUser): Promise<void> {
    const row = await this.repo.findOneBy({ id: fileId, employeeId });
    if (!row) throw new NotFoundException(EMPLOYEE_FILE_NOT_FOUND);
    await this.repo.delete(row.id);
    await this.deleteObjects([row.fileKey]);
    await this.audit.log(EMPLOYEE_FILE_AUDIT_ENTITY, row.id, 'DELETE', { employeeId: [employeeId, null] }, user);
  }

  /** Storage keys of the files of a card — read before the card is deleted (the rows go with it by the cascade). */
  async keysOf(employeeId: string): Promise<string[]> {
    const rows = await this.repo.find({ where: { employeeId }, select: { id: true, fileKey: true } });
    return rows.map((r) => r.fileKey);
  }

  /**
   * Removes the objects from the storage; one that cannot be removed (a retention policy of the bucket, a network
   * error) is logged by its key — ids only — and the rest go on.
   */
  async deleteObjects(keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      try {
        await this.storage.delete(key);
        removed++;
      } catch (err) {
        this.logger.warn(`Employee file not removed from the storage (${key}): ${(err as Error).message}`);
      }
    }
    return removed;
  }

  /**
   * All the files of an employee — the records and the objects in the storage. For the anonymisation after the
   * retention term (and anything else that wipes a card but keeps the row). Returns how many files there were.
   */
  async removeAllForEmployee(employeeId: string): Promise<number> {
    const rows = await this.repo.find({ where: { employeeId }, select: { id: true, fileKey: true } });
    if (!rows.length) return 0;
    await this.repo.delete({ id: In(rows.map((r) => r.id)) });
    await this.deleteObjects(rows.map((r) => r.fileKey));
    return rows.length;
  }

  /** «Опис справи» of one legal entity on the date: the copies with the lists (п. 37) and of the removed (п. 38). */
  async caseInventory(legalEntityId: string, date: IsoDate = todayIso()): Promise<Buffer> {
    const people = await this.employees.find({ where: { legalEntityId }, relations: { militaryDocuments: true } });
    const ids = people.map((e) => e.id);
    const files = ids.length
      ? await this.repo.find({ where: { employeeId: In(ids) }, select: { id: true, employeeId: true } })
      : [];
    const copies = new Map<string, number>();
    for (const f of files) copies.set(f.employeeId, (copies.get(f.employeeId) ?? 0) + 1);
    const [org, responsible] = await Promise.all([
      this.legalEntities.requisites(legalEntityId),
      this.legalEntities.responsible(legalEntityId),
    ]);
    return buildCaseInventory({ org, date, responsible, ...caseInventoryParts(people, copies, date) });
  }
}
