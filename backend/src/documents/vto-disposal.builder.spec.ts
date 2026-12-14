import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { VtoDisposalSnapshot } from '../shared/interfaces/vto.interface.js';
import { DEFAULT_LETTERHEAD_SETTINGS } from './letterhead.constants.js';
import {
  type VtoDisposalDocumentInput,
  buildVtoDisposalNotice,
  vtoDisposalBody,
  vtoDisposalInventoryItems,
  vtoDisposalRows,
} from './vto-disposal.builder.js';
import { VTO_DISPOSAL_HEADERS, VTO_DISPOSAL_SUBJECT, VTO_DISPOSAL_WIDTHS } from './vto-disposal.constants.js';
import { CONTENT_WIDTH } from './docx-kit.js';

/** A fictional enterprise and its vehicles. */
const SNAPSHOT: VtoDisposalSnapshot = {
  tckName: 'Вигаданий ОРТЦК та СП',
  org: {
    fullName: 'Товариство з обмеженою відповідальністю «Вигадана компанія»',
    shortName: 'ТОВ «Вигадана компанія»',
    edrpou: '12345678',
    address: 'м. Зразкове, вул. Тестова, 10',
    postalCode: '79000',
    headPosition: 'Директор',
    headName: 'Прикладна Ірина Тестівна',
  },
  vehicles: [
    {
      vehicleId: 'v1',
      type: 'Вантажний автомобіль',
      brand: 'Уявна-100',
      plateNumber: 'ВС0001АА',
      manufactureYear: 2015,
      disposedAt: '2026-12-10',
      basis: 'SOLD',
      disposedTo: 'ТОВ «Покупець», код 87654321',
    },
    {
      vehicleId: 'v2',
      type: 'Причіп',
      brand: 'Уявний-П',
      plateNumber: '',
      manufactureYear: null,
      disposedAt: '2026-12-11',
      basis: null,
      disposedTo: '',
    },
  ],
};

const input = (over: Partial<VtoDisposalDocumentInput> = {}): VtoDisposalDocumentInput =>
  ({
    letter: { number: 'ВК-16', date: '2026-12-14' },
    snapshot: SNAPSHOT,
    org: { ...SNAPSHOT.org, phone: '', email: '', nameLocative: '', headName: 'Ірина ПРИКЛАДНА' },
    tck: {
      name: 'Вигаданий ОРТЦК та СП',
      nameGenitive: 'Вигаданого ОРТЦК та СП',
      address: '79000, м. Зразкове, вул. Військова, 2',
    },
    letterhead: DEFAULT_LETTERHEAD_SETTINGS,
    responsible: { fullName: 'Зразкова Олена', phone: '+380000000003' },
    ...over,
  }) as unknown as VtoDisposalDocumentInput;

const textOf = async (buffer: Buffer) =>
  ((await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '').replace(/<[^>]+>/g, '');

describe('повідомлення про відчуження транспорту (п. 15, 7 днів)', () => {
  it('текст посилається на п. 15 Положення (пост. КМУ № 1921) і семиденний строк', () => {
    const body = vtoDisposalBody(SNAPSHOT);
    expect(body).toContain('п. 15 Положення про військово-транспортний обов’язок');
    expect(body).toContain('від 28 грудня 2000 року № 1921');
    expect(body).toContain('у семиденний строк');
    expect(body).toContain('ТОВ «Вигадана компанія»');
    expect(body).not.toContain("'");
  });

  it('таблиця: тип, марка, номер, рік, дата, підстава, кому; порожнє — прочерк', () => {
    expect(vtoDisposalRows(SNAPSHOT)).toEqual([
      [
        '1',
        'Вантажний автомобіль',
        'Уявна-100',
        'ВС0001АА',
        '2015',
        '10.12.2026',
        'продано',
        'ТОВ «Покупець», код 87654321',
      ],
      ['2', 'Причіп', 'Уявний-П', '—', '—', '11.12.2026', '—', '—'],
    ]);
    expect(VTO_DISPOSAL_WIDTHS.reduce((a, b) => a + b, 0)).toBe(CONTENT_WIDTH.portrait);
    expect(VTO_DISPOSAL_HEADERS).toHaveLength(VTO_DISPOSAL_WIDTHS.length);
  });

  it('документ: адресат, вих. №, тема, таблиця, підпис керівника, виконавець', async () => {
    const text = await textOf(await buildVtoDisposalNotice(input()));
    expect(text).toContain('Керівнику Вигаданого ОРТЦК та СП');
    expect(text).toContain('ВК-16');
    expect(text).toContain(VTO_DISPOSAL_SUBJECT);
    for (const h of VTO_DISPOSAL_HEADERS) expect(text).toContain(h);
    expect(text).toContain('ТОВ «Покупець», код 87654321');
    expect(text).toContain('Директор');
    expect(text).toContain('Виконавець: Зразкова Олена');
  });

  it('опис ф107: один лист з кількістю одиниць', () => {
    expect(vtoDisposalInventoryItems({ number: 'ВК-16', date: '2026-12-14' }, SNAPSHOT)).toEqual([
      {
        name: 'Лист від 14.12.2026 р. № ВК-16 про відчуження транспортних засобів і техніки (2 од.)',
        copies: 1,
      },
    ]);
  });
});
