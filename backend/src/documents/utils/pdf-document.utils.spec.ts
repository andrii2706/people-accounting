import { extractText } from 'unpdf';
import { describe, expect, it } from 'vitest';
import type { PdfDocumentInput, PdfMeta } from '../../shared/interfaces/pdf.interface.js';
import { documentText, renderPdf } from './pdf-document.utils.js';

const DOC: PdfDocumentInput = {
  title: 'ЗАЯВА',
  blocks: [
    { type: 'heading', text: 'Розділ 1' },
    { type: 'paragraph', text: 'ТОВ «Вигадана компанія» ґ є ї ʼ, код 40000011' },
    { type: 'gap' },
    { type: 'rule' },
    { type: 'signature', party: 'Замовник: ТОВ «Вигадана компанія»', signer: 'Директор Тестенко Тест Тестович' },
  ],
};
const META: PdfMeta = { id: 'a0000000-0000-4000-8000-000000000001', createdAt: new Date('2026-12-18T10:00:00Z') };

async function text(pdf: Buffer) {
  return (await extractText(new Uint8Array(pdf), { mergePages: true })).text;
}

const trailerId = (pdf: Buffer) => /\/ID \[<([0-9a-f]+)>/.exec(pdf.toString('latin1'))?.[1];

describe('renderPdf', () => {
  it('renders equal bytes for equal input', async () => {
    const [a, b] = await Promise.all([renderPdf(DOC, META), renderPdf(DOC, META)]);
    expect(a.equals(b)).toBe(true);
  });

  it('another id gives another trailer ID', async () => {
    const a = await renderPdf(DOC, META);
    const b = await renderPdf(DOC, { ...META, id: 'a0000000-0000-4000-8000-000000000002' });
    expect(trailerId(a)).toBeTruthy();
    expect(trailerId(a)).not.toBe(trailerId(b));
  });

  it('starts with %PDF- and sets the dates', async () => {
    const pdf = await renderPdf(DOC, META);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    // pdfkit writes the info values as indirect objects: /CreationDate n 0 R → (D:…Z)
    const raw = pdf.toString('latin1');
    expect(raw).toMatch(/\/CreationDate \d+ 0 R/);
    expect(raw).toMatch(/\/ModDate \d+ 0 R/);
    expect(raw.split('(D:20261218100000Z)').length - 1).toBe(2);
  });

  it('extracted text holds the content, the footer and the signature block', async () => {
    const t = await text(await renderPdf(DOC, META));
    expect(t).toContain('ЗАЯВА');
    expect(t).toContain('ТОВ «Вигадана компанія» ґ є ї ʼ');
    expect(t).toContain(`Документ № ${META.id} · сторінка 1 з 1`);
    expect(t).toContain('Підписано КЕП');
    expect(t).toContain('Директор Тестенко Тест Тестович');
  });

  it('a long document numbers every page', async () => {
    const long: PdfDocumentInput = {
      title: 'Оферта',
      blocks: Array.from({ length: 300 }, (_, i) => ({ type: 'paragraph' as const, text: `Пункт ${i + 1}.` })),
    };
    const t = await text(await renderPdf(long, META));
    const total = /сторінка 1 з (\d+)/.exec(t)?.[1];
    expect(Number(total)).toBeGreaterThan(1);
    expect(t).toContain(`сторінка 2 з ${total}`);
    expect(t).toContain(`сторінка ${total} з ${total}`);
    expect(t).not.toContain(`сторінка ${Number(total) + 1} з`);
  });
});

describe('documentText', () => {
  it('flattens the blocks', () => {
    expect(documentText(DOC)).toBe(
      [
        'ЗАЯВА',
        '',
        'Розділ 1',
        'ТОВ «Вигадана компанія» ґ є ї ʼ, код 40000011',
        '',
        '────────────────────────────────────────',
        '',
        'Замовник: ТОВ «Вигадана компанія»',
        'Директор Тестенко Тест Тестович',
        'Підписано КЕП',
        '',
      ].join('\n'),
    );
  });
});
