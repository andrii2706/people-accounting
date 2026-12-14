import { describe, expect, it } from 'vitest';
import type { Employee } from '../entities/employee.entity.js';
import { hireIntoFirstPosition } from './employee-normalize.utils.js';
import { assertIdentityKept } from './employee-identity.utils.js';

const card = { personnelNumber: 'T-1', rnokpp: '1111111118', birthDate: '1990-01-01' };

describe('the identity of a card is kept', () => {
  it('HR cannot change the personnel number, the RNOKPP or the date of birth; the same values pass', () => {
    expect(() => assertIdentityKept(card, { ...card, personnelNumber: ' T-1 ' }, { role: 'HR' })).not.toThrow();
    expect(() => assertIdentityKept(card, {}, { role: 'HR' })).not.toThrow();
    try {
      assertIdentityKept(card, { rnokpp: '2222222222', birthDate: '1991-01-01' }, { role: 'HR' });
      expect.unreachable();
    } catch (err) {
      const fields = (err as { response: { errors: { field: string }[] } }).response.errors.map((e) => e.field);
      expect(fields).toEqual(['rnokpp', 'birthDate']);
    }
  });

  it('an administrator corrects a typo', () => {
    expect(() => assertIdentityKept(card, { rnokpp: '2222222222' }, { role: 'ADMIN' })).not.toThrow();
  });
});

describe('the hiring is typed once', () => {
  it('the earliest position takes the date and the order of the hiring', () => {
    const e = {
      hireDate: '2026-11-01',
      hireOrderDocName: 'наказ',
      hireOrderNumber: '15-к',
      hireOrderDate: '2026-10-30',
      positions: [
        { position: 'Інженер', since: '2026-12-01', orderNumber: '20-к' },
        { position: 'Технік', since: '', orderNumber: '' },
      ],
    } as unknown as Employee;
    hireIntoFirstPosition(e);
    expect(e.positions[1]).toMatchObject({
      position: 'Технік',
      since: '2026-11-01',
      orderDocName: 'наказ',
      orderNumber: '15-к',
      orderDate: '2026-10-30',
    });
    expect(e.positions[0]).toMatchObject({ since: '2026-12-01', orderNumber: '20-к' });
  });

  it('without a hiring date the first position is left as it is', () => {
    const e = { hireDate: null, positions: [{ position: 'Інженер', since: '2020-01-01' }] } as unknown as Employee;
    hireIntoFirstPosition(e);
    expect(e.positions[0].since).toBe('2020-01-01');
  });
});
