import { describe, expect, it } from 'vitest';
import type { Employee } from '../entities/employee.entity.js';
import { capitalizeName, capitalizeNames, fixApostropheCase, quotaReason, shortName } from './employee-text.utils.js';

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

  it('після апострофа завжди мала — і в іноземному прізвищі, і після схожих знаків (‘ ` ´)', () => {
    expect(capitalizeName("мар'янович")).toBe("Мар'янович");
    expect(capitalizeName("Мар'Янович")).toBe("Мар'янович");
    expect(capitalizeName("о'браєн")).toBe("О'браєн");
    expect(capitalizeName('Д’Артаньян')).toBe('Д’артаньян');
    expect(capitalizeName('мар‘янович')).toBe('Мар‘янович');
    expect(capitalizeName('мар`янович')).toBe('Мар`янович');
    expect(capitalizeName('мар´янович')).toBe('Мар´янович');
  });
});

describe('fixApostropheCase', () => {
  it('виправляє збережене раніше «Мар’Янович», будь-яка велика після апострофа всередині слова', () => {
    expect(fixApostropheCase("В'Ячеслав")).toBe("В'ячеслав");
    expect(fixApostropheCase('Сем’Ян-М’Ясоїд')).toBe('Сем’ян-М’ясоїд');
    expect(fixApostropheCase("Мельник Дмитро Мар'Янович")).toBe("Мельник Дмитро Мар'янович");
    expect(fixApostropheCase('Д’Артаньян')).toBe('Д’артаньян');
    expect(fixApostropheCase('Мар`Янович')).toBe('Мар`янович');
    expect(fixApostropheCase('Петренко')).toBe('Петренко');
  });

  it('лапки перед словом не чіпає', () => {
    expect(fixApostropheCase("ТОВ 'Зразок'")).toBe("ТОВ 'Зразок'");
    expect(fixApostropheCase('прізвище ‘Петренко’')).toBe('прізвище ‘Петренко’');
  });
});

describe('capitalizeNames', () => {
  it('прізвище, ім’я, по батькові члена сім’ї', () => {
    expect(
      capitalizeNames({ lastName: 'мельник', firstName: "мар'яна", middleName: 'Дмитрівна', relation: 'DAUGHTER' }),
    ).toEqual({
      lastName: 'Мельник',
      firstName: "Мар'яна",
      middleName: 'Дмитрівна',
      relation: 'DAUGHTER',
    });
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
