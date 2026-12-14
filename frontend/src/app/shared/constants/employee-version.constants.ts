import type { UiBadgeTone, UiSegmentOption } from '@mr/ui';
import type { VersionSource, VersionViewMode } from '../interfaces/employee-version.interface';

/**
 * Fields whose change the TCK is notified about (surname, name, patronymic, the passport, the addresses,
 * the position): restoring one of them asks for the date and the grounds, as a save of the card does.
 */
export const TCK_NOTICE_FIELDS: ReadonlySet<string> = new Set([
  'lastName',
  'firstName',
  'middleName',
  'registeredAddress',
  'actualAddress',
  'passportType',
  'passportSeries',
  'passportNumber',
  'passportIssuedBy',
  'passportIssuedAt',
  'positions',
  'position',
]);

export const VERSION_SOURCE_TONES: Record<VersionSource, UiBadgeTone> = {
  BASELINE: 'neutral',
  CREATE: 'ok',
  IMPORT: 'info',
  UPDATE: 'brand',
  DISMISS: 'danger',
  RESTORE: 'warning',
};

export const VERSION_VIEW_MODES: UiSegmentOption<VersionViewMode>[] = [
  { value: 'all', label: 'Уся картка' },
  { value: 'diff', label: 'Лише відмінності' },
];

export const RESTORE_REASON_MAX = 500;
export const RESTORE_BASIS_MAX = 500;
