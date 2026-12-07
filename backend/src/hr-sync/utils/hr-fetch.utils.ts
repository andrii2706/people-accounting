import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import type {
  HrFetchRequestFacts,
  HrFetchRequestShownStatus,
  HrFetchState,
} from '../../shared/interfaces/hr-sync.interface.js';
import { HR_FETCH_APPROVAL_DAYS, HR_FETCH_DECIDERS } from '../hr-sync.constants.js';

const DAY_MS = 24 * 3600_000;

/** Until when an approval given at `at` permits its one fetch. */
export function approvalExpiry(at: Date): Date {
  return new Date(at.getTime() + HR_FETCH_APPROVAL_DAYS * DAY_MS);
}

/** An approval that still permits a fetch: approved, not used, not expired. */
export function approvalValid(request: HrFetchRequestFacts, now: Date): boolean {
  return request.status === 'APPROVED' && !!request.expiresAt && request.expiresAt.getTime() > now.getTime();
}

/** The status as shown: an approval nobody used in time is «EXPIRED». */
export function shownStatus(request: HrFetchRequestFacts, now: Date): HrFetchRequestShownStatus {
  return request.status === 'APPROVED' && !approvalValid(request, now) ? 'EXPIRED' : request.status;
}

/** A request that is still alive: waits for the decision or is approved and may be used. */
export function requestOpen(request: HrFetchRequestFacts, now: Date): boolean {
  return request.status === 'PENDING' || approvalValid(request, now);
}

/** What the next fetch of a legal entity needs. */
export function fetchState(fetchedAt: Date | null, requests: HrFetchRequestFacts[], now: Date): HrFetchState {
  if (!fetchedAt) return 'FREE';
  if (requests.some((r) => approvalValid(r, now))) return 'APPROVED';
  if (requests.some((r) => r.status === 'PENDING')) return 'REQUESTED';
  return 'LOCKED';
}

/**
 * Who decides a request: the director of the legal entity (also his own one — he confirms it explicitly) and
 * the main administrator (never his own request). The legal entity itself is checked by the scope of the route.
 */
export function canDecide(user: Pick<AuthUser, 'id' | 'role'>, request: HrFetchRequestFacts): boolean {
  if (request.status !== 'PENDING') return false;
  if (!(HR_FETCH_DECIDERS as readonly string[]).includes(user.role)) return false;
  return user.role === 'DIRECTOR' || request.requestedById !== user.id;
}

/** «07.12.2026» in Kyiv time — for the messages about the lock. */
export function kyivDay(at: Date): string {
  return new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(at);
}

/** The refusal of a fetch that has no valid approval. */
export function lockedMessage(fetchedAt: Date): string {
  return `Дані з 1С уже отримано ${kyivDay(fetchedAt)}. Повторне отримання — лише з погодження директора: надішліть запит на сторінці «Інтеграція з 1С»`;
}
