import { BadRequestException } from '@nestjs/common';
import { isIsoDate, todayIso } from '../../common/utils/dates.utils.js';
import { LIST_GROUPS, LIST_SECTIONS } from '../../military/dictionaries.js';
import { MESSAGE } from '../../military/employee-rules.js';
import type { ListGroup, ListSection } from '../../shared/interfaces/dictionary.interface.js';

/** ?date= → ISO date (today by default). */
export function parseReportDate(value?: string) {
  if (!value) return todayIso();
  if (!isIsoDate(value)) throw new BadRequestException('date: очікується РРРР-ММ-ДД');
  return value;
}

/** ?date= of a statement made of the cards as they read on it: today by default, never after today (400). */
export function parsePastReportDate(value?: string) {
  const date = parseReportDate(value);
  if (date > todayIso()) throw new BadRequestException(MESSAGE.futureDate);
  return date;
}

/** ?groups=G1,G2 → list groups (all by default). */
export function parseListGroups(value?: string): ListGroup[] {
  if (!value) return LIST_GROUPS;
  const groups = value.split(',').map((g) => g.trim()) as ListGroup[];
  if (groups.some((g) => !LIST_GROUPS.includes(g))) throw new BadRequestException('Невідома група списку');
  return groups;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ?entity=<uuid> → the legal entity id; empty — all legal entities. */
export function parseEntityId(value?: string): string | null {
  if (!value) return null;
  if (!UUID.test(value)) throw new BadRequestException('Некоректна юридична особа');
  return value;
}

/** ?tck=<uuid> → the TCK id; empty — all TCKs. */
export function parseTckId(value?: string): string | null {
  if (!value) return null;
  if (!UUID.test(value)) throw new BadRequestException('Некоректний ТЦК');
  return value;
}

/** ?section=OFFICERS → one list; empty — all four. */
export function parseListSection(value?: string): ListSection | null {
  if (!value) return null;
  if (!LIST_SECTIONS.includes(value as ListSection)) throw new BadRequestException('Невідомий список');
  return value as ListSection;
}
