import type { VersionCard, VersionField } from '../interfaces/employee-version.interface';
import {
  changedFieldsText,
  differingRows,
  needsTckNotice,
  restorableRows,
  restorePayload,
  versionAuthor,
  versionBannerTitle,
  visibleSections,
} from './employee-version.utils';

const row = (over: Partial<VersionField>): VersionField => ({
  field: 'phone',
  label: 'Телефон',
  value: '',
  current: '',
  changed: false,
  restorable: false,
  ...over,
});

const card = (over: Partial<VersionCard> = {}): VersionCard => ({
  employeeId: 'e1',
  fullName: 'Вигаданий Петро Іванович',
  version: {
    id: 'v1',
    number: 1,
    source: 'CREATE',
    sourceLabel: 'Створено картку',
    effectiveDate: '2026-10-01',
    basis: '',
    reason: '',
    restoredFromNumber: null,
    changedFields: [],
    createdAt: '2026-10-01T08:00:00Z',
    createdByName: 'Кадровик Вигаданий',
    current: false,
  },
  asOf: '2026-10-15',
  exact: true,
  sections: [
    {
      title: 'Особисті дані',
      rows: [
        row({
          field: 'lastName',
          label: 'Прізвище',
          value: 'Вигаданий',
          current: 'Тестовий',
          changed: true,
          restorable: true,
        }),
        row({ field: 'firstName', label: 'Ім’я', value: 'Петро', current: 'Петро' }),
      ],
    },
    {
      title: 'Робота',
      rows: [
        row({
          field: 'legalEntityId',
          label: 'Юридична особа',
          value: 'ТОВ «А»',
          current: 'ТОВ «Б»',
          changed: true,
        }),
      ],
    },
    {
      title: 'Примітки',
      rows: [row({ field: 'notes', label: 'Примітки', value: 'текст', current: 'текст' })],
    },
  ],
  differences: 2,
  changes: [],
  previousNumber: null,
  ...over,
});

describe('employee-version.utils', () => {
  it('відмінності й те, що можна повернути', () => {
    expect(differingRows(card()).map((r) => r.field)).toEqual(['lastName', 'legalEntityId']);
    expect(restorableRows(card()).map((r) => r.field)).toEqual(['lastName']);
    expect(differingRows(null)).toEqual([]);
  });

  it('«Лише відмінності» ховає незмінені рядки й порожні розділи', () => {
    expect(visibleSections(card(), 'all')).toHaveLength(3);
    const diff = visibleSections(card(), 'diff');
    expect(diff.map((s) => s.title)).toEqual(['Особисті дані', 'Робота']);
    expect(diff[0]?.rows.map((r) => r.field)).toEqual(['lastName']);
  });

  it('дату й підставу питаємо лише для даних, про які повідомляють ТЦК', () => {
    expect(needsTckNotice(['phone', 'notes'])).toBe(false);
    expect(needsTckNotice(['phone', 'registeredAddress'])).toBe(true);
    expect(needsTckNotice(new Set(['positions']))).toBe(true);
  });

  it('запит на повернення: причина без пробілів; дата й підстава — лише коли потрібні', () => {
    const form = {
      reason: '  Помилка  ',
      effectiveDate: '2026-11-20',
      basis: ' наказ № 5 ',
      notify: true,
    };
    expect(restorePayload(form, ['phone'])).toEqual({ fields: ['phone'], reason: 'Помилка' });
    expect(restorePayload(form, ['lastName'])).toEqual({
      fields: ['lastName'],
      reason: 'Помилка',
      changeMeta: { effectiveDate: '2026-11-20', basis: 'наказ № 5', notify: true },
    });
    expect(restorePayload({ ...form, basis: ' ', notify: false }, ['lastName']).changeMeta).toEqual(
      {
        effectiveDate: '2026-11-20',
        basis: undefined,
        notify: false,
      },
    );
  });

  it('заголовок банера: дата, найдавніша версія або номер версії', () => {
    expect(versionBannerTitle(card())).toBe('Дані станом на 15.10.2026 — лише перегляд');
    expect(versionBannerTitle(card({ exact: false, asOf: '2025-01-01' }))).toContain(
      'На 01.01.2025 збережених даних ще немає',
    );
    expect(versionBannerTitle(card({ asOf: null }))).toBe('Версія № 1 — лише перегляд');
  });

  it('автор версії та скорочений перелік полів', () => {
    expect(versionAuthor(card().version)).toBe('Кадровик Вигаданий');
    expect(versionAuthor({ ...card().version, createdByName: '', source: 'BASELINE' })).toBe(
      'система',
    );
    expect(changedFieldsText(['Прізвище', 'Телефон'])).toBe('Прізвище, Телефон');
    expect(changedFieldsText(['А', 'Б', 'В', 'Г', 'Ґ'])).toBe('А, Б, В і ще 2');
  });
});
