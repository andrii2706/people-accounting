import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../test/fake-db.js';
import { person } from '../../test/fixtures.js';
import { AuditService } from '../audit/audit.service.js';
import { blindIndex } from '../common/crypto/field-encryption.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { EmployeeFieldHistory } from '../employees/entities/employee-field-history.entity.js';
import { EmployeeVersion } from '../employees/entities/employee-version.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { FamilyMember } from '../employees/entities/family-member.entity.js';
import { MilitaryDocument } from '../employees/entities/military-document.entity.js';
import { ChangeNotice } from '../letters/entities/change-notice.entity.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import type { EmployeeFilesRemover } from '../shared/interfaces/retention.interface.js';
import { ANONYMISED_LAST_NAME, RETENTION_KEPT_COLUMNS } from './retention.constants.js';
import { RetentionService } from './retention.service.js';
import { anonymisedCard, diffWithoutValues, retentionCutoff } from './utils/retention.utils.js';

const TODAY = '2026-12-14';
const YEARS = 5;

let db: FakeDb;
let files: EmployeeFilesRemover & { removed: string[] };

const employees = () => db.getRepository<Employee>(Employee);
const audit = () => db.getRepository<AuditLog>(AuditLog);
const card = (id: string) => employees().rows.find((e) => e.id === id) as Employee;
/** null — without the files module. */
const service = (remover: EmployeeFilesRemover | null = files) =>
  new RetentionService(db.dataSource as never, new AuditService(audit() as never), remover ?? undefined);

/** A card with the lists that are personal data, the history, a version and an audit entry with values. */
function seedCard(id: string, dismissalDate: string | null) {
  employees().seed({
    ...person({ rnokpp: '1234567890', phone: '+380670000000', militaryDocuments: [], positions: [], educations: [] }),
    id,
    dismissalDate,
    rnokppHash: blindIndex('1234567890'),
    externalId: `1c-${id}`,
  } as never);
  db.getRepository(MilitaryDocument).seed({ employeeId: id, type: 'Військовий квиток', number: 'АА000001' } as never);
  db.getRepository(FamilyMember).seed({
    employeeId: id,
    relation: 'WIFE',
    lastName: 'Вигадана',
    firstName: 'Олена',
  } as never);
  db.getRepository(EmployeeFieldHistory).seed({
    employeeId: id,
    field: 'phone',
    oldValue: '+380670000001',
    newValue: '+380670000000',
    effectiveDate: '2019-01-01',
  } as never);
  db.getRepository(EmployeeVersion).seed({
    employeeId: id,
    number: 1,
    source: 'BASELINE',
    effectiveDate: '2019-01-01',
    data: {} as never,
  } as never);
  audit().seed({
    entity: 'employee',
    entityId: id,
    action: 'UPDATE',
    diff: { lastName: ['Колишній', 'Вигаданий'] },
    userId: 'u-hr',
    userName: 'Кадровик Вигаданий',
  } as never);
}

beforeEach(() => {
  db = new FakeDb();
  files = {
    removed: [],
    async removeAllForEmployee(id: string) {
      this.removed.push(id);
    },
  };
});

describe('строки зберігання: умовні дати', () => {
  it('строк — повні роки від сьогодні; 29 лютого — останній день лютого', () => {
    expect(retentionCutoff(TODAY, 5)).toBe('2021-12-14');
    expect(retentionCutoff('2028-02-29', 1)).toBe('2027-02-28');
  });

  it('знеособлена картка: усе, крім id, юрособи, статі й дат прийняття/звільнення, — до порожнього', () => {
    const patch = anonymisedCard() as Record<string, unknown>;
    for (const kept of RETENTION_KEPT_COLUMNS) expect(patch).not.toHaveProperty(kept);
    expect(patch).toMatchObject({
      lastName: ANONYMISED_LAST_NAME,
      firstName: '',
      rnokpp: '',
      rnokppHash: null,
      birthDate: null,
      passportNumber: '',
      registryNumber: '',
      externalId: '',
      tckId: null,
      notes: '',
    });
  });

  it('у записі журналу лишаються назви полів, значення — ні', () => {
    expect(diffWithoutValues({ lastName: ['А', 'Б'], phone: [null, '+380'] })).toEqual({
      lastName: [null, null],
      phone: [null, null],
    });
  });
});

describe('RetentionService', () => {
  it('за замовчуванням вимкнено — нічого не змінює', async () => {
    seedCard('old', '2010-01-01');
    const result = await service().run(TODAY);
    expect(result).toEqual({ enabled: false, years: 0, dismissedBefore: null, anonymised: 0, failed: 0 });
    expect(card('old')).toMatchObject({ lastName: 'Вигаданий', anonymisedAt: null });
    expect(db.getRepository(MilitaryDocument).rows).toHaveLength(1);
    expect(audit().rows).toHaveLength(1);
    expect(files.removed).toEqual([]);
  });

  it('знеособлює лише звільнених понад N років тому', async () => {
    seedCard('past', '2021-12-13');
    seedCard('boundary', '2021-12-14');
    seedCard('recent', '2024-06-01');
    seedCard('working', null);
    const result = await service().run(TODAY, YEARS);
    expect(result).toMatchObject({ enabled: true, dismissedBefore: '2021-12-14', anonymised: 1, failed: 0 });
    expect(card('past').anonymisedAt).toBeInstanceOf(Date);
    for (const id of ['boundary', 'recent', 'working']) {
      expect(card(id)).toMatchObject({ lastName: 'Вигаданий', anonymisedAt: null });
    }
    expect(files.removed).toEqual(['past']);
  });

  it('прибирає персональні дані картки і її списки, лишає дані для статистики', async () => {
    seedCard('past', '2015-03-31');
    await service().run(TODAY, YEARS);
    const e = card('past');
    expect(e).toMatchObject({
      id: 'past',
      legalEntityId: 'le1',
      gender: 'M',
      hireDate: '2020-01-01',
      dismissalDate: '2015-03-31',
      lastName: ANONYMISED_LAST_NAME,
      firstName: '',
      middleName: '',
      birthDate: null,
      rnokpp: '',
      rnokppHash: null,
      phone: '',
      registeredAddress: '',
      passportNumber: '',
      position: '',
      externalId: '',
      rankCode: null,
    });
    for (const list of [MilitaryDocument, FamilyMember, EmployeeFieldHistory, EmployeeVersion]) {
      expect(db.getRepository(list).rows.filter((r) => r.employeeId === 'past')).toEqual([]);
    }
    // the audit entry of the card: who and when stay, the values go
    expect(audit().rows.find((a) => a.entityId === 'past')).toMatchObject({
      action: 'UPDATE',
      userName: 'Кадровик Вигаданий',
      diff: { lastName: [null, null] },
    });
  });

  it('один запис журналу з кількістю — без імен та id', async () => {
    seedCard('a', '2015-01-01');
    seedCard('b', '2016-01-01');
    await service().run(TODAY, YEARS);
    const runs = audit().rows.filter((a) => a.entity === 'retention');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ action: 'ANONYMISE', diff: { anonymised: [null, 2] }, userId: null });
    expect(JSON.stringify(runs[0])).not.toMatch(/Вигаданий|"a"|"b"/);
  });

  it('повторний запуск нічого не змінює і не пише журнал', async () => {
    seedCard('past', '2015-01-01');
    await service().run(TODAY, YEARS);
    const at = card('past').anonymisedAt;
    const again = await service().run('2026-12-15', YEARS);
    expect(again).toMatchObject({ anonymised: 0, failed: 0 });
    expect(card('past').anonymisedAt).toBe(at);
    expect(audit().rows.filter((a) => a.entity === 'retention')).toHaveLength(1);
    expect(files.removed).toEqual(['past']);
  });

  it('листи до ТЦК, повідомлення про зміни і зміни в листах не чіпає; незанесені зміни — видаляє', async () => {
    seedCard('past', '2015-01-01');
    const [letter] = db.getRepository(OutgoingLetter).seed({
      employeeId: 'past',
      type: 'CHANGE_NOTICE',
      status: 'SENT',
      params: { name: 'Вигаданий Петро Іванович' },
      documentKey: 'letters/1.docx',
    } as never);
    const [sent] = db.getRepository(EmployeeChange).seed({
      employeeId: 'past',
      type: 'ADDRESS',
      newValue: 'м. Тестове, вул. Уявна, 2',
      effectiveDate: '2014-05-01',
      letterId: letter.id,
    } as never);
    db.getRepository(EmployeeChange).seed({
      employeeId: 'past',
      type: 'PHONE',
      newValue: '+380670000002',
      effectiveDate: '2014-06-01',
    } as never);
    const [notice] = db.getRepository(ChangeNotice).seed({
      letterId: letter.id,
      sequence: 1,
      employeeId: 'past',
      changeId: sent.id,
      employeeName: 'Вигаданий Петро Іванович',
      changeType: 'ADDRESS',
      effectiveDate: '2014-05-01',
      content: '{"address":"м. Тестове, вул. Уявна, 2"}',
    } as never);
    const before = {
      letter: structuredClone({ ...letter }),
      notice: structuredClone({ ...notice }),
      sent: structuredClone({ ...sent }),
    };

    await service().run(TODAY, YEARS);

    expect(db.getRepository(OutgoingLetter).rows).toEqual([expect.objectContaining(before.letter)]);
    expect(db.getRepository(ChangeNotice).rows).toEqual([expect.objectContaining(before.notice)]);
    expect(db.getRepository(EmployeeChange).rows).toEqual([expect.objectContaining(before.sent)]);
  });

  it('збій однієї картки не зупиняє інші і не виходить назовні; наступного дня — ще раз', async () => {
    seedCard('broken', '2015-01-01');
    seedCard('fine', '2016-01-01');
    const flaky: EmployeeFilesRemover = {
      removeAllForEmployee: vi.fn(async (id: string) => {
        if (id === 'broken') throw new Error('storage is down');
      }),
    };
    const result = await service(flaky).run(TODAY, YEARS);
    expect(result).toMatchObject({ anonymised: 1, failed: 1 });
    expect(card('broken')).toMatchObject({ lastName: 'Вигаданий', anonymisedAt: null });
    expect(card('fine').anonymisedAt).toBeInstanceOf(Date);

    const retry = await service().run('2026-12-15', YEARS);
    expect(retry).toMatchObject({ anonymised: 1, failed: 0 });
    expect(card('broken').anonymisedAt).toBeInstanceOf(Date);
  });

  it('без модуля файлів ВОД теж працює', async () => {
    seedCard('past', '2015-01-01');
    expect(await service(null).run(TODAY, YEARS)).toMatchObject({ anonymised: 1 });
    expect(files.removed).toEqual([]);
  });

  it('збій читання бази — результат з нулями, без винятку', async () => {
    const broken = { getRepository: () => ({ find: async () => Promise.reject(new Error('db down')) }) };
    const svc = new RetentionService(broken as never, new AuditService(audit() as never));
    await expect(svc.run(TODAY, YEARS)).resolves.toMatchObject({ enabled: true, anonymised: 0 });
  });
});
