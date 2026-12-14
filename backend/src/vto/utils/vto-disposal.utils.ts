/**
 * The notice to the TCK about vehicles that left the enterprise (sold, written off, handed over) — within 7 days of
 * the disposal, p. 15 of the Regulation on the military transport duty (CMU resolution No. 1921). A disposal is
 * reported when a sent letter VTO_DISPOSAL_NOTICE names the vehicle with the same date of disposal.
 */
import { decryptField, encryptField } from '../../common/crypto/field-encryption.js';
import { addDays, formatUa } from '../../common/utils/dates.utils.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { LetterParams } from '../../shared/interfaces/letter.interface.js';
import type {
  VtoDisposalNoticeRef,
  VtoDisposalRef,
  VtoDisposalSnapshot,
  VtoPendingDisposal,
  VtoStatementSnapshot,
  VtoVehicleView,
} from '../../shared/interfaces/vto.interface.js';
import { VTO_DISPOSAL_NOTICE_DAYS, VTO_DISPOSAL_WATCH_DAYS } from '../vto.constants.js';
import type { VtoLetterRow } from './vto-deadline.utils.js';
import { compareVehicles } from './vto-vehicle.utils.js';

type DisposalVehicle = Pick<VtoVehicleView, 'id' | 'disposedAt'>;

/** The last day of the term: the 7th day after the date of disposal. */
export function disposalDueDate(disposedAt: IsoDate): IsoDate {
  return addDays(disposedAt, VTO_DISPOSAL_NOTICE_DAYS);
}

/** «Уявна-100 ВС0001АА»; neither a brand nor a plate — the type. No personal data. */
export function vehicleLabel(v: Pick<VtoVehicleView, 'type' | 'brand' | 'plateNumber'>): string {
  return [v.brand, v.plateNumber].filter(Boolean).join(' ').trim() || v.type;
}

const refsOf = (l: VtoLetterRow): VtoDisposalRef[] => (l.params as LetterParams)?.vtoDisposalRefs ?? [];

/** The letter reports this disposal of the vehicle (a later correction of the date needs a new notice). */
const covers = (l: VtoLetterRow, v: DisposalVehicle) =>
  !!v.disposedAt && refsOf(l).some((r) => r.vehicleId === v.id && r.disposedAt === v.disposedAt);

/** A sent notice reports the disposal. */
export function disposalReported(v: DisposalVehicle, letters: VtoLetterRow[]): boolean {
  return letters.some((l) => l.status === 'SENT' && covers(l, v));
}

/** The notice the table links to: the sent one, otherwise the latest draft; null — none formed. */
export function disposalNoticeOf(v: DisposalVehicle, letters: VtoLetterRow[]): VtoDisposalNoticeRef | null {
  const mine = letters
    .filter((l) => covers(l, v))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  const pick = mine.find((l) => l.status === 'SENT') ?? mine[0];
  return pick ? { id: pick.id, number: pick.number, date: pick.date, status: pick.status } : null;
}

/** The vehicles with their notices and — while none is sent — the last day of the term. */
export function withDisposalNotices(vehicles: VtoVehicleView[], letters: VtoLetterRow[]): VtoVehicleView[] {
  return vehicles.map((v) => {
    if (!v.disposedAt) return { ...v, disposalNotice: null, disposalNoticeDue: null };
    const notice = disposalNoticeOf(v, letters);
    return {
      ...v,
      disposalNotice: notice,
      disposalNoticeDue: notice?.status === 'SENT' ? null : disposalDueDate(v.disposedAt),
    };
  });
}

/**
 * The disposals to remind of on the day: taken off the books on or before it, within the last 90 days, and not
 * reported by a sent notice. Overdue — the 7th day has passed.
 */
export function pendingDisposals(
  vehicles: Pick<VtoVehicleView, 'id' | 'legalEntityId' | 'type' | 'brand' | 'plateNumber' | 'disposedAt'>[],
  letters: VtoLetterRow[],
  today: IsoDate,
): VtoPendingDisposal[] {
  const since = addDays(today, -VTO_DISPOSAL_WATCH_DAYS);
  const out: VtoPendingDisposal[] = [];
  for (const v of vehicles) {
    const at = v.disposedAt;
    if (!at || at > today || at < since || disposalReported(v, letters)) continue;
    const dueDate = disposalDueDate(at);
    out.push({
      vehicleId: v.id,
      legalEntityId: v.legalEntityId,
      label: vehicleLabel(v),
      disposedAt: at,
      dueDate,
      overdue: today > dueDate,
    });
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.label.localeCompare(b.label, 'uk'));
}

/** What the notice prints: the vehicles taken off the books, by the date of disposal, then as the table orders them. */
export function buildDisposalSnapshot(
  org: VtoStatementSnapshot['org'],
  tckName: string,
  vehicles: VtoVehicleView[],
): VtoDisposalSnapshot {
  return {
    tckName,
    org,
    vehicles: vehicles
      .filter((v): v is VtoVehicleView & { disposedAt: IsoDate } => !!v.disposedAt)
      .sort((a, b) => a.disposedAt.localeCompare(b.disposedAt) || compareVehicles(a, b))
      .map((v) => ({
        vehicleId: v.id,
        type: v.type,
        brand: v.brand,
        plateNumber: v.plateNumber,
        manufactureYear: v.manufactureYear,
        disposedAt: v.disposedAt,
        basis: v.disposalBasis,
        disposedTo: v.disposedTo,
      })),
  };
}

/** The params of the letter: the snapshot encrypted, the ids and the dates it reports in plain. */
export function sealDisposalSnapshot(
  s: VtoDisposalSnapshot,
): Required<Pick<LetterParams, 'vtoDisposal' | 'vtoDisposalRefs'>> {
  return {
    vtoDisposal: encryptField(JSON.stringify(s)) as string,
    vtoDisposalRefs: s.vehicles.map((v) => ({ vehicleId: v.vehicleId, disposedAt: v.disposedAt })),
  };
}

/** The snapshot of a letter, decrypted; null when the letter has none. */
export function readDisposalSnapshot(
  params: Record<string, unknown> | LetterParams | null | undefined,
): VtoDisposalSnapshot | null {
  const stored = (params as LetterParams | null | undefined)?.vtoDisposal;
  if (!stored) return null;
  if (typeof stored === 'object') return stored;
  const plain = decryptField(stored);
  return plain ? (JSON.parse(plain) as VtoDisposalSnapshot) : null;
}

/** The in-app reminder: the vehicle, the dates, p. 15 — no people. */
export function disposalReminderMessage(p: VtoPendingDisposal): string {
  const what = `${p.label}, знято з обліку ${formatUa(p.disposedAt)}`;
  return p.overdue
    ? `Прострочено повідомлення ТЦК про відчуження транспорту (${what}): строк минув ${formatUa(p.dueDate)}. ` +
        'Сформуйте повідомлення якнайшвидше.'
    : `Повідомте ТЦК про відчуження транспорту (${what}) до ${formatUa(p.dueDate)} — п. 15 Положення про ВТО.`;
}
