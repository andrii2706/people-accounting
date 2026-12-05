import { describe, expect, it } from 'vitest';
import { canManage, issuableRoles, normalizeModules, roleEntityProblem } from './user-policy.utils.js';

const A = 'a0000000-0000-4000-8000-000000000001';
const B = 'b0000000-0000-4000-8000-000000000002';

describe('ролі й юрособи', () => {
  it('головний адмін керує всіма й видає будь-яку роль', () => {
    expect(canManage({ role: 'ADMIN', legalEntityId: null }, { role: 'ENTITY_ADMIN', legalEntityId: B })).toBe(true);
    expect(issuableRoles({ role: 'ADMIN' })).toContain('ENTITY_ADMIN');
  });

  it('адмін юрособи й директор — лише кадровиків і директорів своєї юрособи', () => {
    for (const role of ['ENTITY_ADMIN', 'DIRECTOR'] as const) {
      const actor = { role, legalEntityId: A };
      expect(canManage(actor, { role: 'HR', legalEntityId: A })).toBe(true);
      expect(canManage(actor, { role: 'DIRECTOR', legalEntityId: A })).toBe(true);
      expect(canManage(actor, { role: 'ENTITY_ADMIN', legalEntityId: A })).toBe(false);
      expect(canManage(actor, { role: 'HR', legalEntityId: B })).toBe(false);
      expect(issuableRoles(actor)).toEqual(['HR', 'DIRECTOR', 'ACCOUNTANT']);
    }
  });

  it('бухгалтер: його видають і ним керують адмін юрособи, директор і головний адмін — лише у своїй юрособі', () => {
    for (const role of ['ENTITY_ADMIN', 'DIRECTOR'] as const) {
      const actor = { role, legalEntityId: A };
      expect(canManage(actor, { role: 'ACCOUNTANT', legalEntityId: A })).toBe(true);
      expect(canManage(actor, { role: 'ACCOUNTANT', legalEntityId: B })).toBe(false);
    }
    expect(issuableRoles({ role: 'ADMIN' })).toContain('ACCOUNTANT');
    expect(canManage({ role: 'ADMIN', legalEntityId: null }, { role: 'ACCOUNTANT', legalEntityId: B })).toBe(true);
    // the accountant manages nobody, not even another accountant
    expect(canManage({ role: 'ACCOUNTANT', legalEntityId: A }, { role: 'ACCOUNTANT', legalEntityId: A })).toBe(false);
    expect(canManage({ role: 'ACCOUNTANT', legalEntityId: A }, { role: 'HR', legalEntityId: A })).toBe(false);
  });

  it('кадровик не керує користувачами', () => {
    expect(canManage({ role: 'HR', legalEntityId: A }, { role: 'HR', legalEntityId: A })).toBe(false);
  });

  it('юрособа відповідно до ролі', () => {
    expect(roleEntityProblem('ADMIN', A)).not.toBeNull();
    expect(roleEntityProblem('HR', null)).toBe('Оберіть юридичну особу');
    expect(roleEntityProblem('ENTITY_ADMIN', null)).toBe('Оберіть юридичну особу');
    expect(roleEntityProblem('DIRECTOR', null)).toBeNull();
    expect(roleEntityProblem('HR', A)).toBeNull();
    // the accountant belongs to one legal entity — never without it
    expect(roleEntityProblem('ACCOUNTANT', null)).toBe('Оберіть юридичну особу');
    expect(roleEntityProblem('ACCOUNTANT', A)).toBeNull();
  });
});

describe('normalizeModules', () => {
  it('keeps known applications in the order of the domain, without repeats', () => {
    expect(normalizeModules(['kadry', 'oblik', 'kadry', 'nonsense'])).toEqual(['oblik', 'kadry']);
  });

  it('nothing chosen — «Військовий облік»', () => {
    expect(normalizeModules([])).toEqual(['oblik']);
    expect(normalizeModules(undefined)).toEqual(['oblik']);
  });
});
