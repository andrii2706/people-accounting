import { HttpErrorResponse } from '@angular/common/http';
import type { HrBatchCounts } from '../interfaces/hr-sync.interface';
import { hrBatchTime, hrCountsText, hrFetchDay, hrFetchLocked } from './hr-sync.utils';

describe('1С: тексти сторінки інтеграції', () => {
  it('що принесло отримання', () => {
    const counts = { create: 3, update: 5, dismiss: 1, conflict: 0, error: 0 } as HrBatchCounts;
    expect(hrCountsText(counts)).toBe('нових 3 · змін 5 · звільнень 1');
    expect(hrCountsText({ create: 0, update: 0, dismiss: 0 } as HrBatchCounts)).toBe('змін немає');
  });

  it('час і день отримання — за Києвом', () => {
    expect(hrBatchTime('2026-12-07T22:30:00Z')).toBe('08.12.2026 00:30');
    expect(hrBatchTime(null)).toBe('—');
    expect(hrFetchDay('2026-12-07T22:30:00Z')).toBe('08.12.2026');
    expect(hrFetchDay(null)).toBe('—');
  });

  it('відмова «дані вже отримано» розпізнається за кодом', () => {
    const refused = new HttpErrorResponse({ status: 409, error: { code: 'HR_FETCH_LOCKED' } });
    expect(hrFetchLocked(refused)).toBe(true);
    expect(hrFetchLocked(new HttpErrorResponse({ status: 409, error: { code: 'OTHER' } }))).toBe(
      false,
    );
    expect(hrFetchLocked(new HttpErrorResponse({ status: 500, error: null }))).toBe(false);
    expect(hrFetchLocked(new Error('offline'))).toBe(false);
  });
});
