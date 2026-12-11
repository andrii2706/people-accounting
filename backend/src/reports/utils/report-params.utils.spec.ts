import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePastReportDate, parseReportDate } from './report-params.utils.js';

describe('дата звіту з ?date=', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('parseReportDate: без дати — сьогодні; майбутня дата дозволена (списки, звіти)', () => {
    expect(parseReportDate()).toBe('2026-12-10');
    expect(parseReportDate('2027-01-01')).toBe('2027-01-01');
    expect(() => parseReportDate('10.12.2026')).toThrow('РРРР-ММ-ДД');
  });

  it('parsePastReportDate: сьогодні й раніше — так; пізніше — 400 «Дата не може бути в майбутньому»', () => {
    expect(parsePastReportDate()).toBe('2026-12-10');
    expect(parsePastReportDate('2026-12-10')).toBe('2026-12-10');
    expect(parsePastReportDate('2026-06-30')).toBe('2026-06-30');
    expect(() => parsePastReportDate('2026-12-11')).toThrow('Дата не може бути в майбутньому');
    expect(() => parsePastReportDate('2026/12/01')).toThrow('РРРР-ММ-ДД');
  });
});
