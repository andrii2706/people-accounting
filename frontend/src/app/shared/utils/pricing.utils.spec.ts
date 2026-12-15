import { describe, expect, it } from 'vitest';
import { parsePrice, validContractsEmails } from './pricing.utils';
import { kyivDate } from './date.utils';

describe('ціна тарифу', () => {
  it('порожньо — тариф не пропонується; кома чи крапка; пробіли між розрядами', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('749')).toBe(749);
    expect(parsePrice('1 250,50')).toBe(1250.5);
    expect(parsePrice('7490.9')).toBe(7490.9);
    expect(parsePrice('12,345')).toBeNaN();
    expect(parsePrice('abc')).toBeNaN();
  });
});

describe('пошта для підписаних договорів', () => {
  it('порожньо можна; до 5 коректних адрес через кому; повтори не рахуються', () => {
    expect(validContractsEmails('')).toBe(true);
    expect(validContractsEmails('contracts@example.com, Owner@Example.com')).toBe(true);
    expect(validContractsEmails('a@example.com, a@example.com')).toBe(true);
    expect(validContractsEmails('not-an-email')).toBe(false);
    expect(validContractsEmails('a@x.ua, b@x.ua, c@x.ua, d@x.ua, e@x.ua, f@x.ua')).toBe(false);
  });

  it('дата підпису — день за Києвом, а не за UTC', () => {
    expect(kyivDate('2026-12-14T22:30:00Z')).toBe('15.12.2026');
    expect(kyivDate(null)).toBe('—');
  });
});
