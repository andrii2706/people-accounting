import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { VtoContainerCounts, VtoStatementSnapshot } from '../shared/interfaces/vto.interface.js';
import { DEFAULT_LETTERHEAD_SETTINGS } from './letterhead.constants.js';
import {
  type VtoDocumentInput,
  buildVtoDocument,
  buildVtoStatement,
  vtoAdditionalNote,
  vtoInventoryItems,
  vtoStatementSheets,
} from './vto.builder.js';
import {
  VTO_CONTACT_HEADERS,
  VTO_CONTAINER_HEADERS,
  VTO_PERSON_GROUP_HEADER,
  VTO_PERSON_HEADERS,
  VTO_REPAIR_HEADERS,
  VTO_STATEMENT_SUBJECT,
  VTO_VEHICLE_HEADERS,
} from './vto.constants.js';
import { formatUaLongPadded, initialsAndSurname, orgShortForm, residualValue } from './utils/vto-format.utils.js';

const NONE: VtoContainerCounts = {
  barrels100to150: 0,
  barrels200to250: 0,
  barrels300to350: 0,
  barrels400to500: 0,
  canisters: 0,
  handPumps: 0,
};

const full: VtoStatementSnapshot = {
  reportDate: '2026-12-09',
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
  ownershipForm: 'приватна власність, оптова торгівля',
  garageLocation: 'м. Зразкове, вул. Тестова, 12',
  contacts: [
    {
      role: 'HR',
      position: 'Начальник відділу кадрів',
      fullName: 'Зразковий Петро Іванович',
      officePhone: '',
      address: 'м. Зразкове, вул. Вигадана, 3',
      mobilePhone: '+380000000002',
    },
    {
      role: 'HEAD',
      position: 'Директор',
      fullName: 'Прикладна Ірина Тестівна',
      officePhone: '(000) 000-00-00',
      address: 'м. Зразкове, вул. Вигадана, 1',
      mobilePhone: '+380000000001',
    },
  ],
  alertPhone: '+380000000009',
  vehicles: [
    {
      type: 'Вантажний автомобіль',
      brand: 'Volkswagen Crafter',
      plateNumber: 'ВС0000АА',
      technicalCondition: 'справний',
      manufactureYear: 2019,
      residualValue: 845.26,
      person: {
        fullName: 'Тестовий Андрій Вигаданович',
        birthYear: '1988',
        vos: '837037',
        rank: 'солдат',
        address: 'м. Зразкове, вул. Прикладна, 5',
      },
    },
    {
      type: 'Легковий автомобіль',
      brand: 'Škoda Octavia',
      plateNumber: 'ВС0001АА',
      technicalCondition: 'потребує поточного ремонту',
      manufactureYear: 2012,
      residualValue: 120,
      person: null,
    },
  ],
  containers: { available: { ...NONE, barrels200to250: 2, canisters: 4 }, assigned: { ...NONE, canisters: 2 } },
  repairs: [],
  driversTotal: 3,
  driversLiable: 1,
};

const zero: VtoStatementSnapshot = {
  ...full,
  garageLocation: '',
  contacts: [],
  alertPhone: '',
  vehicles: [],
  containers: { available: NONE, assigned: NONE },
  repairs: [],
  driversTotal: 0,
  driversLiable: 0,
};

const input = (snapshot: VtoStatementSnapshot): VtoDocumentInput =>
  ({
    letter: { number: 'ВК-15', date: '2026-12-10' },
    snapshot,
    org: { ...snapshot.org, phone: '', email: '', nameLocative: '', headName: 'Ірина ПРИКЛАДНА' },
    tck: {
      name: 'Вигаданий ОРТЦК та СП',
      nameGenitive: 'Вигаданого ОРТЦК та СП',
      address: '79000, м. Зразкове, вул. Військова, 2',
    },
    letterhead: DEFAULT_LETTERHEAD_SETTINGS,
  }) as unknown as VtoDocumentInput;

const xmlOf = async (buffer: Buffer) =>
  (await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '';
const textOf = (xml: string) => xml.replace(/<[^>]+>/g, '');
/** The paragraphs of a .docx as plain text, in order. */
const paragraphs = (xml: string) => (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map(textOf);
/** The tables as rows of cell texts (the statement has no nested tables). */
const tables = (xml: string) =>
  (xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? []).map((t) =>
    (t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []).map((r) => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map(textOf)),
  );
const tableWith = (xml: string, header: string) => tables(xml).find((t) => t.some((r) => r.includes(header)))!;

describe('VTO statement (Annex 1)', () => {
  it('prints all sections with the headers of the form', async () => {
    const xml = await xmlOf(await buildVtoStatement(input(full)));
    const text = textOf(xml);
    for (const header of [
      ...VTO_CONTACT_HEADERS,
      ...VTO_VEHICLE_HEADERS,
      VTO_PERSON_GROUP_HEADER,
      ...VTO_PERSON_HEADERS,
      VTO_CONTAINER_HEADERS.barrels,
      ...VTO_CONTAINER_HEADERS.barrelSizes,
      ...Object.values(VTO_REPAIR_HEADERS),
    ]) {
      expect(text).toContain(header);
    }
    expect(text).toContain('Додаток 1до Положення');
    expect(text).toContain('ВІДОМІСТЬ');
    expect(text).toContain(`${VTO_STATEMENT_SUBJECT},`);
    expect(text).toContain('станом на 09 грудня 2026 р.');
    for (const n of [1, 2, 3, 4, 5, 6, 7]) expect(text).toMatch(new RegExp(`${n}\\. `));
    expect(text).toContain(
      '3. Місцезнаходження підприємства, установи, організації 79000, м. Зразкове, вул. Тестова, 10',
    );
  });

  it('section 5: one row per vehicle, a person-less vehicle has dashes, the value with a comma', async () => {
    const xml = await xmlOf(await buildVtoStatement(input(full)));
    const rows = tableWith(xml, 'Державний номер');
    // two header rows: the group header merged over the person columns, then its sub-columns
    expect(rows[0]).toContain(VTO_PERSON_GROUP_HEADER);
    // the vehicle columns are merged down: their cells in the second row are empty continuations
    expect(rows[1]).toEqual([...Array(VTO_VEHICLE_HEADERS.length).fill(''), ...VTO_PERSON_HEADERS]);
    expect(xml).toContain('<w:vMerge w:val="continue"/>');
    const body = rows.slice(2);
    expect(body).toHaveLength(2);
    expect(body[0]).toEqual([
      '1',
      'Вантажний автомобіль',
      'Volkswagen Crafter',
      'ВС0000АА',
      'справний',
      '2019',
      '845,3',
      'Тестовий Андрій Вигаданович',
      '1988',
      '837037',
      'солдат',
      'м. Зразкове, вул. Прикладна, 5',
    ]);
    expect(body[1].slice(5, 7)).toEqual(['2012', '120']);
    expect(body[1].slice(7)).toEqual(['—', '—', '—', '—', '—']);
  });

  it('contacts: HEAD, DEPUTY, HR in that order, a missing one — dashes', async () => {
    const xml = await xmlOf(await buildVtoStatement(input(full)));
    const body = tableWith(xml, 'Номер службового телефону').slice(1);
    expect(body.map((r) => r[0])).toEqual(['Директор', 'Заступник (головний інженер)', 'Начальник відділу кадрів']);
    expect(body[1].slice(1)).toEqual(['—', '—', '—', '—']);
    expect(body[2][2]).toBe('—');
  });

  it('sections 6, 7 and the drivers: counts, totals, dashes', async () => {
    const xml = await xmlOf(await buildVtoStatement(input(full)));
    const containers = tableWith(xml, VTO_CONTAINER_HEADERS.barrels).slice(2);
    expect(containers[0]).toEqual(['Наявність', '—', '2', '—', '—', '2', '4', '—']);
    expect(containers[1]).toEqual(['Призначено', '—', '—', '—', '—', '—', '2', '—']);
    const repairs = tableWith(xml, VTO_REPAIR_HEADERS.capacity).slice(3);
    expect(repairs).toEqual([Array(7).fill('—')]);
    const text = paragraphs(xml);
    expect(text).toContain('усього  3 , з них військовозобов’язаних  1 .');
    expect(text).toContain('І. Т. ПРИКЛАДНА');
    expect(text).toContain('М.П.');
    expect(text).toContain('10 грудня 2026 р.');
  });

  it('sections 1–4 on a portrait page, sections 5–7 and the signature on a landscape one', async () => {
    const xml = await xmlOf(await buildVtoStatement(input(full)));
    const sections = xml.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g) ?? [];
    expect(sections).toHaveLength(2);
    expect(sections[0]).not.toContain('w:orient="landscape"');
    expect(sections[1]).toContain('w:orient="landscape"');
    // the portrait part ends with the alert phone (its hint carries the section break): section 5 starts the landscape page
    const breakAt = xml.indexOf('<w:sectPr');
    expect(breakAt).toBeGreaterThan(xml.indexOf('+380000000009'));
    expect(breakAt).toBeLessThan(xml.indexOf('5. Список транспортних засобів'));
  });

  it('a zero statement: 3 dash rows in section 5, «відсутні» drivers, no garage, empty contacts', async () => {
    const xml = await xmlOf(await buildVtoStatement(input(zero)));
    const body = tableWith(xml, 'Державний номер').slice(2);
    expect(body).toHaveLength(3);
    for (const row of body) expect(row).toEqual(Array(12).fill('—'));
    const contacts = tableWith(xml, 'Номер службового телефону').slice(1);
    expect(contacts.map((r) => r[0])).toEqual([
      'Директор (начальник)',
      'Заступник (головний інженер)',
      'Начальник (працівник) кадрової служби',
    ]);
    for (const row of contacts) expect(row.slice(1)).toEqual(['—', '—', '—', '—']);
    const text = paragraphs(xml);
    expect(text).toContain('усього  відсутні , з них військовозобов’язаних  — .');
    expect(text.some((t) => t.endsWith('(місце зберігання транспортних засобів і техніки) відсутній'))).toBe(true);
  });
});

describe('VTO cover letter + statement', () => {
  it('one .docx: the cover letter, then the statement in sections of its own (a new page)', async () => {
    const xml = await xmlOf(await buildVtoDocument(input(full)));
    const text = paragraphs(xml);
    // the cover letter, the portrait part of the statement, its landscape part
    expect(xml.match(/<w:sectPr/g)).toHaveLength(3);
    expect(text).toContain('Керівнику Вигаданого ОРТЦК та СП');
    expect(text).toContain('Вих. № ВК-15');
    expect(text).toContain(`Щодо подання відомості ${VTO_STATEMENT_SUBJECT}`);
    expect(
      text.some((t) => t.startsWith('У відповідності до п. 15 Положення про військово-транспортний обов’язок')),
    ).toBe(true);
    const sheets = vtoStatementSheets(full, '2026-12-10');
    expect(text).toContain('Додатки:');
    expect(text).toContain(
      `1. Відомість ${VTO_STATEMENT_SUBJECT} станом на 09 грудня 2026 року на ${sheets} арк. в 1 прим.`,
    );
    expect(text).toContain('Ірина ПРИКЛАДНА');
    const cover = text.slice(0, text.indexOf('ВІДОМІСТЬ'));
    expect(cover.join('\n')).toContain('Додатково повідомляємо');
    expect(text.indexOf('ВІДОМІСТЬ')).toBeGreaterThan(text.indexOf('Додатки:'));
  });

  it('«Додатково повідомляємо…» — only the parts that are true', () => {
    expect(vtoAdditionalNote(zero)).toBe(
      'Додатково повідомляємо, що станом на 09 грудня 2026 року Товариство не володіє транспортними засобами, ' +
        'не володіє матеріально-технічною базою для обслуговування транспортних засобів, ' +
        'в штаті Товариства відсутні військовозобов’язані водії (оператори, машиністи).',
    );
    // vehicles and a liable driver, but no repair base
    expect(vtoAdditionalNote(full)).toBe(
      'Додатково повідомляємо, що станом на 09 грудня 2026 року Товариство не володіє матеріально-технічною базою ' +
        'для обслуговування транспортних засобів.',
    );
    const repairs = [
      {
        specialization: 'вантажні автомобілі',
        vehiclesCapital: 0,
        vehiclesMedium: 2,
        engines: 0,
        units: 0,
        tires: 10,
        repairPlaces: 1,
      },
    ];
    // only the drivers are missing; the enterprise of an unknown form is «підприємство»
    expect(
      vtoAdditionalNote({ ...full, repairs, driversLiable: 0, org: { ...full.org, fullName: 'Вигаданий центр' } }),
    ).toBe(
      'Додатково повідомляємо, що станом на 09 грудня 2026 року в штаті підприємства відсутні військовозобов’язані ' +
        'водії (оператори, машиністи).',
    );
    expect(vtoAdditionalNote({ ...full, repairs })).toBe('');
  });

  it('no «Додатково повідомляємо» in the letter when nothing is missing', async () => {
    const repairs = [
      {
        specialization: 'вантажні автомобілі',
        vehiclesCapital: 1,
        vehiclesMedium: 0,
        engines: 0,
        units: 0,
        tires: 0,
        repairPlaces: 1,
      },
    ];
    const text = textOf(await xmlOf(await buildVtoDocument(input({ ...full, repairs }))));
    expect(text).not.toContain('Додатково повідомляємо');
    expect(text).toContain('вантажні автомобілі');
  });
});

describe('VTO inventory (form 107) and formatting', () => {
  it('two items, one copy each: the cover letter and the statement', () => {
    const letter = { number: 'ВК-15', date: '2026-12-10' };
    const items = vtoInventoryItems(letter, full);
    expect(items).toEqual([
      {
        name: 'Лист від 10.12.2026 р. № ВК-15 щодо подання відомості про наявність і технічний стан транспортних засобів і техніки',
        copies: 1,
        sheets: '',
      },
      {
        name: `Відомість ${VTO_STATEMENT_SUBJECT} станом на 09.12.2026 р.`,
        copies: 1,
        sheets: String(vtoStatementSheets(full, letter.date)),
      },
    ]);
    const { letter: _l, snapshot: _s, ...cover } = input(full);
    expect(vtoInventoryItems(letter, full, cover)[0].sheets).toBe('1');
  });

  it('counts more sheets for a long list of vehicles', () => {
    const many = { ...full, vehicles: Array.from({ length: 30 }, () => full.vehicles[0]) };
    expect(vtoStatementSheets(full)).toBe(2);
    expect(vtoStatementSheets(many)).toBeGreaterThan(2);
  });

  it('formats values the way the form prints them', () => {
    expect([845.26, 120, 0.04, 12.5, null].map(residualValue)).toEqual(['845,3', '120', '0', '12,5', '—']);
    expect(formatUaLongPadded('2026-12-09')).toBe('09 грудня 2026');
    expect(initialsAndSurname('Прикладна Ірина Тестівна')).toBe('І. Т. ПРИКЛАДНА');
    expect(initialsAndSurname('Ірина ПРИКЛАДНА')).toBe('І. ПРИКЛАДНА');
    expect(initialsAndSurname('Ірина Прикладна')).toBe('І. ПРИКЛАДНА');
    expect(initialsAndSurname('')).toBe('');
    expect(orgShortForm('Товариство з обмеженою відповідальністю «Підприємство Схід»').nominative).toBe('Товариство');
    expect(orgShortForm('Приватне підприємство «Вигадане»')).toEqual({
      nominative: 'Підприємство',
      genitive: 'Підприємства',
    });
    expect(orgShortForm('Фізична особа-підприємець Тестовий').nominative).toBe('підприємство');
  });
});
