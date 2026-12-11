import { describe, expect, it } from 'vitest';
import { getMetadataArgsStorage, type ValueTransformer } from 'typeorm';
import { EmployeeVersion } from '../../entities/employee-version.entity.js';
import type { EmployeeSnapshot } from '../../../shared/interfaces/employee-version.interface.js';
import { person } from '../../../../test/fixtures.js';
import type { Employee } from '../../entities/employee.entity.js';
import {
  changedFields,
  employeeFromSnapshot,
  pickAsOf,
  pickFields,
  restorePayload,
  sameSnapshot,
  snapshotOf,
  snapshotText,
  versionChanges,
  versionSections,
} from './employee-version.utils.js';

const card = (over: Record<string, unknown> = {}) =>
  ({ id: 'e1', ...person({ passportType: 'ID_CARD', ...over }) }) as unknown as Employee;
const format = { names: new Map([['t1', 'Шевченківський РТЦК та СП']]) };

describe('snapshotOf', () => {
  it('знімок картки: поля, списки без службових id, назва ТЦК на той день', () => {
    const s = snapshotOf(
      card({
        tckId: 't1',
        tck: { id: 't1', name: 'Шевченківський РТЦК та СП' },
        militaryDocuments: [
          { id: 'd2', employeeId: 'e1', sortOrder: 1, type: 'Тимчасове посвідчення', series: 'ББ', number: '2' },
          { id: 'd1', employeeId: 'e1', sortOrder: 0, type: 'Військовий квиток', series: 'АА', number: '1' },
        ],
        familyMembers: [
          {
            id: 'f1',
            relation: 'SON',
            lastName: 'Вигаданий',
            firstName: 'Іван',
            middleName: '',
            birthDate: '2015-05-05',
          },
        ],
      }),
    );
    expect(s.lastName).toBe('Вигаданий');
    expect(s.tckName).toBe('Шевченківський РТЦК та СП');
    expect(s.militaryDocuments.map((d) => d.series)).toEqual(['АА', 'ББ']);
    expect(s.militaryDocuments[0]).not.toHaveProperty('id');
    expect(s.familyMembers[0]).toEqual({
      relation: 'SON',
      lastName: 'Вигаданий',
      firstName: 'Іван',
      middleName: '',
      birthDate: '2015-05-05',
    });
    expect(s).not.toHaveProperty('id');
    expect(s).not.toHaveProperty('rnokppHash');
  });
});

describe('changedFields', () => {
  it('однакові картки — різниці немає; порядок документів зі sortOrder не має значення для id', () => {
    expect(sameSnapshot(snapshotOf(card()), snapshotOf(card()))).toBe(true);
  });

  it('змінені поля — у порядку картки', () => {
    const a = snapshotOf(card());
    const b = snapshotOf(card({ phone: '+380501112233', lastName: 'Тестовий', notes: 'примітка' }));
    expect(changedFields(a, b)).toEqual(['lastName', 'phone', 'notes']);
  });

  it('дзеркала списку (посада, підрозділ…) не окремі поля, коли є список посад', () => {
    const a = snapshotOf(card({ positions: [{ position: 'Інженер', department: 'Відділ А', since: '2020-01-01' }] }));
    const b = snapshotOf(
      card({
        position: 'Майстер',
        department: 'Цех',
        positions: [
          { position: 'Інженер', department: 'Відділ А', since: '2020-01-01' },
          { position: 'Майстер', department: 'Цех', since: '2026-10-01' },
        ],
      }),
    );
    expect(changedFields(a, b)).toEqual(['positions']);
  });

  it('без списку посад посада порівнюється сама', () => {
    expect(changedFields(snapshotOf(card()), snapshotOf(card({ position: 'Майстер' })))).toEqual(['position']);
  });

  it('перейменований у довіднику ТЦК — не зміна картки', () => {
    const a = snapshotOf(card({ tckId: 't1', tck: { id: 't1', name: 'Стара назва' } }));
    const b = snapshotOf(card({ tckId: 't1', tck: { id: 't1', name: 'Нова назва' } }));
    expect(changedFields(a, b)).toEqual([]);
  });
});

describe('позначка «Водій» у версіях', () => {
  it('є у знімку; версія, збережена до появи поля, читається як «ні» і не відрізняється від такої ж картки', () => {
    expect(snapshotOf(card({ isDriver: true })).isDriver).toBe(true);
    const transformer = getMetadataArgsStorage().columns.find(
      (c) => c.target === EmployeeVersion && c.propertyName === 'data',
    )?.options.transformer as ValueTransformer;
    const { isDriver: _gone, ...older } = snapshotOf(card());
    const read = transformer.from(JSON.stringify(older)) as EmployeeSnapshot;
    expect(read.isDriver).toBe(false);
    expect(changedFields(read, snapshotOf(card()))).toEqual([]);
    expect(changedFields(read, snapshotOf(card({ isDriver: true })))).toEqual(['isDriver']);
  });

  it('картка на минулу дату з версії без поля — позначка «Водій» з живої картки; з версії з полем — з версії', () => {
    const transformer = getMetadataArgsStorage().columns.find(
      (c) => c.target === EmployeeVersion && c.propertyName === 'data',
    )?.options.transformer as ValueTransformer;
    const live = card({ isDriver: true, lastName: 'Теперішній' });
    const { isDriver: _gone, ...older } = snapshotOf(card({ lastName: 'Колишній' }));
    const legacy = transformer.from(JSON.stringify(older)) as EmployeeSnapshot;
    const asOf = employeeFromSnapshot(live, legacy);
    expect(asOf.isDriver).toBe(true);
    // the other fields still come from the version
    expect(asOf.lastName).toBe('Колишній');
    // the history still reads the old version as «ні»
    expect(legacy.isDriver).toBe(false);

    const recorded = transformer.from(JSON.stringify(snapshotOf(card({ isDriver: false })))) as EmployeeSnapshot;
    expect(employeeFromSnapshot(live, recorded).isDriver).toBe(false);
  });
});

describe('snapshotText', () => {
  it('значення як їх читає людина: дати, так/ні, ТЦК за назвою з версії, списки — по рядку', () => {
    const s = snapshotOf(
      card({
        tckId: 't-removed',
        tck: { id: 't-removed', name: 'Уявний РТЦК та СП' },
        reserved: true,
        positions: [
          {
            position: 'Інженер',
            department: 'Відділ А',
            since: '2020-01-01',
            orderNumber: '5-к',
            orderDate: '2019-12-30',
          },
          { position: 'Майстер', department: '', since: '2026-10-01' },
        ],
        familyMembers: [
          { relation: 'WIFE', lastName: 'Вигадана', firstName: 'Ольга', middleName: '', birthDate: null },
        ],
      }),
    );
    expect(snapshotText('birthDate', s, format)).toBe('01.01.1990');
    expect(snapshotText('reserved', s, format)).toBe('так');
    expect(snapshotText('tckId', s, format)).toBe('Уявний РТЦК та СП');
    expect(snapshotText('phone', s, format)).toBe('');
    expect(snapshotText('positions', s, format)).toBe(
      'Інженер, Відділ А, з 01.01.2020, наказ № 5-к від 30.12.2019\nМайстер, з 01.10.2026',
    );
    expect(snapshotText('familyMembers', s, format)).toBe('дружина — Вигадана Ольга');
  });
});

describe('versionSections / versionChanges', () => {
  it('картка версії поруч із поточною: змінене позначено, порожнє незмінене сховано', () => {
    const version = snapshotOf(card({ registeredAddress: 'м. Тестове, вул. Стара, 5', legalEntityId: 'le1' }));
    const current = snapshotOf(card({ phone: '+380501112233', legalEntityId: 'le2' }));
    const sections = versionSections(version, current, format);
    const rows = sections.flatMap((s) => s.rows);
    const address = rows.find((r) => r.field === 'registeredAddress')!;
    expect(address).toMatchObject({
      label: 'Адреса реєстрації',
      value: 'м. Тестове, вул. Стара, 5',
      current: 'м. Тестове, вул. Уявна, 1',
      changed: true,
      restorable: true,
    });
    // the phone is empty in the version, but it differs — shown
    expect(rows.find((r) => r.field === 'phone')).toMatchObject({ value: '', current: '+380501112233', changed: true });
    // empty and the same — hidden
    expect(rows.find((r) => r.field === 'email')).toBeUndefined();
    // the legal entity differs but is never restored
    expect(rows.find((r) => r.field === 'legalEntityId')).toMatchObject({ changed: true, restorable: false });
    expect(rows.find((r) => r.field === 'legalEntityId')?.lockedReason).toContain('головний адміністратор');
    expect(sections.map((s) => s.title)).toContain('Особисті дані');
  });

  it('«було → стало» між двома версіями', () => {
    const before = snapshotOf(card());
    const after = snapshotOf(card({ lastName: 'Тестовий', deferralUntil: '2027-01-01' }));
    expect(versionChanges(before, after, format)).toEqual([
      { field: 'lastName', label: 'Прізвище', from: 'Вигаданий', to: 'Тестовий' },
      { field: 'deferralUntil', label: 'Відстрочка до', from: '', to: '01.01.2027' },
    ]);
  });
});

describe('pickAsOf', () => {
  const versions = [
    { number: 1, effectiveDate: '2026-10-01' },
    { number: 2, effectiveDate: '2026-11-01' },
    // saved later, but in force since an earlier day
    { number: 3, effectiveDate: '2026-10-20' },
  ];

  it('остання збережена серед тих, що вже діяли на дату', () => {
    expect(pickAsOf(versions, '2026-10-15')).toEqual({ version: versions[0], exact: true });
    expect(pickAsOf(versions, '2026-10-25')).toEqual({ version: versions[2], exact: true });
    expect(pickAsOf(versions, '2026-12-01')).toEqual({ version: versions[2], exact: true });
  });

  it('раніше за першу версію — найдавніша збережена, позначена як неточна', () => {
    expect(pickAsOf(versions, '2026-01-01')).toEqual({ version: versions[0], exact: false });
  });

  it('версій немає — нічого', () => {
    expect(pickAsOf([], '2026-01-01')).toBeNull();
  });
});

describe('restorePayload / pickFields', () => {
  it('поточна картка з обраними полями версії — у формі запиту на збереження', () => {
    const current = snapshotOf(card({ phone: '+380501112233', tckId: 't1', tck: { id: 't1', name: 'ТЦК' } }));
    const version = snapshotOf(card({ lastName: 'Давній', registeredAddress: 'м. Тестове, вул. Стара, 5' }));
    const payload = restorePayload(current, version, ['registeredAddress']);
    expect(payload).toMatchObject({
      lastName: 'Вигаданий',
      phone: '+380501112233',
      registeredAddress: 'м. Тестове, вул. Стара, 5',
    });
    expect(payload).not.toHaveProperty('tckName');
    expect(payload).not.toHaveProperty('legalEntityId');
    expect(pickFields(payload, ['registeredAddress'])).toEqual({ registeredAddress: 'м. Тестове, вул. Стара, 5' });
  });
});

describe('employeeFromSnapshot', () => {
  it('картка, якою вона була: дані з версії, id і юридична особа — живої картки', () => {
    const live = card({ lastName: 'Тестовий', legalEntityId: 'le2', tckId: null, tck: null });
    const old = snapshotOf(
      card({
        legalEntityId: 'le1',
        tckId: 't1',
        tck: { id: 't1', name: 'Шевченківський РТЦК та СП' },
        militaryDocuments: [{ sortOrder: 0, type: 'Військовий квиток', series: 'АА', number: '1' }],
      }),
    );
    const e = employeeFromSnapshot(live, old);
    expect(e).toMatchObject({ id: 'e1', lastName: 'Вигаданий', legalEntityId: 'le2', tckId: 't1' });
    expect(e.tck?.name).toBe('Шевченківський РТЦК та СП');
    expect(e.militaryDocuments[0]).toMatchObject({ series: 'АА', sortOrder: 0 });
    // the live card is not touched
    expect(live.lastName).toBe('Тестовий');
    expect(live.tck).toBeNull();
  });
});
