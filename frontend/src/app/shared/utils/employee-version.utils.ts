import { TCK_NOTICE_FIELDS } from '../constants/employee-version.constants';
import type {
  RestoreForm,
  RestoreVersionPayload,
  VersionCard,
  VersionField,
  VersionSection,
  VersionSummary,
  VersionViewMode,
} from '../interfaces/employee-version.interface';
import { isoToDisplay } from './date.utils';

/** Every field of the version that differs from the card now, in the order of the card. */
export function differingRows(card: VersionCard | null | undefined): VersionField[] {
  return (card?.sections ?? []).flatMap((s) => s.rows).filter((r) => r.changed);
}

/** The fields offered in «Повернути попередні дані». */
export function restorableRows(card: VersionCard | null | undefined): VersionField[] {
  return differingRows(card).filter((r) => r.restorable);
}

/** The sections to show: the whole card, or only the rows that differ (empty sections are dropped). */
export function visibleSections(
  card: VersionCard | null | undefined,
  mode: VersionViewMode,
): VersionSection[] {
  const sections = card?.sections ?? [];
  if (mode === 'all') return sections;
  return sections
    .map((s) => ({ ...s, rows: s.rows.filter((r) => r.changed) }))
    .filter((s) => s.rows.length > 0);
}

/** Does restoring these fields queue a notice to the TCK (so the date and the grounds are asked)? */
export function needsTckNotice(fields: Iterable<string>): boolean {
  for (const f of fields) if (TCK_NOTICE_FIELDS.has(f)) return true;
  return false;
}

/** The request of the restore window: the chosen fields, the reason and — for TCK data — the date and grounds. */
export function restorePayload(form: RestoreForm, fields: string[]): RestoreVersionPayload {
  const payload: RestoreVersionPayload = { fields, reason: form.reason.trim() };
  if (needsTckNotice(fields)) {
    payload.changeMeta = {
      effectiveDate: form.effectiveDate || undefined,
      basis: form.basis.trim() || undefined,
      notify: form.notify,
    };
  }
  return payload;
}

/** The heading of the banner above a version: which data the user is looking at. */
export function versionBannerTitle(card: VersionCard): string {
  if (card.asOf && !card.exact) {
    return `На ${isoToDisplay(card.asOf)} збережених даних ще немає — показано найдавнішу збережену версію`;
  }
  if (card.asOf) return `Дані станом на ${isoToDisplay(card.asOf)} — лише перегляд`;
  return `Версія № ${card.version.number} — лише перегляд`;
}

/** «Змінено дані · Кадровик Вигаданий» — who saved the version and how. */
export function versionAuthor(v: VersionSummary): string {
  return v.createdByName || (v.source === 'BASELINE' ? 'система' : 'користувач');
}

/** «Прізвище, Телефон і ще 3» — the names of the changed fields, shortened. */
export function changedFieldsText(fields: string[], shown = 3): string {
  if (fields.length <= shown) return fields.join(', ');
  return `${fields.slice(0, shown).join(', ')} і ще ${fields.length - shown}`;
}
