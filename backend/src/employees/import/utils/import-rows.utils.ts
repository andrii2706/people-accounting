import { matchTck } from '../../../military/tck-match.js';
/**
 * Converts raw cells into CreateEmployeeDto values and validates them with the same rules
 * as the employee form (class-validator DTO + the cross-field rules of the form).
 */
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { flattenValidationErrors } from '../../../common/validators/validators.js';
import { MILITARY_DOCUMENT_TYPES } from '../../../military/dictionaries.js';
import { AFTER_BIRTH_DATES, MESSAGE, isElectronicDocType, splitDocNumber } from '../../../military/employee-rules.js';
import { RANKS } from '../../../military/ranks.js';
import { vosCut, vosForRank } from '../../../military/utils/vos.utils.js';
import type { CompositionKey, RankRef } from '../../../shared/interfaces/dictionary.interface.js';
import { CreateEmployeeDto } from '../../employees.dto.js';
import { columnForHeader, normalizeKey } from './import-columns.utils.js';
import type { FieldError } from '../../../shared/interfaces/common.interface.js';
import type {
  ColumnMappingResult,
  ConvertedRows,
  ImportContext,
  ImportValues,
  ParsedRank,
  RawCell,
  RawTable,
} from '../../../shared/interfaces/import.interface.js';
import { IMPORT_DOC_FIELDS } from '../import.constants.js';
import { IMPORT_NO } from '../import.constants.js';
import { IMPORT_YES } from '../import.constants.js';

const str = (v: RawCell): string => {
  if (v === null) return '';
  if (v instanceof Date) return isoOf(v);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v).replace(/\s+/g, ' ').trim();
};

const isoOf = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

/** Excel date, serial number or text «12.03.1990», «12/03/1990», «1990-03-12», «12.03.90». */
export function parseDate(v: RawCell): string | null | undefined {
  if (v === null || str(v) === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : isoOf(v);
  if (typeof v === 'number') {
    if (v < 1 || v > 80000) return undefined;
    return isoOf(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000));
  }
  const text = str(v).replace(/\s*(р\.?|року)$/i, '');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (m) return checked(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(text);
  if (m) {
    let year = +m[3];
    if (m[3].length === 2) year += year > new Date().getFullYear() % 100 ? 1900 : 2000;
    return checked(year, +m[2], +m[1]);
  }
  return undefined;
}

function checked(y: number, mo: number, d: number): string | undefined {
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return undefined;
  return isoOf(date);
}

function parseBool(v: RawCell): boolean | null | undefined {
  if (typeof v === 'boolean') return v;
  const key = normalizeKey(str(v));
  if (!key) return null;
  if (IMPORT_YES.has(key)) return true;
  if (IMPORT_NO.has(key)) return false;
  return undefined;
}

function parseGender(v: RawCell): 'M' | 'F' | null | undefined {
  const key = normalizeKey(str(v));
  if (!key) return null;
  if (/^(ч|чол|чоловіча|чоловік|m|male|м|муж)/.test(key)) return 'M';
  if (/^(ж|жін|жіноча|жінка|f|female)/.test(key)) return 'F';
  return undefined;
}

/** Gender by the patronymic: -ович/-йович → M, -івна/-ївна/-ична → F. */
function genderByMiddleName(middleName: string): 'M' | 'F' | null {
  const m = middleName.toLowerCase();
  if (/(вич|ич)$/.test(m)) return 'M';
  if (/(вна|ична|івна|ївна)$/.test(m)) return 'F';
  return null;
}

/**
 * Title → rank: the current titles first; an old title (рядовий, прапорщик, мічман…) becomes its old rank, not the
 * equivalent — the documents print it as it is. A title that is both (матрос) stays the current one;
 * «Інше звання» is never matched — an unknown title is an issue to fix by hand.
 */
const RANK_INDEX = new Map<string, ParsedRank>();
for (const r of RANKS.filter((rank) => !rank.custom)) {
  const set = (title: string, navy: boolean) => {
    if (!RANK_INDEX.has(normalizeKey(title))) RANK_INDEX.set(normalizeKey(title), { code: r.code, navy });
  };
  set(r.army, false);
  if (r.navy !== r.army) set(r.navy, true);
}
RANK_INDEX.set(normalizeKey('генерал армії'), RANK_INDEX.get(normalizeKey('генерал армії України'))!);
RANK_INDEX.set('без звання', { code: 0, navy: false });

function parseRank(v: RawCell): ParsedRank | null | undefined {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 22) return { code: v, navy: false };
  const key = normalizeKey(str(v))
    // \b does not work with Cyrillic — the suffixes are matched after a space
    .replace(/\s(запасу|у запасі|в запасі|резерву|у відставці|медичної служби|юстиції)(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!key || key === '-' || key === '—') return null;
  return RANK_INDEX.get(key);
}

function parsePassportType(v: RawCell): 'ID_CARD' | 'BOOK' | null | undefined {
  const key = normalizeKey(str(v));
  if (!key) return null;
  if (/id|айді|картк/.test(key)) return 'ID_CARD';
  if (/книж|book|паперов/.test(key)) return 'BOOK';
  return undefined;
}

const DOC_TYPES = MILITARY_DOCUMENT_TYPES.map((t) => [normalizeKey(t), t] as const);
function parseMilitaryDocType(v: RawCell): string | null {
  const key = normalizeKey(str(v));
  if (!key) return null;
  if (isElectronicDocType(key)) return 'військово-обліковий документ в електронній формі';
  if (/тимчасов/.test(key)) return 'тимчасове посвідчення військовозобов’язаного';
  if (/офіцер/.test(key)) return 'посвідчення особи офіцера';
  if (/припис/.test(key)) return 'посвідчення про приписку до призовної дільниці';
  if (/квиток/.test(key)) return 'військовий квиток';
  return DOC_TYPES.find(([k]) => k === key)?.[1] ?? str(v);
}

export function mapColumns(headers: string[]): ColumnMappingResult {
  const used = new Set<string>();
  const columns = headers.map((h) => {
    const column = h ? columnForHeader(h) : undefined;
    if (!column || used.has(column.field)) return undefined; // the first column with this meaning wins
    used.add(column.field);
    return column;
  });
  return {
    columns,
    mapping: headers
      .map((header, i) => ({ header, field: columns[i]?.field ?? null, label: columns[i]?.header ?? null }))
      .filter((m) => m.header),
  };
}

export function convertRows(table: RawTable, ctx: ImportContext): ConvertedRows {
  const { mapping, columns } = mapColumns(table.headers);
  const rows = table.rows.map(({ rowNumber, cells }) => {
    const values: ImportValues = {};
    const issues: FieldError[] = [];
    const issue = (field: string, message: string) => issues.push({ field, message });
    let docTypeText = '';

    columns.forEach((column, i) => {
      if (!column) return;
      const cell = cells[i] ?? null;
      const text = str(cell);
      const { field } = column;
      switch (column.kind) {
        case 'text':
          // a VOS stored as a number in Excel loses the leading zero of officer codes: 21101 → 021101
          if (field === 'vos' && typeof cell === 'number' && /^\d{5}$/.test(text))
            values[field] = text.padStart(6, '0');
          else if (text) values[field] = text;
          break;
        case 'upper':
          if (text) values[field] = text.toUpperCase().replace(/\s/g, '');
          break;
        case 'digits': {
          if (!text) break;
          let digits = text.replace(/[\s-]/g, '');
          if (field === 'rnokpp' && typeof cell === 'number' && digits.length < 10) digits = digits.padStart(10, '0');
          values[field] = digits;
          break;
        }
        case 'date': {
          if (field === 'deferralUntil' && /мобіліз/i.test(text)) {
            values.deferralUntilMobilizationEnd = true;
            break;
          }
          const date = parseDate(cell);
          if (date === undefined) issue(field, `Не вдалося розпізнати дату «${text}» (очікується ДД.ММ.РРРР)`);
          else if (date) values[field] = date;
          break;
        }
        case 'gender': {
          const g = parseGender(cell);
          if (g === undefined) issue(field, `Невідома стать «${text}» (чоловіча / жіноча)`);
          else if (g) values[field] = g;
          break;
        }
        case 'bool': {
          const b = parseBool(cell);
          if (b === undefined && field === 'militaryRegistered') {
            // 1C often puts the TCK into «Військовий облік»: a filled cell means the person is registered
            values.militaryRegistered = true;
            const id = matchTck(text, ctx.tcks);
            if (id && !values.tckId) values.tckId = id;
            break;
          }
          if (b === undefined) issue(field, `Очікується «так» або «ні», а не «${text}»`);
          else if (b !== null) values[field] = b;
          break;
        }
        case 'rank': {
          const rank = parseRank(cell);
          if (rank === undefined) issue('rankCode', `Невідоме звання «${text}»`);
          else if (rank) {
            values.rankCode = rank.code;
            if (rank.navy) values.navy = true;
          }
          break;
        }
        case 'tck': {
          // not found in the directory — the field stays empty (it can be chosen later), no error
          const id = matchTck(text, ctx.tcks);
          if (id) values.tckId = id;
          break;
        }
        case 'passportType': {
          const t = parsePassportType(cell);
          if (t === undefined) issue(field, `Невідомий тип паспорта «${text}» (ID-картка / книжечка)`);
          else if (t) values[field] = t;
          break;
        }
        case 'militaryDocType': {
          const t = parseMilitaryDocType(cell);
          if (t) values[field] = t;
          docTypeText = text;
          break;
        }
        case 'fullName': {
          const [last, first, ...middle] = text.split(' ');
          if (last && values.lastName === undefined) values.lastName = last;
          if (first && values.firstName === undefined) values.firstName = first;
          if (middle.length && values.middleName === undefined) values.middleName = middle.join(' ');
          break;
        }
        case 'passport': {
          const compact = text.replace(/[\s№-]/g, '').toUpperCase();
          const book = /^([А-ЩЬЮЯҐЄІЇ]{2})(\d{6})$/u.exec(compact);
          if (book) Object.assign(values, { passportType: 'BOOK', passportSeries: book[1], passportNumber: book[2] });
          else if (/^\d{9}$/.test(compact)) Object.assign(values, { passportType: 'ID_CARD', passportNumber: compact });
          else if (text)
            issue('passportNumber', `Не вдалося розібрати паспорт «${text}» (АА 123456 або 9 цифр ID-картки)`);
          break;
        }
      }
    });

    if (values.gender === undefined && !issues.some((i) => i.field === 'gender')) {
      const g = genderByMiddleName(String(values.middleName ?? ''));
      if (g) values.gender = g;
    }
    // men are on military registration by default; an explicit «ні» in the file is kept
    if (values.militaryRegistered === undefined && values.gender === 'M') values.militaryRegistered = true;
    // TCK from «Ким виданий ВОД» when the TCK column is empty or not recognised
    if (!values.tckId && values.militaryDocIssuedBy) {
      const id = matchTck(String(values.militaryDocIssuedBy), ctx.tcks);
      if (id) values.tckId = id;
    }
    normalizeMilitaryDoc(values, docTypeText);
    if (values.passportType === undefined && values.passportNumber) {
      values.passportType = values.passportSeries || /^\d{6}$/.test(String(values.passportNumber)) ? 'BOOK' : 'ID_CARD';
    }
    return { rowNumber, values, issues };
  });
  return { mapping, rows };
}

/**
 * Electronic document (єВОД, Резерв+) has no series or number — they are dropped.
 * Paper document: «АА № 123456» in the number column is split into series and number;
 * when the number column is empty, the number is taken from the type cell («військовий квиток АА 123456»).
 */
export function normalizeMilitaryDoc(values: ImportValues, docTypeText = ''): void {
  if (isElectronicDocType(String(values.militaryDocType ?? ''))) {
    delete values.militaryDocNumber;
    delete values.militaryDocSeries;
    return;
  }
  let raw = String(values.militaryDocNumber ?? '').trim();
  if (!raw && docTypeText) raw = /(?:\p{L}{1,3}\s*)?№?\s*\d[\d\s]{4,}\d?\s*$/u.exec(docTypeText)?.[0]?.trim() ?? '';
  if (!raw) return;
  const { series, number } = splitDocNumber(raw);
  values.militaryDocNumber = number;
  if (series && !values.militaryDocSeries) values.militaryDocSeries = series;
}

const DOC_FIELD_BY_KEY = Object.fromEntries(Object.entries(IMPORT_DOC_FIELDS).map(([flat, key]) => [key, flat]));

/** Row values → CreateEmployeeDto (the flat document fields become militaryDocuments[0]). */
export function toDtoValues(values: ImportValues): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  const doc: Record<string, unknown> = {};
  for (const [flat, key] of Object.entries(IMPORT_DOC_FIELDS)) {
    if (flat in out) {
      doc[key] = out[flat];
      delete out[flat];
    }
  }
  if (Object.keys(doc).length) out.militaryDocuments = [doc];
  return out;
}

/**
 * A VOS longer than the rank allows (a soldier's «999097» from 1C) is cut to its first 3 characters, not rejected;
 * returns the note for the preview, or null when nothing was cut.
 */
export function cutImportVos(values: ImportValues): FieldError | null {
  const vos = typeof values.vos === 'string' || typeof values.vos === 'number' ? String(values.vos) : '';
  const rank: RankRef = {
    rankCode: typeof values.rankCode === 'number' ? values.rankCode : null,
    rankCustomComposition: (values.rankCustomComposition as CompositionKey | null | undefined) ?? null,
  };
  if (!vosCut(vos, rank)) return null;
  const short = vosForRank(vos, rank);
  values.vos = short;
  return {
    field: 'vos',
    message: `ВОС «${vos.trim()}» скорочено до «${short}»: для рядового, сержантського і старшинського складу — лише перші 3 цифри`,
  };
}

/** The same checks as the employee form; returns errors bound to fields. */
export async function validateValues(values: ImportValues): Promise<FieldError[]> {
  const dto = plainToInstance(CreateEmployeeDto, toDtoValues(values));
  const errors = flattenValidationErrors(await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).map(
    (e) => {
      const m = /^militaryDocuments\.0\.(\w+)$/.exec(e.field);
      return m && DOC_FIELD_BY_KEY[m[1]] ? { ...e, field: DOC_FIELD_BY_KEY[m[1]] } : e;
    },
  );
  if (!values.gender && !errors.some((e) => e.field === 'gender'))
    errors.push({ field: 'gender', message: 'Вкажіть стать' });

  const rank = values.rankCode;
  // cross-field rules of the form (employee-form.component.ts)
  // TCK is not required on import: if it is not in the directory, the field stays empty and can be chosen later
  if (values.reserved === true && rank !== 0 && !values.reservationUntil) {
    errors.push({ field: 'reservationUntil', message: 'Вкажіть строк бронювання' });
  }
  const conscription = String(values.deferralConscriptionBasis ?? '').trim();
  const mobilization = String(values.deferralMobilizationBasis ?? '').trim();
  if (values.reserved === true && (conscription || mobilization || values.deferralUntil)) {
    errors.push({ field: 'deferralMobilizationBasis', message: 'Заброньований працівник не може мати відстрочку' });
  } else if (conscription && mobilization) {
    errors.push({
      field: 'deferralMobilizationBasis',
      message: 'Оберіть один вид відстрочки: від строкової служби або від мобілізації',
    });
  }
  const hasDeferral = !!(conscription || mobilization || values.deferralUntil || values.deferralUntilMobilizationEnd);
  if (values.nextVlkDate && (values.reserved === true || !hasDeferral)) {
    errors.push({
      field: 'nextVlkDate',
      message: 'Дата наступного ВЛК — лише для працівників з відстрочкою (без бронювання)',
    });
  }
  const birth = values.birthDate as string | undefined;
  if (birth) {
    for (const key of AFTER_BIRTH_DATES) {
      const value = values[key] as string | undefined;
      if (value && value < birth) errors.push({ field: key, message: MESSAGE.beforeBirth });
    }
  }
  return errors;
}

export const fullNameOf = (v: ImportValues) => [v.lastName, v.firstName, v.middleName].filter(Boolean).join(' ');
