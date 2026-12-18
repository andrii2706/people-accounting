import { describe, expect, it } from 'vitest';
import { documentText } from '../../documents/utils/pdf-document.utils.js';
import { buildOfferDocument } from './offer-document.utils.js';

describe('buildOfferDocument', () => {
  const input = {
    id: '00000000-0000-4000-8000-000000000002',
    createdAt: new Date('2026-11-12T10:00:00Z'),
    terms: {
      version: '2026-11-12',
      title: 'Договір публічної оферти',
      intro: 'Вступ.',
      sections: [{ title: '1. Терміни', paragraphs: ['Перший.', 'Другий.'] }],
    },
    entity: {
      fullName: 'ТОВ «Приклад»',
      edrpou: '12345678',
      address: '',
      headPosition: 'Директор',
      headName: 'Іван ПРИКЛАДНИЙ',
    },
  };

  it('містить текст оферти, редакцію і реквізити замовника', () => {
    const doc = buildOfferDocument(input);
    const text = documentText(doc);
    expect(doc.title).toBe('Договір публічної оферти');
    expect(text).toContain('Редакція від 2026-11-12');
    expect(text).toContain('1. Терміни\nПерший.\nДругий.');
    expect(text).toContain('ЗАЯВА ПРО ПРИЙНЯТТЯ (АКЦЕПТ) ПУБЛІЧНОЇ ОФЕРТИ');
    expect(text).toContain('Замовник: ТОВ «Приклад»');
    expect(text).toContain('Код за ЄДРПОУ: 12345678');
    expect(text).toContain('В особі керівника: Директор Іван ПРИКЛАДНИЙ');
    expect(text).toContain('Номер заяви: 00000000-0000-4000-8000-000000000002');
    expect(text).toContain('12.11.2026, 12:00 (Київ)');
  });

  it('оферта, потім акцепт, наприкінці — блок підпису керівника', () => {
    const doc = buildOfferDocument(input);
    const types = doc.blocks.map((b) => b.type);
    expect(types.indexOf('rule')).toBeGreaterThan(types.indexOf('heading'));
    expect(doc.blocks.at(-1)).toEqual({
      type: 'signature',
      party: 'Замовник: ТОВ «Приклад»',
      signer: 'Директор Іван ПРИКЛАДНИЙ',
    });
  });

  it('без адреси — без порожнього рядка «Місцезнаходження» і подвійних порожніх рядків', () => {
    const text = documentText(buildOfferDocument(input));
    expect(text).not.toContain('Місцезнаходження');
    expect(text).not.toContain('undefined');
    expect(text).not.toMatch(/\n\n\n/);
  });

  it('з адресою — рядок «Місцезнаходження»', () => {
    const text = documentText(buildOfferDocument({ ...input, entity: { ...input.entity, address: 'м. Київ' } }));
    expect(text).toContain('Місцезнаходження: м. Київ');
  });
});
