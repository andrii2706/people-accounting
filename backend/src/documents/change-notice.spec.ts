import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { ChangeNoticeInput, NoticeItem } from '../shared/interfaces/document.interface.js';
import { buildChangeNotice } from './builders.js';

/** The paragraphs of a .docx as plain text, in order. */
const paragraphs = async (buffer: Buffer): Promise<string[]> => {
  const xml = (await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '';
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map((para) => para.replace(/<[^>]+>/g, ''));
};

const notice = (over: Partial<NoticeItem>): NoticeItem => ({
  sequence: 1,
  changeType: 'HIRE',
  lastName: 'Вигаданий',
  firstName: 'Тестовий',
  middleName: 'Зразкович',
  gender: 'M',
  birthDate: '1990-05-15',
  registryNumber: '000000000000000',
  militaryDoc: 'Військовий квиток АА 000000',
  vos: '000000',
  rank: 'солдат',
  conscript: false,
  tckName: 'Вигаданий РТЦК та СП',
  registeredAddress: 'м. Зразкове, вул. Тестова, 1',
  actualAddress: 'м. Зразкове, вул. Тестова, 1',
  change: 'Прийнято на роботу на посаду інженера',
  basis: 'Наказ від 01.12.2026 № 1-к',
  ...over,
});

const input = (notices: NoticeItem[]): ChangeNoticeInput =>
  ({
    letter: { number: 'ВК-7', date: '2026-12-01' },
    tck: {
      name: 'Вигаданий РТЦК та СП',
      nameGenitive: 'Вигаданого РТЦК та СП',
      address: 'м. Зразкове, вул. Тестова, 2',
    },
    notices,
    org: {
      shortName: 'ТОВ «Вигадана компанія»',
      fullName: 'Товариство з обмеженою відповідальністю «Вигадана компанія»',
      address: 'м. Зразкове, вул. Тестова, 10',
      edrpou: '12345678',
      headName: 'Тестовий ДИРЕКТОР',
      headPosition: 'Директор',
    },
    responsible: null,
  }) as unknown as ChangeNoticeInput;

/** The lines between «Додаток:»/«Додатки:» and the signature. */
const attachmentLines = (all: string[]) => {
  const start = all.findIndex((t) => t === 'Додаток:' || t === 'Додатки:');
  return all.slice(start + 1).filter((t) => t.includes('Повідомлення про зміну облікових даних') && t.endsWith('арк.'));
};

describe('buildChangeNotice — the «Додаток» line of the cover letter', () => {
  it('one notice: the document, whose it is (the full name in the genitive) and the sheets — no number, date or type', async () => {
    const person = { lastName: 'Петренко', firstName: 'Олег', middleName: 'Іванович' };
    const all = await paragraphs(await buildChangeNotice(input([notice(person)])));
    expect(all).toContain('Додаток:');
    expect(attachmentLines(all)).toEqual(['Повідомлення про зміну облікових даних Петренка Олега Івановича на 1 арк.']);
    const cover = all.slice(0, all.indexOf('Додаток:') + 2).join('\n');
    expect(cover).not.toContain('(Прийняття на роботу)');
    expect(cover).not.toMatch(/облікових даних від/);
  });

  it('two notices of two people: numbered lines, each with its person, without the change type', async () => {
    const all = await paragraphs(
      await buildChangeNotice(
        input([
          notice({ sequence: 1, lastName: 'Петренко', firstName: 'Олег', middleName: 'Іванович' }),
          notice({
            sequence: 2,
            changeType: 'DISMISSAL',
            lastName: 'Коваль',
            firstName: 'Ірина',
            middleName: 'Петрівна',
            gender: 'F',
            birthDate: '1992-03-20',
          }),
        ]),
      ),
    );
    expect(all).toContain('Додатки:');
    expect(attachmentLines(all)).toEqual([
      '1. Повідомлення про зміну облікових даних Петренка Олега Івановича на 1 арк.',
      '2. Повідомлення про зміну облікових даних Коваль Ірини Петрівни на 1 арк.',
    ]);
    const start = all.indexOf('Додатки:');
    const block = all.slice(start, start + 3).join('\n');
    expect(block).not.toContain('Звільнення');
  });
});
