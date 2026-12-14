import { describe, expect, it } from 'vitest';
import { fullYears } from '../common/utils/dates.utils.js';
import {
  compositionText,
  dutyCategory,
  hasReachedAgeLimit,
  hasMobilizationOrder,
  isInExtractAt,
  isOnListsAt,
  isOnPersonalListsAt,
  isReservedAt,
  listGroup,
  operationalRow,
  recordWarnings,
} from './military-logic.js';
import type { MilitaryRecord } from '../shared/interfaces/employee.interface.js';

const base: MilitaryRecord = {
  militaryRegistered: true,
  gender: 'M',
  birthDate: '1990-05-10',
  rankCode: 2,
  navy: false,
  hireDate: '2024-01-15',
  dismissalDate: null,
  reserveTeamNumber: null,
  mobilizationOrderDate: null,
  reserved: false,
  reservationBasis: null,
  reservationUntil: null,
  specialAccountingCertificate: null,
  deferralUntil: null,
  nextVlkDate: null,
  mobilizedAt: null,
  demobilizedAt: null,
  registryNumber: '123',
  tckId: 'tck',
  militaryDocNumber: 'AA1',
  trainingProfile: null,
};

describe('витяг для ТЦК', () => {
  it('звільнений цього року — у списках лишається, у витягу — ні', () => {
    const dismissed = { ...base, dismissalDate: '2026-10-01' };
    expect(isOnPersonalListsAt(dismissed, '2026-11-20')).toBe(true);
    expect(isInExtractAt(dismissed, '2026-11-20')).toBe(false);
  });

  it('звільнений у день звірки — уже не в витягу; звільнення пізніше — ще працює', () => {
    expect(isInExtractAt({ ...base, dismissalDate: '2026-11-20' }, '2026-11-20')).toBe(false);
    expect(isInExtractAt({ ...base, dismissalDate: '2026-12-01' }, '2026-11-20')).toBe(true);
  });

  it('працюючий — у витягу, не взятий на облік — ні', () => {
    expect(isInExtractAt(base, '2026-11-20')).toBe(true);
    expect(isInExtractAt({ ...base, militaryRegistered: false }, '2026-11-20')).toBe(false);
  });
});

describe('military logic', () => {
  it('рахує повні роки як формула AZ6', () => {
    expect(fullYears('1990-05-10', '2026-05-09')).toBe(35);
    expect(fullYears('1990-05-10', '2026-05-10')).toBe(36);
  });

  it('розподіляє по групах списків', () => {
    expect(listGroup(base)).toBe('G2');
    expect(listGroup({ ...base, rankCode: 14 })).toBe('G1');
    expect(listGroup({ ...base, rankCode: 14, reserveTeamNumber: '0123' })).toBe('G1R');
    expect(listGroup({ ...base, rankCode: 0 })).toBe('G4');
    expect(listGroup({ ...base, gender: 'F', rankCode: null })).toBe('G3');
    // women conscripts are counted in group 4 with all conscripts
    expect(listGroup({ ...base, gender: 'F', rankCode: 0 })).toBe('G4');
    expect(operationalRow(listGroup({ ...base, gender: 'F', rankCode: 0 })!)).toBe('2');
    expect(operationalRow('G3R')).toBe('1.3');
  });

  it('визначає категорію військового обов’язку', () => {
    expect(dutyCategory(base)).toBe('LIABLE');
    expect(dutyCategory({ ...base, rankCode: 0 })).toBe('CONSCRIPT');
    expect(dutyCategory({ ...base, reserveTeamNumber: '15' })).toBe('RESERVIST');
  });

  it('звільнені залишаються у списках до кінця року звільнення', () => {
    const fired = { ...base, dismissalDate: '2026-03-01' };
    expect(isOnListsAt(fired, '2026-10-01')).toBe(true);
    expect(isOnListsAt(fired, '2027-01-01')).toBe(false);
  });

  it('мобілізовані виключаються зі списків', () => {
    expect(isOnListsAt({ ...base, mobilizedAt: '2025-06-01' }, '2026-01-01')).toBe(false);
    expect(isOnListsAt({ ...base, mobilizedAt: '2025-06-01', demobilizedAt: '2025-12-01' }, '2026-01-01')).toBe(true);
  });

  it('бронювання має пріоритет над моброзпорядженням', () => {
    const r = {
      ...base,
      reserveTeamNumber: '7',
      reserved: true,
      reservationBasis: 'п. 1',
      reservationUntil: '2027-01-01',
    };
    expect(isReservedAt(r, '2026-10-01')).toBe(true);
    expect(hasMobilizationOrder(r, '2026-10-01')).toBe(false);
  });

  it('попереджає про граничний вік і строк бронювання', () => {
    const codes = recordWarnings(
      { ...base, birthDate: '1960-01-01', reserved: true, reservationBasis: 'x', reservationUntil: '2026-10-20' },
      '2026-10-10',
    ).map((w) => w.code);
    expect(codes).toContain('AGE_LIMIT');
    expect(codes).toContain('RESERVATION_EXPIRING');
  });

  it('пояснює попередження зрозумілою мовою', () => {
    const msg = (r: Partial<MilitaryRecord>, code: string) =>
      recordWarnings({ ...base, rankCode: 2, ...r }, '2026-10-10').find((w) => w.code === code)?.message ?? '';
    expect(msg({ militaryDocNumber: null }, 'NO_MIL_DOC')).toContain('Не додано військово-обліковий документ');
    expect(msg({ militaryDocNumber: null, hasMilitaryDocument: true }, 'NO_MIL_DOC')).toContain('не вказано номер');
    expect(msg({ militaryDocNumber: null, hasMilitaryDocument: true, hasElectronicDocument: true }, 'NO_MIL_DOC')).toBe(
      '',
    );
    expect(msg({ reserved: true, reservationUntil: '2026-10-11' }, 'RESERVATION_EXPIRING')).toContain(
      '11.10.2026 (через 1 день)',
    );
    expect(msg({ reserved: true, reservationUntil: '2026-10-13' }, 'RESERVATION_EXPIRING')).toContain('(через 3 дні)');
    expect(msg({ deferralUntil: '2026-10-21' }, 'DEFERRAL_EXPIRING')).toContain('(через 11 днів)');
    expect(msg({ deferralUntil: '2026-10-01' }, 'DEFERRAL_EXPIRED')).toContain('закінчилася 01.10.2026');
    expect(msg({ nextVlkDate: '2026-10-21' }, 'VLK_SOON')).toContain('Наступна ВЛК 21.10.2026 (через 11 днів)');
    expect(msg({ nextVlkDate: '2026-10-01' }, 'VLK_OVERDUE')).toContain('мала бути 01.10.2026');
  });

  it('treats an employee as reserved only when it is chosen explicitly', () => {
    const data = { reservationBasis: 'Перелік №1', reservationUntil: '2027-01-01' };
    expect(isReservedAt({ ...base, ...data }, '2026-10-27')).toBe(false);
    expect(isReservedAt({ ...base, ...data, reserved: true }, '2026-10-27')).toBe(true);
    expect(isReservedAt({ ...base, ...data, reserved: true }, '2027-01-02')).toBe(false);
    // reserved by another legal entity: the mark is enough; a filled-in term is still checked
    expect(isReservedAt({ ...base, reserved: true, reservedBy: 'OTHER' }, '2030-01-01')).toBe(true);
    expect(
      isReservedAt({ ...base, reserved: true, reservedBy: 'OTHER', reservationUntil: '2027-01-01' }, '2026-12-31'),
    ).toBe(true);
    expect(
      isReservedAt({ ...base, reserved: true, reservedBy: 'OTHER', reservationUntil: '2027-01-01' }, '2027-01-02'),
    ).toBe(false);
    expect(isReservedAt({ ...base, reserved: false, reservedBy: 'OTHER' }, '2030-01-01')).toBe(false);
    expect(
      recordWarnings({ ...base, ...data, reservationUntil: '2026-10-01' }, '2026-10-27').some(
        (w) => w.code === 'RESERVATION_EXPIRED',
      ),
    ).toBe(false);
  });
});

describe('старі звання й «Інше звання» — правила за відповідником / складом', () => {
  it('генерал-полковник — офіцер (група 1), граничний вік 65', () => {
    const general = { ...base, rankCode: -6, birthDate: '1962-01-01' };
    expect(listGroup(general)).toBe('G1');
    expect(compositionText({ ...general, trainingProfile: 'загальновійськовий' })).toBe('загальновійськовий');
    expect(hasReachedAgeLimit(general, '2026-10-01')).toBe(false);
    expect(hasReachedAgeLimit(general, '2027-01-01')).toBe(true);
  });

  it('рядовий — рядовий склад (група 2)', () => {
    const r = { ...base, rankCode: -1 };
    expect(listGroup(r)).toBe('G2');
    expect(compositionText(r)).toBe('рядовий');
    expect(compositionText({ ...base, rankCode: -4, navy: true })).toBe('старшинський');
  });

  it('«Інше звання» з офіцерським складом — офіцер; без складу — не офіцер', () => {
    const other = { ...base, rankCode: -99, rankCustomComposition: 'SENIOR_OFFICER' as const };
    expect(listGroup(other)).toBe('G1');
    expect(listGroup({ ...other, rankCustomComposition: 'SENIOR_NCO' })).toBe('G2');
    expect(dutyCategory(other)).toBe('LIABLE');
    expect(recordWarnings({ ...other, birthDate: '1960-01-01' }, '2026-10-01').map((w) => w.code)).toContain(
      'AGE_LIMIT',
    );
  });
});
