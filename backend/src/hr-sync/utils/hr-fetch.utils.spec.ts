import { describe, expect, it } from 'vitest';
import type { HrFetchRequestFacts } from '../../shared/interfaces/hr-sync.interface.js';
import { HR_FETCH_APPROVAL_DAYS } from '../hr-sync.constants.js';
import {
  approvalExpiry,
  approvalValid,
  canDecide,
  fetchState,
  kyivDay,
  lockedMessage,
  requestOpen,
  shownStatus,
} from './hr-fetch.utils.js';

const NOW = new Date('2026-12-07T10:00:00Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);
const req = (over: Partial<HrFetchRequestFacts> = {}): HrFetchRequestFacts => ({
  status: 'PENDING',
  requestedById: 'u-hr',
  expiresAt: null,
  ...over,
});

describe('повторне отримання з 1С: строк погодження', () => {
  it('погодження діє рівно 7 днів', () => {
    expect(HR_FETCH_APPROVAL_DAYS).toBe(7);
    expect(approvalExpiry(NOW).toISOString()).toBe('2026-12-14T10:00:00.000Z');
  });

  it('чинне — лише APPROVED до моменту спливу; на межі вже ні', () => {
    expect(approvalValid(req({ status: 'APPROVED', expiresAt: later(1) }), NOW)).toBe(true);
    expect(approvalValid(req({ status: 'APPROVED', expiresAt: NOW }), NOW)).toBe(false);
    expect(approvalValid(req({ status: 'APPROVED', expiresAt: later(-1) }), NOW)).toBe(false);
    expect(approvalValid(req({ status: 'APPROVED', expiresAt: null }), NOW)).toBe(false);
    for (const status of ['PENDING', 'REJECTED', 'USED'] as const) {
      expect(approvalValid(req({ status, expiresAt: later(1000) }), NOW)).toBe(false);
    }
  });

  it('показаний статус: невикористане вчасно погодження — EXPIRED', () => {
    expect(shownStatus(req({ status: 'APPROVED', expiresAt: later(-1) }), NOW)).toBe('EXPIRED');
    expect(shownStatus(req({ status: 'APPROVED', expiresAt: later(1) }), NOW)).toBe('APPROVED');
    expect(shownStatus(req({ status: 'USED', expiresAt: later(-1) }), NOW)).toBe('USED');
    expect(shownStatus(req(), NOW)).toBe('PENDING');
  });

  it('відкритий запит: чекає або погоджений і ще чинний', () => {
    expect(requestOpen(req(), NOW)).toBe(true);
    expect(requestOpen(req({ status: 'APPROVED', expiresAt: later(1) }), NOW)).toBe(true);
    expect(requestOpen(req({ status: 'APPROVED', expiresAt: later(-1) }), NOW)).toBe(false);
    expect(requestOpen(req({ status: 'REJECTED' }), NOW)).toBe(false);
    expect(requestOpen(req({ status: 'USED' }), NOW)).toBe(false);
  });
});

describe('повторне отримання з 1С: стан', () => {
  it('ще не отримували — FREE, що б не було в запитах', () => {
    expect(fetchState(null, [], NOW)).toBe('FREE');
    expect(fetchState(null, [req()], NOW)).toBe('FREE');
  });

  it('отримано: LOCKED → REQUESTED → APPROVED → (використано / сплив) LOCKED', () => {
    const at = later(-1000);
    expect(fetchState(at, [], NOW)).toBe('LOCKED');
    expect(fetchState(at, [req()], NOW)).toBe('REQUESTED');
    expect(fetchState(at, [req({ status: 'APPROVED', expiresAt: later(1) })], NOW)).toBe('APPROVED');
    expect(fetchState(at, [req({ status: 'USED', expiresAt: later(1) })], NOW)).toBe('LOCKED');
    expect(fetchState(at, [req({ status: 'APPROVED', expiresAt: later(-1) })], NOW)).toBe('LOCKED');
    expect(fetchState(at, [req({ status: 'REJECTED' })], NOW)).toBe('LOCKED');
  });
});

describe('повторне отримання з 1С: хто вирішує', () => {
  it('директор — будь-який запит своєї юрособи, і власний теж', () => {
    expect(canDecide({ id: 'u-dir', role: 'DIRECTOR' }, req())).toBe(true);
    expect(canDecide({ id: 'u-dir', role: 'DIRECTOR' }, req({ requestedById: 'u-dir' }))).toBe(true);
  });

  it('головний адміністратор — чужий, але не власний', () => {
    expect(canDecide({ id: 'u-admin', role: 'ADMIN' }, req())).toBe(true);
    expect(canDecide({ id: 'u-admin', role: 'ADMIN' }, req({ requestedById: 'u-admin' }))).toBe(false);
  });

  it('решта ролей — ніколи; розглянутий запит — ніхто', () => {
    for (const role of ['HR', 'ENTITY_ADMIN', 'ACCOUNTANT', 'VENDOR'] as const) {
      expect(canDecide({ id: 'u-x', role }, req())).toBe(false);
    }
    for (const status of ['APPROVED', 'REJECTED', 'USED'] as const) {
      expect(canDecide({ id: 'u-dir', role: 'DIRECTOR' }, req({ status }))).toBe(false);
    }
  });
});

describe('повторне отримання з 1С: тексти', () => {
  it('дата за Києвом і зрозуміла відмова', () => {
    expect(kyivDay(new Date('2026-12-07T23:30:00Z'))).toBe('08.12.2026');
    expect(lockedMessage(NOW)).toContain('Дані з 1С уже отримано 07.12.2026');
    expect(lockedMessage(NOW)).toContain('лише з погодження директора');
  });
});
