import type { OperationalRow } from '../interfaces/report.interface';
import { operationalTotal } from './report.utils';

const row = (code: string, total: number): OperationalRow => ({
  code,
  title: code,
  total,
  mobilizationOrders: 0,
  reserved: 0,
  other: total,
  hiredSince2020: 0,
  dismissedSince2020: 0,
});

describe('operationalTotal', () => {
  it('рахує лише підсумкові рядки «1.» і «2.», без підгруп', () => {
    expect(operationalTotal([row('1.', 4), row('1.1', 1), row('1.2', 3), row('2.', 2)])).toBe(6);
  });

  it('порожня відомість — 0', () => {
    expect(operationalTotal([])).toBe(0);
  });
});
