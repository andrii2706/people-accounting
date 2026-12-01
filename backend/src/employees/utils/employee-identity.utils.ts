import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import { fieldErrors } from '../../common/validators/validators.js';
import type { Employee } from '../entities/employee.entity.js';
import { IDENTITY_FIELDS, IDENTITY_LOCKED } from '../employees.constants.js';

/**
 * The personnel number, the RNOKPP and the date of birth identify the person: once the card exists they are
 * not edited with the rest of the card (a typo is corrected by an administrator).
 */
export function assertIdentityKept(
  employee: Pick<Employee, (typeof IDENTITY_FIELDS)[number]>,
  data: Partial<Record<(typeof IDENTITY_FIELDS)[number], unknown>>,
  user: Pick<AuthUser, 'role'>,
) {
  if (user.role === 'ADMIN') return;
  const changed = IDENTITY_FIELDS.filter((key) => {
    const next = data[key];
    if (next === undefined) return false;
    const norm = (v: unknown) => (v == null ? '' : String(v).trim());
    return norm(next) !== norm(employee[key]);
  });
  if (changed.length) throw fieldErrors(changed.map((field) => ({ field, message: IDENTITY_LOCKED })));
}
