import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildReservationCandidates, candidateRows } from './reservation-candidates.builder.js';

const xmlOf = async (buffer: Buffer) =>
  (await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '';
const textOf = (xml: string) => xml.replace(/<[^>]+>/g, '');

describe('кандидати на бронювання', () => {
  const CANDIDATE = {
    fullName: 'Тестенко Іван Петрович',
    birthDate: '1990-05-01',
    position: 'Механік',
    rank: 'солдат',
    vos: '100',
    tckName: 'Шевченківський РТЦК та СП',
  };

  it('рядки: ПІБ, дата народження, посада, звання, ВОС, ТЦК', () => {
    expect(candidateRows([CANDIDATE])).toEqual([
      ['1', 'Тестенко Іван Петрович', '01.05.1990', 'Механік', 'солдат', '100', 'Шевченківський РТЦК та СП'],
    ]);
  });

  it('документ: заголовок, дата, кількість; порожній — пояснення', async () => {
    const text = textOf(
      await xmlOf(
        await buildReservationCandidates({
          date: '2026-12-14',
          orgName: 'ТОВ «Вигадана компанія»',
          candidates: [CANDIDATE],
          responsible: null,
        }),
      ),
    );
    expect(text).toContain('Перелік кандидатів на бронювання');
    expect(text).toContain('станом на 14.12.2026 р.');
    expect(text).toContain('Усього: 1');
    const none = textOf(
      await xmlOf(
        await buildReservationCandidates({ date: '2026-12-14', orgName: 'Т', candidates: [], responsible: null }),
      ),
    );
    expect(none).toContain('Кандидатів немає');
  });
});
