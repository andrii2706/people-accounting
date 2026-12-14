import type { ChangeType } from '../interfaces/dictionary.interface';
import type { EmployeeDetails, EmployeePosition } from '../interfaces/employee.interface';
import type {
  DeliveryForm,
  DeliveryInfo,
  DeliveryState,
  DeliveryUpdate,
  LetterDetails,
  MarkSentRequest,
  EmployeeNotice,
  ExternalNoticeRequest,
  ExternalNoticeType,
  StaffNoticeDraft,
  StaffNoticeRow,
} from '../interfaces/letter.interface';
import { isoToDisplay } from './date.utils';
import { SENT_METHODS } from '../constants/letter.constants';

/**
 * What a notice about a queued change reports: hiring, a transfer (new position), dismissal — they go into
 * column 18 of the lists — or another change of the registration data.
 */
export function externalNoticeType(type: ChangeType): ExternalNoticeType {
  return type === 'HIRE' || type === 'POSITION' || type === 'DISMISSAL' ? type : 'DATA';
}

const order = (doc: string, number: string, date: string | null) =>
  number || date
    ? `${doc || 'наказ'}${number ? ` № ${number}` : ''}${date ? ` від ${isoToDisplay(date)}` : ''}`
    : '';
const detail = (...parts: string[]) => parts.filter(Boolean).join(' · ');

/**
 * The hiring, every transfer (the history of positions after the first one) and the dismissal of an employee,
 * each with the notices sent to the TCK about it and the change still waiting in the queue.
 */
export function staffNoticeRows(e: EmployeeDetails, notices: EmployeeNotice[]): StaffNoticeRow[] {
  const pending = (e.changes ?? []).filter((c) => !c.letter && !c.skipped);
  const ofType = (t: StaffNoticeRow['type']) => notices.filter((n) => n.changeType === t);
  const queued = (t: StaffNoticeRow['type'], date?: string | null) =>
    pending.find((c) => c.type === t && (!date || c.effectiveDate === date)) ??
    pending.find((c) => c.type === t);
  const rows: StaffNoticeRow[] = [];

  if (e.hireDate) {
    const q = queued('HIRE');
    rows.push({
      key: 'HIRE',
      type: 'HIRE',
      title: 'Прийняття на роботу',
      date: e.hireDate,
      detail: detail(
        order(e.hireOrderDocName, e.hireOrderNumber, e.hireOrderDate),
        firstPosition(e),
      ),
      notices: ofType('HIRE'),
      pendingId: q?.id ?? null,
      overdue: !!q?.overdue,
    });
  }

  const transfers = [...(e.positions ?? [])]
    .sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
    .slice(1);
  const positionNotices = ofType('POSITION');
  const used = new Set<string>();
  transfers.forEach((p, i) => {
    const matched = positionNotices.filter(
      (n) => !used.has(n.id) && (n.effectiveDate === p.since || transfers.length === 1),
    );
    matched.forEach((n) => used.add(n.id));
    const q = queued('POSITION', p.since);
    rows.push({
      key: `POSITION-${i}`,
      type: 'POSITION',
      title: 'Переведення',
      date: p.since,
      detail: detail(order(p.orderDocName, p.orderNumber, p.orderDate), p.position),
      notices: matched,
      pendingId: q?.id ?? null,
      overdue: !!q?.overdue,
    });
  });
  // a transfer known only from a notice or the queue (no history of positions in the card)
  const leftover = positionNotices.filter((n) => !used.has(n.id));
  const queuedTransfer = !transfers.length ? queued('POSITION') : undefined;
  if (leftover.length || queuedTransfer) {
    rows.push({
      key: 'POSITION-x',
      type: 'POSITION',
      title: 'Переведення',
      date: queuedTransfer?.effectiveDate ?? leftover[0]?.effectiveDate ?? e.positionSince,
      detail: detail(queuedTransfer?.newValue ?? e.position),
      notices: leftover,
      pendingId: queuedTransfer?.id ?? null,
      overdue: !!queuedTransfer?.overdue,
    });
  }

  if (e.dismissalDate) {
    const q = queued('DISMISSAL');
    rows.push({
      key: 'DISMISSAL',
      type: 'DISMISSAL',
      title: 'Звільнення',
      date: e.dismissalDate,
      detail: order(e.dismissalOrderDocName, e.dismissalOrderNumber, e.dismissalOrderDate),
      notices: ofType('DISMISSAL'),
      pendingId: q?.id ?? null,
      overdue: !!q?.overdue,
    });
  }
  return rows;
}

function firstPosition(e: EmployeeDetails): string {
  const first: EmployeePosition | undefined = [...(e.positions ?? [])].sort((a, b) =>
    (a.since ?? '').localeCompare(b.since ?? ''),
  )[0];
  return first?.position ?? e.position;
}

/** The number and the date of a notice go together: both or none. '' — nothing to say. */
export function staffNoticeError(draft: StaffNoticeDraft): string {
  const number = draft.number.trim();
  if (number && !draft.date) return 'Вкажіть дату повідомлення';
  if (!number && draft.date) return 'Вкажіть номер повідомлення';
  if (number.length > 50) return 'Номер — не більше 50 символів';
  return '';
}

/**
 * The notice about the hiring or the dismissal typed in the card form, as a notice sent outside the system:
 * it reports the change of the same type still waiting in the queue (that one leaves the queue).
 * null — nothing typed, or the event has no date.
 */
export function staffNoticeRequest(
  e: EmployeeDetails,
  type: 'HIRE' | 'DISMISSAL',
  draft: StaffNoticeDraft,
): ExternalNoticeRequest | null {
  const number = draft.number.trim();
  const effectiveDate = type === 'HIRE' ? e.hireDate : e.dismissalDate;
  if (!number || !draft.date || !effectiveDate) return null;
  const pending = (e.changes ?? []).filter((c) => c.type === type && !c.letter && !c.skipped);
  return {
    employeeId: e.id,
    number,
    date: draft.date,
    changeType: type,
    effectiveDate,
    description:
      type === 'HIRE'
        ? `про прийняття на посаду ${firstPosition(e)}`.trim()
        : 'про звільнення з роботи',
    changeIds: pending.map((c) => c.id),
  };
}

/** How far the hand-over of a letter is proven. */
export function deliveryState(l: DeliveryInfo): DeliveryState {
  if (l.status !== 'SENT') return 'draft';
  if (l.receivedNumber || l.receivedDate) return 'received';
  return l.proofCount ? 'proof' : 'sent';
}

/** «Укрпошта · RR123456789UA» — the way and the tracking number (empty when the way is not known). */
export function deliveryMethodText(l: DeliveryInfo): string {
  if (!l.sentMethod) return '';
  return [SENT_METHODS[l.sentMethod].short, l.sentTrack].filter(Boolean).join(' · ');
}

/** «вх. № 4512 від 25.11.2026» — how the TCK registered the letter. */
export function receivedText(l: DeliveryInfo): string {
  if (!l.receivedNumber && !l.receivedDate) return '';
  return [
    l.receivedNumber ? `вх. № ${l.receivedNumber}` : 'отримано',
    l.receivedDate ? `від ${isoToDisplay(l.receivedDate)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The form of a letter already handed over (for editing its details). */
export function deliveryForm(l: LetterDetails): DeliveryForm {
  return {
    method: l.sentMethod ?? '',
    track: l.sentTrack ?? '',
    sentDate: '',
    receivedNumber: l.receivedNumber ?? '',
    receivedDate: l.receivedDate ?? '',
  };
}

/** «Позначити переданим»: the way is required; the date only when it was handed over on another day. */
export function markSentRequest(form: DeliveryForm, today: string): MarkSentRequest | null {
  if (!form.method) return null;
  const track = SENT_METHODS[form.method].trackLabel ? form.track.trim() : '';
  return {
    method: form.method,
    ...(track ? { track } : {}),
    ...(form.sentDate && form.sentDate !== today ? { sentDate: form.sentDate } : {}),
  };
}

/** Only what changed in the delivery details of a letter. */
export function deliveryUpdate(form: DeliveryForm, l: LetterDetails): DeliveryUpdate {
  const body: DeliveryUpdate = {};
  if (form.method && form.method !== l.sentMethod) body.method = form.method;
  const track = form.method && !SENT_METHODS[form.method].trackLabel ? '' : form.track.trim();
  if (track !== (l.sentTrack ?? '')) body.track = track;
  if (form.receivedNumber.trim() !== (l.receivedNumber ?? ''))
    body.receivedNumber = form.receivedNumber.trim();
  if ((form.receivedDate || null) !== (l.receivedDate ?? null))
    body.receivedDate = form.receivedDate || null;
  return body;
}
