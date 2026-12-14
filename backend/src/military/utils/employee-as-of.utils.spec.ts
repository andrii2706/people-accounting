import { describe, expect, it } from 'vitest';
import { person } from '../../../test/fixtures.js';
import type { Employee } from '../../employees/entities/employee.entity.js';
import { positionText } from '../employee-format.js';
import { personalListCells } from '../personal-list.js';
import { employeeAsOf, positionAsOf } from './employee-as-of.utils.js';

/** A fictional card: hired on 01.07.2026, transferred on 01.10.2026, dismissed on 31.12.2026. */
const card = (over: Record<string, unknown> = {}) =>
  person({
    passportType: 'ID_CARD',
    position: 'директор',
    department: '',
    positionSince: '2026-10-01',
    positionOrder: 'наказ № 9к від 28.09.2026 р.',
    hireDate: '2026-07-01',
    hireOrderNumber: '6к',
    hireOrderDate: '2026-06-29',
    dismissalDate: '2026-12-31',
    dismissalOrderNumber: '13к',
    dismissalOrderDate: '2026-12-30',
    positions: [
      { position: 'директор', department: '', since: '2026-10-01', orderNumber: '9к', orderDate: '2026-09-28' },
      {
        position: 'заступник директора',
        department: 'Відділ А',
        since: '2026-07-01',
        orderNumber: '6к',
        orderDate: '2026-06-29',
      },
    ],
    ...over,
  }) as unknown as Employee;

describe('positionAsOf — посада на дату', () => {
  const positions = [{ since: '2026-10-01' }, { since: '2026-07-01' }, { since: null }];
  it('остання з тих, що настали на дату або раніше', () => {
    expect(positionAsOf(positions, '2026-09-30')?.since).toBe('2026-07-01');
    expect(positionAsOf(positions, '2026-10-01')?.since).toBe('2026-10-01');
    expect(positionAsOf(positions, '2026-01-01')?.since).toBeNull();
  });
  it('усі пізніші за дату — перша; порожній перелік — null', () => {
    expect(positionAsOf([{ since: '2026-10-01' }, { since: '2026-07-01' }], '2026-01-01')?.since).toBe('2026-07-01');
    expect(positionAsOf([], '2026-01-01')).toBeNull();
  });
});

describe('employeeAsOf — картка без майбутнього', () => {
  it('звільнення після дати: особа працює, наказу про звільнення немає', () => {
    const live = card();
    const then = employeeAsOf(live, '2026-12-30');
    expect(then.dismissalDate).toBeNull();
    expect(then.dismissalOrderNumber).toBe('');
    expect(then.dismissalOrderDate).toBeNull();
    expect(positionText(then)).toBe('Директор, з 01.10.2026 р., наказ № 9к від 28.09.2026 р.');
    // the card itself is not changed
    expect(live.dismissalDate).toBe('2026-12-31');
    expect(live.positions).toHaveLength(2);
  });

  it('звільнення у день дати вже відбулося; наказ, підписаний пізніше, ще не відомий', () => {
    expect(positionText(employeeAsOf(card(), '2026-12-31'))).toContain(
      'звільнений 31.12.2026 р., наказ № 13к від 30.12.2026 р.',
    );
    const late = employeeAsOf(card({ dismissalOrderDate: '2027-01-04' }), '2026-12-31');
    expect(late.dismissalDate).toBe('2026-12-31');
    expect(positionText(late)).toMatch(/звільнений 31\.12\.2026 р\.$/);
  });

  it('посада — на дату: пізніше переведення й його наказ не видно', () => {
    const then = employeeAsOf(card(), '2026-09-30');
    expect(then.position).toBe('заступник директора');
    expect(then.department).toBe('Відділ А');
    expect(then.positionSince).toBe('2026-07-01');
    expect(then.positionOrder).toBe('наказ № 6к від 29.06.2026 р.');
    expect(then.positions.map((p) => p.position)).toEqual(['заступник директора']);
    expect(positionText(then)).toBe('Заступник директора, з 01.07.2026 р., наказ № 6к від 29.06.2026 р.');
  });

  it('наказ про призначення, підписаний після дати, не друкується', () => {
    const then = employeeAsOf(card({ hireOrderDate: '2026-07-03' }), '2026-07-01');
    expect(then.hireOrderNumber).toBe('');
    const transferred = card();
    transferred.positions[0].orderDate = '2026-10-05';
    expect(positionText(employeeAsOf(transferred, '2026-10-02'))).toBe('Директор, з 01.10.2026 р.');
  });

  it('без історії посад: пізніша дата посади — лишаються дата й наказ прийняття', () => {
    const then = employeeAsOf(card({ positions: [] }), '2026-09-30');
    expect(then.positionSince).toBeNull();
    expect(positionText(then)).toBe('Директор, з 01.07.2026 р., наказ № 6к від 29.06.2026 р.');
  });

  it('мобілізаційне розпорядження, призов і повернення після дати', () => {
    const live = card({
      mobilizationOrderDate: '2026-09-01',
      mobilizedAt: '2026-10-10',
      mobilizationReleaseOrder: '15к',
      demobilizedAt: '2026-11-20',
      readmissionOrder: '17к',
    });
    const before = employeeAsOf(live, '2026-08-31');
    expect(before.mobilizationOrderDate).toBeNull();
    expect(before.mobilizedAt).toBeNull();
    expect(before.demobilizedAt).toBeNull();
    expect(before.readmissionOrder).toBe('');
    // column 16 says «ні», column 18 has no «Військовослужбовець з …»
    const cells = personalListCells(before, '2026-08-31', '');
    expect(cells[15]).toBe('ні');
    expect(cells[17]).toBe('');

    const serving = employeeAsOf(live, '2026-10-15');
    expect(serving.mobilizationOrderDate).toBe('2026-09-01');
    expect(serving.mobilizedAt).toBe('2026-10-10');
    expect(serving.mobilizationReleaseOrder).toBe('15к');
    expect(serving.demobilizedAt).toBeNull();
    expect(employeeAsOf(live, '2026-11-20').demobilizedAt).toBe('2026-11-20');
  });

  it('документи, видані після дати, не показуються; е-документ, сформований пізніше, — без часу формування', () => {
    const live = card({
      passportIssuedAt: '2026-11-01',
      foreignPassportNumber: 'FA000001',
      foreignPassportIssuedAt: '2026-11-02',
      fitness: 'придатний',
      fitnessDate: '2026-11-03',
      educationLevel: 'вища',
      educationDocumentDate: '2026-11-04',
      educations: [
        { level: 'вища', documentDate: '2026-11-04' },
        { level: 'фахова передвища', documentDate: '2015-06-30' },
      ],
      familyMembers: [
        { relation: 'SON', lastName: 'Вигаданий', firstName: 'Іван', middleName: '', birthDate: '2026-11-05' },
        { relation: 'WIFE', lastName: 'Вигадана', firstName: 'Ольга', middleName: '', birthDate: '1991-02-02' },
      ],
      militaryDocuments: [
        { type: 'Військовий квиток', series: 'АА', number: '123456', issuedAt: '2012-05-05' },
        { type: 'Тимчасове посвідчення', series: 'ББ', number: '654321', issuedAt: '2026-11-06' },
        { type: 'Резерв+', number: '000111', generatedDate: '2026-11-07', generatedTime: '10:15' },
      ],
    });
    const then = employeeAsOf(live, '2026-10-31');
    expect(then.passportNumber).toBe('');
    expect(then.passportIssuedAt).toBeNull();
    expect(then.foreignPassportNumber).toBe('');
    expect(then.fitness).toBe('');
    expect(then.educationLevel).toBe('');
    expect(then.educations.map((d) => d.level)).toEqual(['фахова передвища']);
    expect(then.familyMembers.map((m) => m.firstName)).toEqual(['Ольга']);
    expect(then.militaryDocuments.map((d) => [d.type, d.generatedDate ?? null, d.generatedTime ?? ''])).toEqual([
      ['Військовий квиток', null, ''],
      ['Резерв+', null, ''],
    ]);
    expect(personalListCells(then, '2026-10-31', '').join(' | ')).not.toMatch(/11\.2026/);
    // the live card keeps the time of its e-document
    expect(live.militaryDocuments[2].generatedTime).toBe('10:15');

    const now = employeeAsOf(live, '2026-11-07');
    expect(now.passportNumber).toBe('000000001');
    expect(now.fitness).toBe('придатний');
    expect(now.educationLevel).toBe('вища');
    expect(now.familyMembers).toHaveLength(2);
    expect(now.militaryDocuments).toHaveLength(3);
    expect(now.militaryDocuments[2].generatedTime).toBe('10:15');
  });

  it('картка без дат у майбутньому лишається такою самою', () => {
    const live = card();
    expect(employeeAsOf(live, '2027-01-01')).toEqual(live);
  });
});
