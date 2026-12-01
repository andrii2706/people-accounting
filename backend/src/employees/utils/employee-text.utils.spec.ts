import { describe, expect, it } from 'vitest';
import type { Employee } from '../entities/employee.entity.js';
import { capitalizeName, fixApostropheCase, quotaReason, shortName } from './employee-text.utils.js';

const withPatch = (patch: Partial<Employee>) => ({ ...base, ...patch }) as Employee;
const base = {
  lastName: 'Зразкова',
  firstName: 'марія',
  middleName: 'Іванівна',
  legalEntityId: 'a',
  dismissalDate: null,
  reserved: false,
  hireDate: '2020-01-01',
} as unknown as Employee;

describe('capitalizeName', () => {
  it('велика літера на початку кожної частини подвійного імені чи прізвища', () => {
    expect(capitalizeName('шевченко-ковальська')).toBe('Шевченко-Ковальська');
    expect(capitalizeName('анна марія')).toBe('Анна Марія');
  });

  it('після апострофа літера лишається малою (В’ячеслав, Дар’я, Пап’як)', () => {
    expect(capitalizeName("в'ячеслав")).toBe("В'ячеслав");
    expect(capitalizeName('дар’я')).toBe('Дар’я');
    expect(capitalizeName('пап\u02bcяк')).toBe('Пап\u02bcяк');
    expect(capitalizeName('сем’ян-м’ясоїд')).toBe('Сем’ян-М’ясоїд');
  });

  it('іноземне прізвище з апострофом — з великої після нього (О’Браєн, Д’Артаньян)', () => {
    expect(capitalizeName("о'браєн")).toBe("О'Браєн");
    expect(capitalizeName('д’артаньян')).toBe('Д’Артаньян');
    expect(capitalizeName("В'Ячеслав")).toBe("В'ячеслав");
  });
});

describe('fixApostropheCase', () => {
  it('виправляє збережене раніше «В’Ячеслав», латиницю не чіпає', () => {
    expect(fixApostropheCase("В'Ячеслав")).toBe("В'ячеслав");
    expect(fixApostropheCase('Сем’Ян-М’Ясоїд')).toBe('Сем’ян-М’ясоїд');
    expect(fixApostropheCase("О'Браєн")).toBe("О'Браєн");
    expect(fixApostropheCase('Д’Артаньян')).toBe('Д’Артаньян');
    expect(fixApostropheCase('Петренко')).toBe('Петренко');
  });
});

describe('shortName', () => {
  it('surname and initials', () => {
    expect(shortName(base)).toBe('Зразкова М. І.');
    expect(shortName(withPatch({ middleName: '' }))).toBe('Зразкова М.');
  });
});

describe('quotaReason', () => {
  it('names what moved the quota', () => {
    expect(quotaReason(base, withPatch({ dismissalDate: '2026-11-19' }))).toBe('Звільнено: Зразкова М. І.');
    expect(quotaReason(base, withPatch({ reserved: true }))).toBe('Заброньовано: Зразкова М. І.');
    expect(quotaReason(base, withPatch({ legalEntityId: 'b' }))).toBe('Переведено до іншої юрособи: Зразкова М. І.');
    expect(quotaReason(base, withPatch({ hireDate: '2020-02-01' }))).toBe('Змінено облікові дані: Зразкова М. І.');
  });

  it('nothing for a phone or an address', () => {
    expect(quotaReason(base, withPatch({ phone: '+380000000000' }))).toBe('');
  });
});
