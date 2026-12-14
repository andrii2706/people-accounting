import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { todayIso } from '../../common/utils/dates.utils.js';
import { buildRulesSheet } from '../../documents/employee-rules.builder.js';
import { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { RulesAcknowledgeResult } from '../../shared/interfaces/employee-rules.interface.js';
import type { UpdateEmployeeDto } from '../employees.dto.js';
import { EmployeesService } from '../employees.service.js';
import { Employee } from '../entities/employee.entity.js';
import { RULES_NOTHING_TO_SIGN, RULES_ONE_ENTITY } from './employee-rules.constants.js';
import { needsRulesAcknowledgement, rulesSheetRows } from './utils/employee-rules.utils.js';

/**
 * The rules of military registration (Annex 2, п. 34): the day each employee signed them. The mark goes through the
 * card itself (EmployeesService.update) — so it is in the journal, the history and the versions as any field, and
 * like «Водій» it never queues a notice to the TCK.
 */
@Injectable()
export class EmployeeRulesService {
  constructor(
    @InjectRepository(Employee) private readonly repo: Repository<Employee>,
    private readonly employees: EmployeesService,
    private readonly legalEntities: LegalEntitiesService,
  ) {}

  /** The chosen employees (already checked to be of the scope) signed on `date`; the same date again changes nothing. */
  async acknowledge(ids: string[], date: IsoDate, user: AuthUser): Promise<RulesAcknowledgeResult> {
    const unique = [...new Set(ids)];
    const cards = await this.repo.find({ where: { id: In(unique) }, select: { id: true, rulesAcknowledgedAt: true } });
    let updated = 0;
    for (const card of cards) {
      if (card.rulesAcknowledgedAt === date) continue;
      await this.employees.update(card.id, { rulesAcknowledgedAt: date } as UpdateEmployeeDto, user);
      updated++;
    }
    return { updated, unchanged: cards.length - updated };
  }

  /**
   * The sheet «№ | ПІБ | Дата ознайомлення | Підпис»: the chosen employees (of one legal entity), or — without a
   * choice — everyone of the legal entity on the registration who has not signed yet.
   */
  async sheet(legalEntityId: string | null, ids: string[] | null, date: IsoDate = todayIso()): Promise<Buffer> {
    const people = ids?.length
      ? await this.repo.find({ where: { id: In([...new Set(ids)]) } })
      : legalEntityId
        ? (await this.repo.find({ where: { legalEntityId }, relations: { militaryDocuments: true } })).filter((e) =>
            needsRulesAcknowledgement(e, date),
          )
        : [];
    if (!people.length) throw new BadRequestException(RULES_NOTHING_TO_SIGN);
    const entities = new Set(people.map((e) => e.legalEntityId));
    if (entities.size > 1) throw new BadRequestException(RULES_ONE_ENTITY);
    const org = await this.legalEntities.requisites([...entities][0] ?? legalEntityId);
    return buildRulesSheet({ org, date, rows: rulesSheetRows(people) });
  }
}
