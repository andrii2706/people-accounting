import { describe, expect, it } from 'vitest';
import { documentText } from '../../documents/utils/pdf-document.utils.js';
import { buildStatement } from './statement.utils.js';

describe('buildStatement', () => {
  const input = {
    id: '00000000-0000-4000-8000-000000000001',
    edrpou: '12345678',
    email: 'head@example.com',
    createdAt: new Date('2026-11-12T10:05:00Z'),
  };

  it('містить ЗАЯВА, код, пошту, номер і київський час', () => {
    const doc = buildStatement(input);
    const text = documentText(doc);
    expect(doc.title).toBe('ЗАЯВА');
    expect(text).toContain('про реєстрацію юридичної особи в застосунку «Військовий облік»');
    expect(text).toContain('Код за ЄДРПОУ: 12345678');
    expect(text).toContain('head@example.com');
    expect(text).toContain('Номер заяви: 00000000-0000-4000-8000-000000000001');
    expect(text).toContain('12.11.2026, 12:05');
    expect(text).not.toContain('undefined');
  });

  it('наприкінці — блок підпису заявника', () => {
    expect(buildStatement(input).blocks.at(-1)).toEqual({
      type: 'signature',
      party: 'Заявник: юридична особа, код за ЄДРПОУ 12345678',
      signer: 'Керівник (за кваліфікованим сертифікатом)',
    });
  });

  it('однакові дані — однаковий документ (підпис стосується саме його)', () => {
    expect(buildStatement(input)).toEqual(buildStatement({ ...input }));
    expect(documentText(buildStatement(input))).not.toBe(
      documentText(buildStatement({ ...input, email: 'other@example.com' })),
    );
  });
});
