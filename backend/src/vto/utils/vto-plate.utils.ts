/**
 * Number plates of the vehicles: kept as typed (upper case, no spaces); compared with the Cyrillic look-alike letters
 * read as Latin ones — «АА 1234 ВВ» typed in either layout is one vehicle.
 */
import { PLATE_LOOKALIKES } from '../vto.constants.js';

/** «аа 1234 вв» → «АА1234ВВ»: upper case, no whitespace; the letters themselves are not changed. */
export function normalizePlate(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, '').toUpperCase();
}

/** The key two plates are compared by: normalized, Cyrillic look-alikes as Latin. */
export function plateKey(value: string | null | undefined): string {
  return normalizePlate(value).replace(/[АВЕІКМНОРСТХ]/gu, (ch) => PLATE_LOOKALIKES[ch] ?? ch);
}

/** The same plate, whatever the layout it was typed in (empty plates never match). */
export function samePlate(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = plateKey(a);
  return key !== '' && key === plateKey(b);
}
