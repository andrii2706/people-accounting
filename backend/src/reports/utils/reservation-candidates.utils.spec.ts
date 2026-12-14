import { describe, expect, it } from 'vitest';
import { person } from '../../../test/fixtures.js';
import type { Employee } from '../../employees/entities/employee.entity.js';
import { reservationCandidates } from './reservation-candidates.utils.js';

/** A fictional employee with the defaults of the fixtures (a working military-liable man). */
const card = (over: Record<string, unknown> = {}) =>
  ({
    reservedBy: 'COMPANY',
    deferralUntil: null,
    deferralUntilMobilizationEnd: false,
    deferralConscriptionBasis: '',
    deferralMobilizationBasis: '',
    reserveTeamNumber: '',
    rankCustom: null,
    rankCustomComposition: null,
    navy: false,
    mobilizedAt: null,
    demobilizedAt: null,
    tck: { name: 'Шевченківський РТЦК та СП' },
    ...person(over),
  }) as unknown as Employee;

const DATE = '2026-12-14';
const MOBILIZATION = '2027-02-05';

describe('кандидати на бронювання (A9)', () => {
  it('працюючий військовозобов’язаний без бронювання і відстрочки — кандидат; рядок з картки', () => {
    const [c] = reservationCandidates([card({ vos: '100915', position: 'Механік' })], DATE, MOBILIZATION);
    expect(c).toMatchObject({
      fullName: 'Вигаданий Петро Іванович',
      birthDate: '1990-01-01',
      position: 'Механік',
      tckName: 'Шевченківський РТЦК та СП',
    });
    expect(c.rank).not.toBe('');
  });

  it('заброньований, з відстрочкою, звільнений, не на обліку, резервіст, мобілізований — ні', () => {
    const list = reservationCandidates(
      [
        card({ lastName: 'Заброньований', reserved: true, reservationUntil: '2027-06-01' }),
        card({ lastName: 'Відстрочка', deferralUntil: '2027-01-01' }),
        card({ lastName: 'ДоКінцяМобілізації', deferralUntilMobilizationEnd: true }),
        card({ lastName: 'Звільнений', dismissalDate: '2026-11-01' }),
        card({ lastName: 'НеНаОбліку', militaryRegistered: false }),
        card({ lastName: 'Резервіст', reserveTeamNumber: '12' }),
        card({ lastName: 'Мобілізований', mobilizedAt: '2025-01-01' }),
        card({ lastName: 'Кандидат' }),
      ],
      DATE,
      MOBILIZATION,
    );
    expect(list.map((c) => c.fullName.split(' ')[0])).toEqual(['Кандидат']);
  });

  it('бронювання чи відстрочка, що скінчилися, повертають у перелік; за абеткою', () => {
    const list = reservationCandidates(
      [
        card({ lastName: 'Яценко', reserved: true, reservationUntil: '2026-12-01' }),
        card({ lastName: 'Андрієнко', deferralUntil: '2026-12-13' }),
      ],
      DATE,
      MOBILIZATION,
    );
    expect(list.map((c) => c.fullName.split(' ')[0])).toEqual(['Андрієнко', 'Яценко']);
  });
});
