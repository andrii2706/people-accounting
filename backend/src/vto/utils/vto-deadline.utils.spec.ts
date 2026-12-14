import { describe, expect, it } from 'vitest';
import {
  isWeekend,
  lastWorkingDay,
  latestVtoLetter,
  nearestVtoPeriod,
  vtoDaysLeft,
  vtoPeriodOf,
  vtoReminderDue,
  vtoSentIn,
  type VtoLetterRow,
} from './vto-deadline.utils.js';

const letter = (over: Partial<VtoLetterRow>): VtoLetterRow => ({
  id: 'l1',
  number: 'ВО-1',
  date: '2026-12-10',
  status: 'DRAFT',
  params: { reportDate: '2026-12-10' },
  ...over,
});

describe('строки відомості ВТО', () => {
  it('найближчий строк: 20 червня, 20 грудня, потім 20 червня наступного року', () => {
    expect(nearestVtoPeriod('2026-01-10')).toMatchObject({
      deadline: '2026-06-20',
      from: '2026-01-01',
      to: '2026-06-30',
    });
    expect(nearestVtoPeriod('2026-06-20').deadline).toBe('2026-06-20');
    expect(nearestVtoPeriod('2026-06-21')).toMatchObject({
      deadline: '2026-12-20',
      from: '2026-07-01',
      to: '2026-12-31',
    });
    expect(nearestVtoPeriod('2026-12-20').deadline).toBe('2026-12-20');
    expect(nearestVtoPeriod('2026-12-21').deadline).toBe('2027-06-20');
  });

  it('20-те у суботу чи неділю — радимо останній робочий день перед ним (п’ятницю)', () => {
    // 20.06.2026 — a Saturday, 20.12.2026 — a Sunday, 20.06.2025 — a Friday
    expect(isWeekend('2026-06-20')).toBe(true);
    expect(nearestVtoPeriod('2026-06-01').submitBy).toBe('2026-06-19');
    expect(nearestVtoPeriod('2026-12-01').submitBy).toBe('2026-12-18');
    expect(nearestVtoPeriod('2025-06-01').submitBy).toBe('2025-06-20');
    expect(lastWorkingDay('2026-12-21')).toBe('2026-12-21');
  });

  it('днів залишилось — до рекомендованої дати, не менше нуля', () => {
    const p = nearestVtoPeriod('2026-12-10');
    expect(vtoDaysLeft('2026-12-10', p)).toBe(8);
    expect(vtoDaysLeft('2026-12-20', p)).toBe(0);
  });

  it('півріччя відомості — за датою «станом на»', () => {
    expect(vtoPeriodOf('2026-06-30').deadline).toBe('2026-06-20');
    expect(vtoPeriodOf('2026-07-01').deadline).toBe('2026-12-20');
  });

  it('нагадування: з 1-го числа, вдруге — за 5 днів до 20-го, по 20-те включно', () => {
    expect(vtoReminderDue('2026-05-31')).toBeNull();
    expect(vtoReminderDue('2026-06-01')?.refDate).toBe('2026-06-01');
    expect(vtoReminderDue('2026-06-14')?.refDate).toBe('2026-06-01');
    expect(vtoReminderDue('2026-06-15')?.refDate).toBe('2026-06-15');
    expect(vtoReminderDue('2026-06-20')?.refDate).toBe('2026-06-15');
    expect(vtoReminderDue('2026-06-21')).toBeNull();
    expect(vtoReminderDue('2026-12-03')).toMatchObject({ refDate: '2026-12-01', period: { deadline: '2026-12-20' } });
  });

  it('надіслано за півріччя — лише лист SENT з датою «станом на» в ньому; посилання — на надісланий', () => {
    const p = nearestVtoPeriod('2026-12-10');
    const draft = letter({ id: 'draft', date: '2026-12-11' });
    const sentEarlier = letter({ id: 'h1', status: 'SENT', params: { reportDate: '2026-06-10' } });
    expect(vtoSentIn([draft, sentEarlier], p)).toBe(false);
    expect(latestVtoLetter([draft, sentEarlier], p)?.id).toBe('draft');
    const sent = letter({ id: 'sent', status: 'SENT', date: '2026-12-05', params: { reportDate: '2026-12-01' } });
    expect(vtoSentIn([draft, sent], p)).toBe(true);
    expect(latestVtoLetter([draft, sent], p)).toMatchObject({ id: 'sent', status: 'SENT', reportDate: '2026-12-01' });
    expect(latestVtoLetter([], p)).toBeNull();
  });
});
