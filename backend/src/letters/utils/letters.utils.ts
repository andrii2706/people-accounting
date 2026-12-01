import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EmployeeChange } from '../../employees/entities/employee-change.entity.js';

/** "2 працівники", "5 працівників", "21 працівник" — Ukrainian plural forms. */
export function employeesCount(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? 'працівник'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'працівники'
        : 'працівників';
  return `${n} ${word}`;
}

/** Splits the pending changes of one person into notices: hiring, combined data changes, dismissal. */
export function noticeBatches(changes: EmployeeChange[]): EmployeeChange[][] {
  const hires = changes.filter((c) => c.type === 'HIRE').map((c) => [c]);
  const data = changes.filter((c) => c.type !== 'HIRE' && c.type !== 'DISMISSAL');
  const dismissals = changes.filter((c) => c.type === 'DISMISSAL').map((c) => [c]);
  return [...hires, ...(data.length ? [data] : []), ...dismissals];
}

/** ?ids=<uuid>,<uuid> of the letters. */
export function letterIds(ids: string | undefined): string[] {
  const list = (ids ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.some((id) => !isUUID(id))) throw new BadRequestException('ids: очікуються UUID листів через кому');
  return list;
}

/** A safe display name for a proof file: no path, no control characters, at most 200 characters. */
export function proofFileName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  if (!clean) return 'підтвердження';
  if (clean.length <= 200) return clean;
  const ext = /\.[a-z0-9]{1,5}$/i.exec(clean)?.[0] ?? '';
  return clean.slice(0, 200 - ext.length) + ext;
}
