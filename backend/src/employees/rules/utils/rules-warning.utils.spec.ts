import { describe, expect, it } from 'vitest';
import { person } from '../../../../test/fixtures.js';
import type { Employee } from '../../entities/employee.entity.js';
import { deriveEmployee } from '../../utils/employee-view.utils.js';
import { RULES_NOT_ACKNOWLEDGED } from '../employee-rules.constants.js';
import { needsRulesAcknowledgement } from './employee-rules.utils.js';

const DATE = '2026-12-14';
const card = (over: Record<string, unknown> = {}) =>
  person({ rulesAcknowledgedAt: null, tckId: 't1', ...over }) as unknown as Employee;
const codes = (e: Employee) => deriveEmployee(e, DATE).warnings.map((w) => w.code);

describe('попередження RULES_NOT_ACKNOWLEDGED (п. 34)', () => {
  it('працює, на обліку, без дати ознайомлення — попередження з посиланням на п. 34', () => {
    const w = deriveEmployee(card(), DATE).warnings.find((x) => x.code === RULES_NOT_ACKNOWLEDGED);
    expect(w?.level).toBe('warning');
    expect(w?.message).toContain('п. 34');
    expect(w?.message).toContain('правилами військового обліку');
  });

  it('з датою ознайомлення — немає', () => {
    expect(codes(card({ rulesAcknowledgedAt: '2026-01-10' }))).not.toContain(RULES_NOT_ACKNOWLEDGED);
  });

  it('не на військовому обліку, звільнений, ще не прийнятий — немає', () => {
    expect(codes(card({ militaryRegistered: false }))).not.toContain(RULES_NOT_ACKNOWLEDGED);
    expect(codes(card({ dismissalDate: '2026-11-30' }))).not.toContain(RULES_NOT_ACKNOWLEDGED);
    expect(codes(card({ hireDate: '2027-01-10' }))).not.toContain(RULES_NOT_ACKNOWLEDGED);
  });

  it('чоловік без звання (не в групі списку) — лише NO_RANK, без попередження про правила', () => {
    const list = codes(card({ rankCode: null }));
    expect(list).toContain('NO_RANK');
    expect(list).not.toContain(RULES_NOT_ACKNOWLEDGED);
  });

  it('жінка на обліку та призовник — теж потребують ознайомлення', () => {
    expect(codes(card({ gender: 'F', rankCode: null }))).toContain(RULES_NOT_ACKNOWLEDGED);
    expect(codes(card({ rankCode: 0, birthDate: '2008-03-01' }))).toContain(RULES_NOT_ACKNOWLEDGED);
  });

  it('мобілізований (на службі) — немає', () => {
    expect(codes(card({ mobilizedAt: '2026-05-01' }))).not.toContain(RULES_NOT_ACKNOWLEDGED);
  });

  it('needsRulesAcknowledgement — те саме правило для аркуша «усі не ознайомлені»', () => {
    expect(needsRulesAcknowledgement(card(), DATE)).toBe(true);
    expect(needsRulesAcknowledgement(card({ rulesAcknowledgedAt: '2026-01-10' }), DATE)).toBe(false);
    expect(needsRulesAcknowledgement(card({ militaryRegistered: false }), DATE)).toBe(false);
  });
});
