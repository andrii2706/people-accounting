import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { Organization } from '../organization/organization.entity.js';
import { MILITARY_RULES_EDITION, MILITARY_RULES_TEXT } from '../employees/rules/employee-rules.constants.js';
import {
  RULES_SHEET_HEADERS,
  RULES_SHEET_TITLE,
  buildMilitaryRules,
  buildRulesSheet,
  militaryRulesLines,
} from './employee-rules.builder.js';
import { buildCaseInventory, caseInventoryTotal } from './case-inventory.builder.js';
import {
  CASE_INVENTORY_HEADERS,
  CASE_INVENTORY_LISTS_SUBJECT,
  CASE_INVENTORY_REMOVED_SUBJECT,
} from '../employees/files/employee-files.constants.js';

const xmlOf = async (buffer: Buffer) =>
  (await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '';
const textOf = (xml: string) => xml.replace(/<[^>]+>/g, '');
const ORG = { fullName: 'Товариство з обмеженою відповідальністю «Вигадана компанія»', shortName: '' } as Organization;

describe('Правила військового обліку (Додаток 2)', () => {
  it('текст — з однієї константи, звірений з редакцією від 27.06.2026', () => {
    expect(MILITARY_RULES_EDITION).toBe('27.06.2026');
    const lines = militaryRulesLines();
    expect(lines[0]).toBe('1. Призовники, військовозобов’язані та резервісти зобов’язані:');
    // обов’язки 1–11, пп. 3, 6, 10-1 виключено
    for (const n of ['1)', '2)', '4)', '5)', '7)', '8)', '9)', '10)', '11)'])
      expect(lines.some((l) => l.startsWith(`${n} `))).toBe(true);
    for (const n of ['3)', '6)', '10-1)']) expect(lines).toContain(`${n} виключено;`);
    expect(lines.find((l) => l.startsWith('7)'))).toContain('протягом семи днів');
    expect(lines.find((l) => l.startsWith('10)'))).toContain('не рідше одного разу на п’ять років');
    expect(lines.find((l) => l.startsWith('11)'))).toContain('до 1 жовтня');
    expect(lines.some((l) => l.startsWith('2.') && l.includes('протягом 10 днів'))).toBe(true);
    expect(lines.some((l) => l.startsWith('3.') && l.includes('адміністративну відповідальність'))).toBe(true);
    expect(lines.some((l) => l.startsWith('4.') && l.includes('кримінальну відповідальність'))).toBe(true);
    // the typographic apostrophe only
    expect(lines.join('\n')).not.toMatch(/['ʼ]/);
  });

  it('документ: «Додаток 2», заголовок і кожен рядок правил', async () => {
    const text = textOf(await xmlOf(await buildMilitaryRules()));
    expect(text).toContain('Додаток 2');
    expect(text).toContain('ПРАВИЛА');
    expect(text).toContain(MILITARY_RULES_TEXT.title.split('\n')[1]);
    for (const line of militaryRulesLines()) expect(text).toContain(line);
  });
});

describe('Аркуш ознайомлення', () => {
  it('«№ | ПІБ | Дата ознайомлення | Підпис», дата — якщо вже відома', async () => {
    const text = textOf(
      await xmlOf(
        await buildRulesSheet({
          org: ORG,
          date: '2026-12-14',
          rows: [
            { fullName: 'Вигаданий Петро Іванович', acknowledgedAt: null },
            { fullName: 'Уявна Ольга Петрівна', acknowledgedAt: '2026-12-10' },
          ],
        }),
      ),
    );
    expect(text).toContain(ORG.fullName);
    expect(text).toContain(RULES_SHEET_TITLE);
    for (const h of RULES_SHEET_HEADERS) expect(text).toContain(h);
    expect(text).toContain('1Вигаданий Петро Іванович');
    expect(text).toContain('2Уявна Ольга Петрівна10.12.2026');
  });
});

describe('Опис справи (п. 37, 38)', () => {
  it('за списками і окремо — зняті з обліку; підсумок', async () => {
    const removed = [
      { fullName: 'Колишній Іван', documents: 'Військовий квиток', copies: 2, note: 'звільнено 01.12.2026' },
    ];
    const text = textOf(
      await xmlOf(
        await buildCaseInventory({
          org: ORG,
          date: '2026-12-14',
          responsible: { fullName: 'Відповідальна Тестова', position: 'Інспектор', phone: '' },
          groups: [
            {
              title: 'Список персонального військового обліку призовників',
              rows: [{ fullName: 'Вигаданий Петро', documents: 'Посвідчення', copies: 1, note: '' }],
            },
          ],
          removed,
        }),
      ),
    );
    expect(text).toContain(CASE_INVENTORY_LISTS_SUBJECT);
    expect(text).toContain(CASE_INVENTORY_REMOVED_SUBJECT);
    for (const h of CASE_INVENTORY_HEADERS) expect(text).toContain(h);
    expect(text).toContain('Список персонального військового обліку призовників');
    expect(text).toContain('Вигаданий Петро');
    expect(text).toContain('звільнено 01.12.2026');
    expect(text).toContain('станом на 14.12.2026');
    expect(text).toContain('Відповідальна Тестова');
    expect(caseInventoryTotal(removed)).toBe('Усього: осіб — 1, копій — 2');
  });

  it('без копій — «Копій немає» в обох справах', async () => {
    const text = textOf(
      await xmlOf(
        await buildCaseInventory({ org: ORG, date: '2026-12-14', responsible: null, groups: [], removed: [] }),
      ),
    );
    expect(text.match(/Копій немає/g)).toHaveLength(2);
  });
});
