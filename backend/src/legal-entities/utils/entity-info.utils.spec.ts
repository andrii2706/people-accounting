import { describe, expect, it } from 'vitest';
import type { LegalEntity } from '../legal-entity.entity.js';
import { toLegalEntityInfo } from './entity-info.utils.js';

describe('toLegalEntityInfo — загальні відомості юрособи для бухгалтера', () => {
  const entity = {
    id: 'le1',
    fullName: 'Товариство з обмеженою відповідальністю «Вигадана компанія»',
    shortName: 'ТОВ «Вигадана компанія»',
    edrpou: '12345678',
    address: 'м. Тестове, вул. Уявна, 1',
    postalCode: '01001',
    phone: '+380440000000',
    email: 'office@example.com',
    headPosition: 'Директор',
    headName: 'Вигаданий Директор Тестович',
    responsibleName: 'Відповідальна Тестова',
    responsiblePosition: 'Інспектор',
    responsiblePhone: '+380500000000',
    notifyEmails: 'hr@example.com',
    headUserId: 'u-dir',
    responsibleUserId: 'u-hr',
    reservationQuotaPercent: 50,
    billingRequired: true,
  } as unknown as LegalEntity;

  it('реквізити й керівник (посада, ПІБ)', () => {
    expect(toLegalEntityInfo(entity)).toEqual({
      id: 'le1',
      fullName: entity.fullName,
      shortName: entity.shortName,
      edrpou: '12345678',
      address: 'м. Тестове, вул. Уявна, 1',
      postalCode: '01001',
      phone: '+380440000000',
      email: 'office@example.com',
      headPosition: 'Директор',
      headName: 'Вигаданий Директор Тестович',
      billingRequired: true,
    });
  });

  it('без відповідальної особи, облікових записів, квоти й адрес нагадувань', () => {
    const text = JSON.stringify(toLegalEntityInfo(entity));
    for (const hidden of ['Відповідальна', '+380500000000', 'hr@example.com', 'u-dir', 'u-hr', 'Інспектор']) {
      expect(text).not.toContain(hidden);
    }
  });
});
