import { describe, expect, it } from 'vitest';
import { COUNTED_TABLES, type DbSnapshot, differences } from './compare-counts.js';

const snapshot = (n: number, lastAuditAt: string | null = '2026-12-15T18:00:00.000Z'): DbSnapshot => ({
  counts: Object.fromEntries(COUNTED_TABLES.map((t) => [t, n])),
  lastAuditAt,
});

describe('порівняння двох копій бази після перенесення', () => {
  it('однакові лічильники й останній запис журналу — розбіжностей немає', () => {
    expect(differences(snapshot(5), snapshot(5))).toEqual([]);
  });

  it('інша кількість рядків — названо таблицю й обидва числа', () => {
    const next = snapshot(5);
    next.counts.audit_log = 4;
    expect(differences(snapshot(5), next)).toEqual(['audit_log: 5 → 4']);
  });

  it('той самий лічильник, але інший останній запис журналу — теж розбіжність', () => {
    expect(differences(snapshot(5), snapshot(5, '2026-12-15T17:59:00.000Z'))).toHaveLength(1);
  });
});
