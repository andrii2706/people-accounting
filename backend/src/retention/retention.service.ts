import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, LessThan, Not } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { todayIso } from '../common/utils/dates.utils.js';
import { loadEnv } from '../config/env.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { EmployeeEducation } from '../employees/entities/employee-education.entity.js';
import { EmployeeFieldHistory } from '../employees/entities/employee-field-history.entity.js';
import { EmployeePosition } from '../employees/entities/employee-position.entity.js';
import { EmployeeVersion } from '../employees/entities/employee-version.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { FamilyMember } from '../employees/entities/family-member.entity.js';
import { MilitaryDocument } from '../employees/entities/military-document.entity.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import type { EmployeeFilesRemover, RetentionResult } from '../shared/interfaces/retention.interface.js';
import {
  EMPLOYEE_AUDIT_ENTITY,
  RETENTION_AUDIT_ENTITY,
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_PER_RUN,
} from './retention.constants.js';
import { anonymisedCard, diffHasValues, diffWithoutValues, retentionCutoff } from './utils/retention.utils.js';

/** The provider of the copies of the military registration documents (the card module), when it is there. */
export const EMPLOYEE_FILES_REMOVER = Symbol('EMPLOYEE_FILES_REMOVER');

/** The lists of a card that are personal data as a whole: their rows are deleted. */
const PERSONAL_LISTS = [
  MilitaryDocument,
  EmployeeEducation,
  EmployeePosition,
  FamilyMember,
  EmployeeFieldHistory,
  EmployeeVersion,
] as const;

/**
 * The retention term of personal data (RETENTION_DISMISSED_YEARS, off by default): the daily job anonymises the cards
 * of those dismissed more than N full years ago.
 *
 * Removed: every personal column of the card (and the blind index of the RNOKPP), its military documents,
 * educations, positions, family, the history of fields, the versions, the changes never put in a letter, the values
 * in its audit entries and the copies of its documents. Kept: the id, the legal entity, the gender and the hire /
 * dismissal dates (statistics), and everything sent to the TCK — the letters, their frozen documents, the change
 * notices and the changes they were made from (archive documents with their own terms).
 *
 * One transaction per card, so a failure leaves that card whole and the next run tries it again; a run never throws.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    @Optional() @Inject(EMPLOYEE_FILES_REMOVER) private readonly files?: EmployeeFilesRemover,
  ) {}

  async run(today: IsoDate = todayIso(), years = loadEnv().retentionDismissedYears): Promise<RetentionResult> {
    const result: RetentionResult = { enabled: years > 0, years, dismissedBefore: null, anonymised: 0, failed: 0 };
    if (!result.enabled) return result;
    try {
      const cutoff = retentionCutoff(today, years);
      result.dismissedBefore = cutoff;
      const failed = new Set<string>();
      // bounded by the cards tried, not by the progress: a card failing again and again cannot hold the job
      let tried = 0;
      while (tried < RETENTION_MAX_PER_RUN) {
        const due = (await this.due(cutoff, failed)).filter((id) => !failed.has(id));
        if (!due.length) break;
        for (const id of due) {
          tried++;
          if (await this.anonymiseOne(id, cutoff)) result.anonymised++;
          else failed.add(id);
        }
      }
      result.failed = failed.size;
      if (result.anonymised) {
        await this.audit.log(RETENTION_AUDIT_ENTITY, null, 'ANONYMISE', { anonymised: [null, result.anonymised] });
      }
      this.logger.log(`Retention: ${result.anonymised} card(s) anonymised, ${result.failed} failed`);
    } catch (err) {
      this.logger.error('Retention run failed', err as Error);
    }
    return result;
  }

  /** The next cards past the term, oldest dismissal first; the failed ones of this run are skipped. */
  private async due(cutoff: IsoDate, failed: Set<string>): Promise<string[]> {
    const rows = await this.dataSource.getRepository(Employee).find({
      where: {
        dismissalDate: LessThan(cutoff),
        anonymisedAt: IsNull(),
        ...(failed.size ? { id: Not(In([...failed])) } : {}),
      },
      select: { id: true },
      order: { dismissalDate: 'ASC', id: 'ASC' },
      take: RETENTION_BATCH_SIZE,
      loadEagerRelations: false,
    });
    return rows.map((r) => r.id);
  }

  /** True when the card was anonymised; a failure is logged by the id only. */
  private async anonymiseOne(id: string, cutoff: IsoDate): Promise<boolean> {
    try {
      // the files first: if they cannot be removed, the card stays whole and is tried again tomorrow
      await this.files?.removeAllForEmployee(id);
      await this.dataSource.transaction(async (m) => {
        for (const list of PERSONAL_LISTS) await m.getRepository(list).delete({ employeeId: id });
        // a change put in a letter belongs to that letter (sent to the TCK) — only the unsent ones go
        await m.getRepository(EmployeeChange).delete({ employeeId: id, letterId: IsNull() });
        await this.clearAuditValues(m, id);
        await m
          .getRepository(Employee)
          .update(
            { id, anonymisedAt: IsNull(), dismissalDate: LessThan(cutoff) },
            { ...anonymisedCard(), anonymisedAt: new Date() },
          );
      });
      return true;
    } catch (err) {
      this.logger.error(`Retention: card ${id} not anonymised`, err as Error);
      return false;
    }
  }

  /** The audit entries of the card keep who, when, what and which fields — the old and new values go. */
  private async clearAuditValues(m: EntityManager, employeeId: string) {
    const repo = m.getRepository(AuditLog);
    const entries = await repo.find({
      where: { entity: EMPLOYEE_AUDIT_ENTITY, entityId: employeeId, action: Not('VIEW') },
    });
    const touched = entries.filter((e) => diffHasValues(e.diff));
    for (const e of touched) e.diff = diffWithoutValues(e.diff);
    if (touched.length) await repo.save(touched);
  }
}
