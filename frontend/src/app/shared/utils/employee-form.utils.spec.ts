import type { Employee } from '../interfaces/employee.interface';
import type { EmployeeFormModel } from '../interfaces/employee-form.interface';
import {
  copyEmployeeToForm,
  effectiveDeferral,
  emptyEducation,
  emptyEmployeeForm,
  employeeToForm,
  formToPayload,
  normalizeTime,
  reportableChanges,
  driverMarkChanged,
} from './employee-form.utils';

const TODAY = '2026-11-02';
const form = (patch: Partial<EmployeeFormModel> = {}): EmployeeFormModel => ({
  ...emptyEmployeeForm(TODAY),
  lastName: 'Тестенко',
  firstName: 'Іван',
  rankCode: '2',
  ...patch,
});
const payload = (patch: Partial<EmployeeFormModel> = {}) =>
  formToPayload(form(patch), false) as unknown as Record<string, unknown>;

describe('employee form model', () => {
  describe('formToPayload', () => {
    it('порожні дати → null, звання → число, ВОС без дефісів', () => {
      const p = payload({ birthDate: '', vos: '100-915 а' });
      expect(p['birthDate']).toBeNull();
      expect(p['rankCode']).toBe(2);
      expect(p['vos']).toBe('100915А');
    });

    it('«Інше звання»: назва й склад лише з ним; ВОС за складом звання', () => {
      const ranks = [
        {
          code: 2,
          army: 'солдат',
          navy: 'матрос',
          ageLimit: 60,
          composition: 'PRIVATE' as const,
          compositionLabel: '',
        },
        {
          code: 14,
          army: 'ст. лейтенант',
          navy: 'ст. лейтенант',
          ageLimit: 60,
          composition: 'JUNIOR_OFFICER' as const,
          compositionLabel: '',
        },
      ];
      const pay = (patch: Partial<EmployeeFormModel>) =>
        formToPayload(form(patch), false, ranks) as unknown as Record<string, unknown>;
      const other = pay({
        rankCode: '-99',
        rankCustom: ' кадет ',
        rankCustomComposition: 'PRIVATE',
        vos: '999097',
      });
      expect([
        other['rankCode'],
        other['rankCustom'],
        other['rankCustomComposition'],
        other['vos'],
      ]).toEqual([-99, 'кадет', 'PRIVATE', '999']);
      const soldier = pay({ rankCustom: 'кадет', rankCustomComposition: 'PRIVATE', vos: '999097' });
      expect([soldier['rankCustom'], soldier['rankCustomComposition'], soldier['vos']]).toEqual([
        null,
        null,
        '999',
      ]);
      expect(pay({ rankCode: '14', vos: '999097' })['vos']).toBe('999097');
      expect(
        pay({ rankCode: '-99', rankCustomComposition: 'SENIOR_OFFICER', vos: '999097' })['vos'],
      ).toBe('999097');
    });

    it('наступна ВЛК — лише разом з відстрочкою', () => {
      const vlk = { fitnessDate: '2026-05-01', nextVlkDate: '2026-11-01' };
      expect(payload(vlk)['nextVlkDate']).toBeNull();
      expect(
        payload({ ...vlk, deferralKind: 'MOBILIZATION', deferralMobilizationBasis: 'п. 9' })[
          'nextVlkDate'
        ],
      ).toBe('2026-11-01');
      expect(
        payload({
          ...vlk,
          reserved: true,
          deferralKind: 'MOBILIZATION',
          deferralMobilizationBasis: 'п. 9',
        })['nextVlkDate'],
      ).toBeNull();
    });

    it('«сумісник — не у квоті» — лише разом з відстрочкою', () => {
      const deferral = { deferralKind: 'MOBILIZATION' as const, deferralMobilizationBasis: 'п. 9' };
      expect(payload({ ...deferral, partTimeNotInQuota: true })['partTimeNotInQuota']).toBe(true);
      expect(payload({ partTimeNotInQuota: true })['partTimeNotInQuota']).toBe(false);
      expect(
        payload({ ...deferral, reserved: true, partTimeNotInQuota: true })['partTimeNotInQuota'],
      ).toBe(false);
    });

    it('ID-картка не має серії', () => {
      expect(payload({ passportType: 'ID_CARD', passportSeries: 'кв' })['passportSeries']).toBe('');
      expect(payload({ passportType: 'BOOK', passportSeries: 'кв' })['passportSeries']).toBe('КВ');
    });

    it('без відмітки «заброньований» дані бронювання не надсилаються', () => {
      const p = payload({
        reserved: false,
        reservationUntil: '2027-01-01',
        specialAccountingCertificate: '1',
      });
      expect(p).toMatchObject({
        reserved: false,
        reservationUntil: null,
        specialAccountingCertificate: '',
      });
    });

    it('«інша юрособа» — поля необов’язкові і зберігаються як є', () => {
      const p = payload({
        reserved: true,
        reservedBy: 'OTHER',
        reservedByName: 'ТОВ «Інша»',
        reservationUntil: '',
      });
      expect(p).toMatchObject({ reservedBy: 'OTHER', reservedByName: 'ТОВ «Інша»' });
    });

    it('порожні освіти й посади не надсилаються, час е-документа нормалізується', () => {
      const p = payload({
        educations: [
          emptyEducation(),
          { ...emptyEducation(), level: 'Повна вища освіта', institution: ' ЛНУ ' },
        ],
        militaryDocuments: [
          { ...emptyDocument(), type: 'військовий квиток', number: '1', generatedTime: '915' },
        ],
      });
      expect(p['educations']).toEqual([
        {
          level: 'Повна вища освіта',
          institution: 'ЛНУ',
          specialty: '',
          document: '',
          documentDate: null,
        },
      ]);
      expect((p['militaryDocuments'] as { generatedTime: string }[])[0].generatedTime).toBe(
        '09:15',
      );
      expect('deferralKind' in p).toBe(false);
    });
  });

  describe('відстрочка', () => {
    it('заброньований працівник відстрочки не має', () => {
      const d = effectiveDeferral(
        form({ reserved: true, deferralKind: 'MOBILIZATION', deferralMobilizationBasis: 'п. 9' }),
      );
      expect(d).toEqual({
        deferralConscriptionBasis: '',
        deferralMobilizationBasis: '',
        deferralUntil: null,
        deferralUntilMobilizationEnd: false,
      });
    });

    it('зберігається лише обраний вид', () => {
      const m = form({
        deferralKind: 'CONSCRIPTION',
        deferralConscriptionBasis: 'ст. 17',
        deferralMobilizationBasis: 'п. 9',
        deferralUntil: '2027-01-01',
      });
      expect(effectiveDeferral(m)).toMatchObject({
        deferralConscriptionBasis: 'ст. 17',
        deferralMobilizationBasis: '',
        deferralUntil: '2027-01-01',
      });
    });

    it('«до завершення мобілізації» — без дати', () => {
      const m = form({
        deferralKind: 'MOBILIZATION',
        deferralMobilizationBasis: 'п. 9',
        deferralUntil: '2027-01-01',
        deferralUntilMobilizationEnd: true,
      });
      expect(effectiveDeferral(m)).toMatchObject({
        deferralUntil: null,
        deferralUntilMobilizationEnd: true,
      });
    });
  });

  describe('employeeToForm', () => {
    const employee = {
      lastName: 'Тестенко',
      firstName: 'Іван',
      rankCode: 14,
      position: 'інженер',
      hireDate: '2020-01-01',
      educationLevel: 'Повна вища освіта',
      educationSpecialty: 'Енергетика',
      deferralMobilizationBasis: 'п. 9',
      militaryDocuments: [],
      positions: [],
      familyMembers: [],
    } as unknown as Employee;

    it('старі картки: освіта й посада з полів картки стають першим записом', () => {
      const m = employeeToForm(employee, TODAY);
      expect(m.rankCode).toBe('14');
      expect(m.educations[0]).toMatchObject({
        level: 'Повна вища освіта',
        specialty: 'Енергетика',
      });
      expect(m.positions[0]).toMatchObject({ position: 'інженер', since: '2020-01-01' });
    });

    it('вид відстрочки визначається з заповненої підстави', () => {
      expect(employeeToForm(employee, TODAY).deferralKind).toBe('MOBILIZATION');
    });

    it('копія картки — усі дані, крім звільнення', () => {
      const m = copyEmployeeToForm(
        { ...employee, rnokpp: '3287300019', dismissalDate: '2026-10-01' } as Employee,
        TODAY,
      );
      expect(m.lastName).toBe('Тестенко');
      expect(m.rnokpp).toBe('3287300019');
      expect(m.rankCode).toBe('14');
      expect(m.deferralKind).toBe('MOBILIZATION');
      expect(m.positions[0]).toMatchObject({ position: 'інженер' });
      expect(m.dismissalDate).toBe('');
    });
  });

  it('зміни для ТЦК: адреса — так, примітки — ні', () => {
    const before = form();
    expect(reportableChanges(before, { ...before, notes: 'x' })).toEqual([]);
    expect(reportableChanges(before, { ...before, actualAddress: 'м. Львів' }).length).toBe(1);
    expect(reportableChanges(null, before)).toEqual([]);
  });

  it('позначка «Водій»: не зміна для ТЦК, але змінена на збереженій картці — питає дату', () => {
    const before = form();
    const ticked = { ...before, isDriver: !before.isDriver };
    expect(reportableChanges(before, ticked)).toEqual([]);
    expect(driverMarkChanged(before, ticked)).toBe(true);
    expect(driverMarkChanged(before, { ...before, notes: 'x' })).toBe(false);
    expect(driverMarkChanged(null, ticked)).toBe(false);
  });

  it('час: «915», «9.15», «09:15» → «09:15»', () => {
    expect(normalizeTime('915')).toBe('09:15');
    expect(normalizeTime('9.15')).toBe('09:15');
    expect(normalizeTime('09:15')).toBe('09:15');
    expect(normalizeTime('ранок')).toBe('ранок');
  });
});

function emptyDocument() {
  return {
    type: '',
    series: '',
    number: '',
    issuedBy: '',
    issuedAt: '',
    generatedDate: '',
    generatedTime: '',
  };
}

describe('прийняття вводиться один раз', () => {
  const position = (patch: Partial<EmployeeFormModel['positions'][number]> = {}) => ({
    position: 'інженер',
    department: '',
    since: '',
    orderDocName: '',
    orderNumber: '',
    orderDate: '',
    ...patch,
  });

  it('перша посада бере дату й наказ прийняття, переведення — свої', () => {
    const p = payload({
      hireDate: '2026-11-01',
      hireOrderDocName: 'наказ',
      hireOrderNumber: '15-к',
      hireOrderDate: '2026-10-30',
      positions: [
        position({ since: '2020-01-01', orderNumber: 'старий' }),
        position({ position: 'старший інженер', since: '2026-12-01', orderNumber: '20-к' }),
      ],
    });
    expect(p['positions']).toEqual([
      expect.objectContaining({
        since: '2026-11-01',
        orderNumber: '15-к',
        orderDate: '2026-10-30',
      }),
      expect.objectContaining({ since: '2026-12-01', orderNumber: '20-к' }),
    ]);
  });

  it('стара картка без дати прийняття: дата й наказ з першої посади піднімаються в «Прийняття»', () => {
    const m = employeeToForm(
      {
        hireDate: null,
        hireOrderDocName: '',
        positions: [
          {
            position: 'інженер',
            since: '2019-05-01',
            orderDocName: 'розпорядження',
            orderNumber: '7',
            orderDate: '2019-04-30',
          },
        ],
      } as unknown as Employee,
      TODAY,
    );
    expect(m).toMatchObject({
      hireDate: '2019-05-01',
      hireOrderDocName: 'розпорядження',
      hireOrderNumber: '7',
      hireOrderDate: '2019-04-30',
    });
  });
});
