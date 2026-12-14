import JSZip from 'jszip';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { HR } from '../../test/fixtures.js';
import { wire } from '../../test/wiring.js';
import { kyivIsoDate } from '../common/utils/dates.utils.js';
import { sha256 } from '../common/utils/hash.utils.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { MilitaryDocument } from '../employees/entities/military-document.entity.js';
import { Tck } from '../dictionaries/tck.entity.js';
import type { ListSnapshotsService } from '../reports/lists/list-snapshots.service.js';
import type { ReportsService } from '../reports/reports.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { ChangeNotice } from './entities/change-notice.entity.js';
import { LetterSignature } from './entities/letter-signature.entity.js';
import { LetterProof } from './entities/letter-proof.entity.js';
import type { UploadGuardService } from '../security/upload-guard.service.js';
import { OutgoingLetter } from './entities/outgoing-letter.entity.js';
import { LettersService } from './letters.service.js';
import type { VtoService } from '../vto/vto.service.js';
import type { VtoDisposalSnapshot, VtoStatementSnapshot } from '../shared/interfaces/vto.interface.js';
import { readDisposalSnapshot } from '../vto/utils/vto-disposal.utils.js';
import { readVtoSnapshot } from '../vto/utils/vto-letter.utils.js';

// the documents of «Відомість ВТО» are built by their own builder (tested on its own): here only what it is given
vi.mock('../documents/vto.builder.js', () => ({
  buildVtoDocument: vi.fn(async () => Buffer.from('vto')),
  vtoInventoryItems: vi.fn(() => [
    { name: 'Супровідний лист', copies: 1 },
    { name: 'Відомість', copies: 1 },
  ]),
}));

// the same for «Повідомлення про відчуження»
vi.mock('../documents/vto-disposal.builder.js', () => ({
  buildVtoDisposalNotice: vi.fn(async () => Buffer.from('disposal')),
  vtoDisposalInventoryItems: vi.fn(() => [{ name: 'Лист про відчуження', copies: 1 }]),
}));

let w: ReturnType<typeof wire>;
let service: LettersService;
let reports: Record<string, ReturnType<typeof vi.fn>>;
let snapshots: { rowsFor: ReturnType<typeof vi.fn> };
let files: Map<string, Buffer>;
let vto: { statement: ReturnType<typeof vi.fn>; disposal: ReturnType<typeof vi.fn> };

const letters = () => w.db.getRepository<OutgoingLetter>(OutgoingLetter);
const changes = () => w.db.getRepository<EmployeeChange>(EmployeeChange);
const notices = () => w.db.getRepository<ChangeNotice>(ChangeNotice);
const signatures = () => w.db.getRepository<LetterSignature>(LetterSignature);
/** The text of a .docx without the markup. */
const docxText = async (buffer: Buffer) =>
  ((await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '').replace(/<[^>]+>/g, '');
const proofs = () => w.db.getRepository<LetterProof>(LetterProof);
let uploads: { assertSafe: ReturnType<typeof vi.fn> };

const ROW = (employeeId: string, section = 'SOLDIERS') => ({ employeeId, section, group: 'MALE' });

/** A fictional statement of the military transport duty (what VtoService.statement makes). */
const VTO_SNAPSHOT = {
  reportDate: '2026-12-01',
  tckName: 'Шевченківський РТЦК та СП',
  org: { fullName: 'ТОВ «Вигадана компанія»', edrpou: '12345678' },
  vehicles: [
    {
      type: 'Вантажний автомобіль',
      brand: 'Уявна-100',
      plateNumber: 'ВС0001АА',
      person: {
        fullName: 'Водієнко Степан Петрович',
        birthYear: '1985',
        vos: '837',
        rank: 'солдат',
        address: 'м. Тестове',
      },
    },
  ],
  driversTotal: 2,
  driversLiable: 1,
} as unknown as VtoStatementSnapshot;

/** A fictional notice about a vehicle sold (what VtoService.disposal makes). */
const DISPOSAL_SNAPSHOT: VtoDisposalSnapshot = {
  tckName: 'Шевченківський РТЦК та СП',
  org: { fullName: 'ТОВ «Вигадана компанія»', edrpou: '12345678' } as VtoDisposalSnapshot['org'],
  vehicles: [
    {
      vehicleId: 'v1',
      type: 'Вантажний автомобіль',
      brand: 'Уявна-100',
      plateNumber: 'ВС0001АА',
      manufactureYear: 2015,
      disposedAt: '2026-12-10',
      basis: 'SOLD',
      disposedTo: 'Покупченко Петро Петрович',
    },
  ],
};

beforeEach(() => {
  w = wire();
  letters().qb({ getRawOne: () => ({ max: Math.max(0, ...letters().rows.map((l) => l.sequence ?? 0)) }) });
  reports = {
    lists: vi.fn(async () => ({ rows: [ROW('e1')] })),
    extractRows: vi.fn(async (rows: unknown[]) => rows),
    listSheets: vi.fn(async () => new Map([['SOLDIERS', 2]])),
    listsDocx: vi.fn(async () => ({ kind: 'docx', buffer: Buffer.from('lists') })),
    operationalDocx: vi.fn(async () => Buffer.from('report')),
  };
  snapshots = { rowsFor: vi.fn(async () => ({ id: 's1', date: '2026-11-01', rows: [ROW('e1')] })) };
  files = new Map();
  const storage = {
    get: async (key: string) => files.get(key) ?? Buffer.alloc(0),
    put: async (key: string, data: Buffer) => void files.set(key, data),
  } as unknown as StorageService;
  uploads = { assertSafe: vi.fn(async () => undefined) };
  vto = {
    statement: vi.fn(async () => ({ snapshot: VTO_SNAPSHOT, tckId: 't1' })),
    disposal: vi.fn(async () => ({ snapshot: DISPOSAL_SNAPSHOT, tckId: 't1' })),
  };
  service = new LettersService(
    letters() as never,
    w.db.getRepository(Tck) as never,
    signatures() as never,
    notices() as never,
    proofs() as never,
    w.db.dataSource as never,
    w.employees,
    reports as unknown as ReportsService,
    w.legalEntities,
    storage,
    snapshots as unknown as ListSnapshotsService,
    uploads as unknown as UploadGuardService,
    vto as unknown as VtoService,
  );
});

/** Two people of one TCK and one of another, each with a change waiting for a letter. */
function queue() {
  const a = w.seedEmployee({ lastName: 'Бойко', tckId: 't1' });
  const b = w.seedEmployee({ lastName: 'Андрієнко', tckId: 't1' });
  const c = w.seedEmployee({ lastName: 'Ващук', tckId: 't2' });
  changes().seed(
    {
      employeeId: a.id,
      type: 'LAST_NAME',
      oldValue: 'Бойко-Старий',
      newValue: 'Бойко',
      effectiveDate: '2026-11-02',
    } as never,
    {
      employeeId: a.id,
      type: 'ACTUAL_ADDRESS',
      oldValue: '',
      newValue: 'м. Тестове, вул. Нова, 1',
      effectiveDate: '2026-11-03',
    } as never,
    { employeeId: b.id, type: 'HIRE', oldValue: '', newValue: 'Інженер', effectiveDate: '2026-11-01' } as never,
    { employeeId: c.id, type: 'DISMISSAL', oldValue: 'Інженер', newValue: '', effectiveDate: '2026-11-04' } as never,
  );
  return { a, b, c };
}

describe('LettersService.createChangeNotices — об’єднаний лист за ТЦК', () => {
  it('лист на кожен ТЦК; у листі — люди за абеткою, зміни даних однієї людини — одне повідомлення', async () => {
    const { a, b, c } = queue();
    const created = await service.createChangeNotices({ employeeIds: [a.id, b.id, c.id], date: '2026-11-05' }, HR);
    expect(created).toHaveLength(2);
    const t1 = created.find((l) => l.tckId === 't1')!;
    expect(t1.subject).toContain('2 працівники');
    expect(t1.employee).toBeNull();
    expect(t1.notices.map((n) => [n.employeeName.split(' ')[0], n.changeType])).toEqual([
      ['Андрієнко', 'HIRE'],
      ['Бойко', 'DATA'],
    ]);
    expect(t1.notices.map((n) => n.sequence)).toEqual([1, 2]);
    const t2 = created.find((l) => l.tckId === 't2')!;
    expect(t2.subject).toContain('Ващук');
    expect(t2.notices[0].changeType).toBe('DISMISSAL');
    expect(changes().rows.every((ch) => ch.letterId)).toBe(true);
  });

  it('номери листів — наступні в реєстрі юрособи з її префіксом; свій номер — лише коли лист один', async () => {
    const { a, c } = queue();
    letters().seed({
      legalEntityId: 'le1',
      year: 2026,
      sequence: 41,
      number: 'ВО-41',
      date: '2026-01-10',
      type: 'OTHER',
    } as never);
    const [first, second] = await service.createChangeNotices(
      { employeeIds: [a.id, c.id], date: '2026-11-05' },
      HR,
      '999',
    );
    expect([first.number, second.number].sort((a, b) => a.localeCompare(b))).toEqual(['ВО-42', 'ВО-43']);
    const one = w.seedEmployee({ lastName: 'Окремий' });
    changes().seed({ employeeId: one.id, type: 'LAST_NAME', effectiveDate: '2026-11-05' } as never);
    const [own] = await service.createChangeNotices({ employeeIds: [one.id], date: '2026-11-05' }, HR, ' 15/2 ');
    expect(own.number).toBe('15/2');
    expect(w.db.queries[0].sql).toContain('pg_advisory_xact_lock');
  });

  it('лише обрані зміни; без змін — помилка', async () => {
    const { a } = queue();
    const pick = changes().rows.find((ch) => ch.type === 'LAST_NAME')!;
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id], changeIds: [pick.id] }, HR);
    expect(letter.notices).toHaveLength(1);
    expect(changes().rows.find((ch) => ch.type === 'ACTUAL_ADDRESS')?.letterId).toBeNull();
    const idle = w.seedEmployee();
    await expect(service.createChangeNotices({ employeeIds: [idle.id] }, HR)).rejects.toThrow('Немає змін');
  });

  it('createChangeNotice (одна людина): тема з ПІБ, працівник у листі', async () => {
    const { a } = queue();
    const letter = await service.createChangeNotice({ employeeId: a.id, date: '2026-11-05' } as never, HR);
    expect(letter.subject).toContain('Бойко');
    expect(letter.employee?.id).toBe(a.id);
  });
});

describe('LettersService.copyNotice — «Створити таке саме»', () => {
  it('нова чернетка з тим самим повідомленням по тому ж працівнику: ті самі зміни, оригінал не чіпається', async () => {
    const { a, b } = queue();
    const [original] = await service.createChangeNotices({ employeeIds: [a.id, b.id], date: '2026-11-05' }, HR);
    const data = original.notices.find((n) => n.changeType === 'DATA')!;
    const before = changes().rows.length;

    const copy = await service.copyNotice(data.id, HR);
    expect(copy.id).not.toBe(original.id);
    expect(copy.status).toBe('DRAFT');
    expect(copy.employee?.id).toBe(a.id);
    expect(copy.notices).toHaveLength(1);
    expect(copy.notices[0]).toMatchObject({ employeeId: a.id, changeType: 'DATA' });
    // only the data changes of Бойко are copied — not the hire of Андрієнко from the same letter
    const copied = changes().rows.filter((c) => c.letterId === copy.id);
    expect(copied.map((c) => [c.type, c.newValue, c.effectiveDate])).toEqual([
      ['LAST_NAME', 'Бойко', '2026-11-02'],
      ['ACTUAL_ADDRESS', 'м. Тестове, вул. Нова, 1', '2026-11-03'],
    ]);
    expect(changes().rows.length).toBe(before + 2);
    expect(changes().rows.filter((c) => c.letterId === original.id)).toHaveLength(3);
  });

  it('повідомлення про прийняття — так само одне, своє', async () => {
    const { b } = queue();
    const [original] = await service.createChangeNotices({ employeeIds: [b.id] }, HR);
    const copy = await service.copyNotice(original.notices[0].id, HR);
    expect(copy.notices.map((n) => n.changeType)).toEqual(['HIRE']);
  });

  it('чужа юрособа — не знайдено; працівника вже немає — зрозуміла помилка', async () => {
    const { a } = queue();
    const [original] = await service.createChangeNotices({ employeeIds: [a.id] }, HR);
    await expect(service.copyNotice(original.notices[0].id, HR, 'other-entity')).rejects.toThrow('не знайдено');
    notices().rows[0].employeeId = null;
    await expect(service.copyNotice(original.notices[0].id, HR)).rejects.toThrow('немає в обліку');
  });
});

describe('LettersService.createExternalNotice — внесене вручну', () => {
  it('надісланий лист зі справжнім номером, зміни прив’язано, у журналі CREATE', async () => {
    const { a } = queue();
    const ids = changes()
      .rows.filter((ch) => ch.employeeId === a.id)
      .map((ch) => ch.id);
    const letter = await service.createExternalNotice(
      {
        employeeId: a.id,
        changeIds: ids,
        date: '2026-10-01',
        number: '7/10',
        changeType: 'DATA',
        description: '  нова адреса ',
      } as never,
      HR,
    );
    expect(letter).toMatchObject({ number: '7/10', status: 'SENT', external: true });
    expect(JSON.parse(notices().rows[0].content).change).toBe('нова адреса');
    expect(w.db.getRepository(AuditLog).rows.at(-1)).toMatchObject({ entity: 'letter', action: 'CREATE' });
    // the letter page shows the same text as for a notice made in the system
    const items = letter.notices[0].items;
    expect(items.length).toBeGreaterThan(5);
    expect(items).toContainEqual(expect.objectContaining({ value: 'нова адреса' }));
  });

  it('чужі чи вже повідомлені зміни — помилка біля поля', async () => {
    const { a, c } = queue();
    const foreign = changes().rows.find((ch) => ch.employeeId === c.id)!;
    await expect(
      service.createExternalNotice(
        { employeeId: a.id, changeIds: [foreign.id], date: '2026-10-01', number: '1', changeType: 'DATA' } as never,
        HR,
      ),
    ).rejects.toMatchObject({ response: { errors: [expect.objectContaining({ field: 'changeIds' })] } });
  });
});

describe('LettersService: редагування, видалення, надсилання', () => {
  async function draft() {
    const { a } = queue();
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id] }, HR);
    return letter;
  }

  it('чернетка бере з картки те, що додали після формування (ВОД); переданий лист — ні', async () => {
    const { a } = queue();
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id] }, HR);
    const before = await service.get(letter.id);
    expect(before.notices[0].gaps).toContain('п. 3 — військово-обліковий документ');
    const docs = w.db.getRepository<MilitaryDocument>(MilitaryDocument);
    docs.seed({ employeeId: a.id, type: 'Військовий квиток', series: 'АБ', number: '123456', sortOrder: 0 } as never);
    const after = await service.get(letter.id);
    expect(after.notices[0].gaps).not.toContain('п. 3 — військово-обліковий документ');
    const [row] = notices().rows.filter((n) => n.letterId === letter.id);
    expect(JSON.parse(row.content).militaryDoc).toBe('Військовий квиток серія АБ № 123456');

    await service.markSent(letter.id, HR, { method: 'HAND' });
    docs.rows.splice(0);
    await service.get(letter.id);
    const [kept] = notices().rows.filter((n) => n.letterId === letter.id);
    expect(JSON.parse(kept.content).militaryDoc).toBe('Військовий квиток серія АБ № 123456');
  });

  it('update: новий ТЦК і тема; неіснуючий ТЦК — помилка; надісланий — не можна', async () => {
    const letter = await draft();
    const updated = await service.update(letter.id, { tckId: 't2', subject: 'Нова тема' } as never);
    expect(updated).toMatchObject({ tckId: 't2', subject: 'Нова тема' });
    await expect(service.update(letter.id, { tckId: 'nope' } as never)).rejects.toThrow('ТЦК не знайдено');
    await service.markSent(letter.id, HR, { method: 'POST' });
    await expect(service.update(letter.id, { subject: 'x' } as never)).rejects.toThrow(
      'Надісланий лист змінювати не можна',
    );
  });

  it('зафіксований для підпису: зміст не змінюється', async () => {
    const letter = await draft();
    letters().rows[0].documentKey = 'k1';
    await expect(service.update(letter.id, { number: '1' } as never)).rejects.toThrow('зафіксовано');
  });

  it('remove: зміни повертаються в чергу; надісланий чи підписаний — не можна', async () => {
    const letter = await draft();
    await service.remove(letter.id);
    expect(letters().rows).toHaveLength(0);
    expect(changes().rows.filter((ch) => ch.letterId)).toHaveLength(0);
    const second = await draft();
    signatures().seed({ letterId: second.id, fileKey: 'f', signerName: 'x', certSerial: '1', size: 1 } as never);
    await expect(service.remove(second.id)).rejects.toThrow('Підписаний');
    await service.markSent(second.id, HR, { method: 'HAND' });
    await expect(service.remove(second.id)).rejects.toThrow('Надісланий');
    await expect(service.remove('nope')).rejects.toThrow('Лист не знайдено');
  });

  it('markSent: статус, спосіб, трек-номер, журнал SEND; повторно — не можна', async () => {
    const letter = await draft();
    const sent = await service.markSent(letter.id, HR, { method: 'POST', track: ' RR123456789UA ' });
    expect(sent).toMatchObject({ status: 'SENT', sentMethod: 'POST', sentTrack: 'RR123456789UA', proofs: [] });
    expect(sent.sentAt).toBeInstanceOf(Date);
    const log = w.db.getRepository(AuditLog).rows.find((r) => r.action === 'SEND');
    expect(log?.diff).toMatchObject({ channel: [null, 'POST'], sentTrack: [null, 'RR123456789UA'] });
    await expect(service.markSent(letter.id, HR, { method: 'HAND' })).rejects.toThrow('вже позначено');
  });

  it('markSent: дата передачі заднім числом, але не раніше дати листа', async () => {
    // 22:30 UTC is already the next day in Kyiv: the date is read in Kyiv time, not UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T22:30:00Z') });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const letter = await draft();
    await expect(service.markSent(letter.id, HR, { method: 'HAND', sentDate: '2000-01-01' })).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'sentDate' })] },
    });
    const sent = await service.markSent(letter.id, HR, { method: 'HAND', sentDate: letter.date });
    expect(kyivIsoDate(sent.sentAt as Date)).toBe(letter.date);
  });

  it('updateDelivery: вхідний № і дата ТЦК, журнал змін; до передачі — не можна', async () => {
    const letter = await draft();
    await expect(service.updateDelivery(letter.id, HR, { receivedNumber: '1' })).rejects.toThrow('спершу позначте');
    await service.markSent(letter.id, HR, { method: 'POST' });
    const updated = await service.updateDelivery(letter.id, HR, {
      receivedNumber: ' 4512/вх ',
      receivedDate: letter.date,
    });
    expect(updated).toMatchObject({ receivedNumber: '4512/вх', receivedDate: letter.date, sentMethod: 'POST' });
    const log = w.db.getRepository(AuditLog).rows.find((r) => r.action === 'UPDATE');
    expect(log?.diff).toMatchObject({ receivedNumber: ['', '4512/вх'] });
    await expect(service.updateDelivery(letter.id, HR, { receivedDate: '2000-01-01' })).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'receivedDate' })] },
    });
    const cleared = await service.updateDelivery(letter.id, HR, { receivedDate: null });
    expect(cleared.receivedDate).toBeNull();
  });

  it('addProof: файл у сховищі, хеш, журнал; дубль і чернетка — відмова; видалення пишеться в журнал', async () => {
    const letter = await draft();
    const pdf = {
      buffer: Buffer.from('%PDF-1.7 скан'),
      originalname: Buffer.from('скан ТЦК.pdf').toString('latin1'),
      size: 1,
    };
    await expect(service.addProof(letter.id, pdf, HR)).rejects.toThrow('спершу позначте');
    await service.markSent(letter.id, HR, { method: 'HAND' });
    const proof = await service.addProof(letter.id, pdf, HR);
    expect(proof).toMatchObject({ fileName: 'скан ТЦК.pdf', mime: 'application/pdf' });
    expect(uploads.assertSafe).toHaveBeenCalledWith(pdf.buffer, 'скан ТЦК.pdf', 'proof', { user: HR });
    const stored = proofs().rows[0];
    expect(stored.sha256).toBe(sha256(pdf.buffer));
    expect(files.get(stored.fileKey)).toEqual(pdf.buffer);
    await expect(service.addProof(letter.id, pdf, HR)).rejects.toThrow('вже додано');
    expect((await service.get(letter.id)).proofs).toHaveLength(1);

    const file = await service.proofFile(letter.id, proof.id);
    expect(file).toMatchObject({ fileName: 'скан ТЦК.pdf', mime: 'application/pdf' });
    files.set(stored.fileKey, Buffer.from('змінено'));
    await expect(service.proofFile(letter.id, proof.id)).rejects.toThrow('Цілісність');

    await service.removeProof(letter.id, proof.id, HR);
    expect(proofs().rows).toHaveLength(0);
    const log = w.db.getRepository(AuditLog).rows.find((r) => r.action === 'DELETE');
    expect(String(log?.diff.proof?.[0])).toContain('скан ТЦК.pdf');
  });

  it('addProof: без файлу, завеликий, не більше 10 до листа', async () => {
    const letter = await draft();
    await service.markSent(letter.id, HR, { method: 'EMAIL' });
    await expect(service.addProof(letter.id, undefined, HR)).rejects.toThrow('Оберіть файл');
    const big = { buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 1), originalname: 'a.pdf', size: 1 };
    await expect(service.addProof(letter.id, big, HR)).rejects.toThrow('5 МБ');
    for (let i = 0; i < 10; i++) {
      await service.addProof(letter.id, { buffer: Buffer.from(`%PDF-${i}`), originalname: `${i}.pdf`, size: 1 }, HR);
    }
    await expect(
      service.addProof(letter.id, { buffer: Buffer.from('%PDF-x'), originalname: 'x.pdf', size: 1 }, HR),
    ).rejects.toThrow('не більше 10');
  });

  it('notices: у картці працівника видно спосіб передачі, вхідний № ТЦК і кількість підтверджень', async () => {
    const letter = await draft();
    await service.markSent(letter.id, HR, { method: 'POST', track: 'RR1UA' });
    await service.updateDelivery(letter.id, HR, { receivedNumber: '77', receivedDate: letter.date });
    await service.addProof(letter.id, { buffer: Buffer.from('%PDF-1'), originalname: 'a.pdf', size: 1 }, HR);
    const [listed] = await service.list({});
    expect(listed).toMatchObject({ sentMethod: 'POST', receivedNumber: '77', proofCount: 1 });
    const [row] = await service.notices({ letterId: letter.id });
    expect(row.letter).toMatchObject({
      status: 'SENT',
      sentMethod: 'POST',
      sentTrack: 'RR1UA',
      receivedNumber: '77',
      proofCount: 1,
    });
  });

  it('assertAccess: чужий лист — «не знайдено»', async () => {
    const letter = await draft();
    await expect(service.assertAccess(letter.id, 'le1')).resolves.toBeUndefined();
    await expect(service.assertAccess(letter.id, 'le2')).rejects.toThrow('Лист не знайдено');
  });
});

describe('LettersService: документи', () => {
  it('повідомлення ТЦК → .docx з номером і прізвищем', async () => {
    const { a } = queue();
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id] }, HR);
    const file = await service.document(letter.id);
    expect(file.filename).toBe(`Повідомлення ${letter.number} Бойко.docx`);
    expect(file.buffer.subarray(0, 2).toString()).toBe('PK');
  });

  it('«Надіслані»: усі повідомлення, пошук за ПІБ, стан передачі, сторінки', async () => {
    const { a, b, c } = queue();
    const [l1, l2] = await service.createChangeNotices({ employeeIds: [a.id, b.id, c.id] }, HR);
    const all = await service.noticeRegistry({});
    expect(all).toMatchObject({ total: 3, page: 1, pageSize: 50 });
    expect((await service.noticeRegistry({ q: 'бойк' })).items.map((n) => n.employeeName.split(' ')[0])).toEqual([
      'Бойко',
    ]);
    // the fake database cascades a saved letter into its changes — the state is set on the rows directly
    Object.assign(
      letters().rows.find((l) => l.id === l1.id)!,
      { status: 'SENT', receivedNumber: '45' },
    );
    const rec = await service.noticeRegistry({ state: 'received' });
    expect(rec.total).toBe(l1.notices.length);
    expect((await service.noticeRegistry({ state: 'draft' })).items.every((n) => n.letter.id === l2.id)).toBe(true);
    expect((await service.noticeRegistry({ state: 'sent' })).total).toBe(0);
    expect((await service.noticeRegistry({}, 'le-other')).total).toBe(0);
  });

  it('окреме повідомлення та історія повідомлень працівника', async () => {
    const { a, b } = queue();
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id, b.id] }, HR);
    const list = await service.notices({ employeeId: a.id } as never);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ sequence: 2, letter: { number: letter.number } });
    const one = await service.noticeDocument(list[0].id);
    expect(one.filename).toBe(`Повідомлення Бойко (до листа ${letter.number}).docx`);
    const text = await docxText(one.buffer);
    expect(text).not.toContain('вих. №');
    expect(text).toContain('ПОВІДОМЛЕННЯ');
    await expect(service.noticeDocument(list[0].id, 'le2')).rejects.toThrow('Повідомлення не знайдено');
  });

  it('списки й відомість — через звіти; невідомий тип — помилка', async () => {
    const lists = await service.createReportLetter(
      { legalEntityId: 'le1', type: 'LISTS', reportDate: '2026-11-01', date: '2026-11-02' } as never,
      HR,
    );
    expect((await service.document(lists.id)).filename).toBe(`Списки ${lists.number} 2026-11-01.docx`);
    const report = await service.createReportLetter(
      { legalEntityId: 'le1', type: 'OPERATIONAL_REPORT', reportDate: '2026-11-01' } as never,
      HR,
    );
    expect((await service.document(report.id)).filename).toContain('Відомість');
    const other = letters().seed({
      type: 'OTHER',
      number: '1',
      date: '2026-11-01',
      year: 2026,
      sequence: 99,
      params: {},
    } as never)[0];
    await expect(service.document(other.id)).rejects.toThrow('не формується');
  });

  it('витяг для ТЦК без жодної людини — не створюється', async () => {
    reports.lists.mockResolvedValueOnce({ rows: [] });
    await expect(
      service.createReportLetter(
        { legalEntityId: 'le1', type: 'LISTS', reportDate: '2026-11-01', byTck: true, tckId: 't1' } as never,
        HR,
      ),
    ).rejects.toThrow('Витяг не потрібен');
    await expect(
      service.createReportLetter(
        { legalEntityId: 'le1', type: 'LISTS', reportDate: '2026-11-01', byTck: true } as never,
        HR,
      ),
    ).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'tckId' })] },
    });
  });

  it('кілька юросіб — документ потребує вибору юрособи', async () => {
    await expect(service.createReportLetter({ type: 'LISTS', reportDate: '2026-11-01' } as never, HR)).rejects.toThrow(
      'Оберіть юридичну особу',
    );
  });

  it('сформовані списки: лист бере дату і рядки знімка', async () => {
    const letter = await service.createReportLetter(
      { legalEntityId: 'le1', type: 'LISTS', reportDate: '2026-12-31', snapshotId: 's1' } as never,
      HR,
    );
    expect(letter.subject).toContain('01.11.2026');
    expect(letter.params).toMatchObject({ snapshotId: 's1', reportDate: '2026-11-01' });
  });

  it('звірка: супровідний, опис ф107 і весь пакет у zip', async () => {
    const e = w.seedEmployee({
      id: 'e1',
      militaryDocuments: [
        {
          type: 'Електронний військово-обліковий документ',
          number: '',
          sortOrder: 0,
          generatedDate: '2026-01-01',
          generatedTime: '10:00',
        },
      ],
    });
    expect(e.id).toBe('e1');
    const letter = await service.createReportLetter(
      { legalEntityId: 'le1', type: 'LISTS', reportDate: '2026-11-01', tckId: 't1' } as never,
      HR,
    );
    expect((await service.reconciliation(letter.id, 'cover')).filename).toContain('Супровідний лист');
    expect((await service.reconciliation(letter.id, 'inventory')).filename).toContain('Опис вкладення ф107');
    const all = await service.reconciliation(letter.id, 'all');
    const zip = await JSZip.loadAsync(all.buffer);
    expect(Object.keys(zip.files)).toHaveLength(4);
    const notice = letters().seed({
      type: 'OPERATIONAL_REPORT',
      number: '2',
      date: '2026-11-01',
      year: 2026,
      sequence: 98,
      params: {},
    } as never)[0];
    await expect(service.reconciliation(notice.id, 'cover')).rejects.toThrow('лише для листів зі списками');
  });

  it('звірка без людей — не потрібна', async () => {
    reports.lists.mockResolvedValueOnce({ rows: [] });
    const letter = letters().seed({
      type: 'LISTS',
      number: '3',
      date: '2026-11-01',
      year: 2026,
      sequence: 97,
      params: { reportDate: '2026-11-01' },
    } as never)[0];
    await expect(service.reconciliation(letter.id, 'cover')).rejects.toThrow('звірка не потрібна');
  });

  it('опис ф107 і пакет «для пошти» для листа з повідомленнями', async () => {
    const { a } = queue();
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id] }, HR);
    expect((await service.inventory(letter.id)).filename).toContain('ф107');
    const pack = await service.postPackage(letter.id);
    expect(pack.filename).toBe(`Для пошти ${letter.number}.zip`);
    const noTck = letters().seed({
      type: 'OTHER',
      number: '4',
      date: '2026-11-01',
      year: 2026,
      sequence: 96,
      params: {},
    } as never)[0];
    await expect(service.inventory(noTck.id)).rejects.toThrow('Оберіть ТЦК');
  });

  it('наклейки: порожній вибір, чужі листи, одна наклейка з номером', async () => {
    const { a } = queue();
    const [letter] = await service.createChangeNotices({ employeeIds: [a.id] }, HR);
    await expect(service.labels([])).rejects.toThrow('хоча б один');
    await expect(service.labels([letter.id], 'le2')).rejects.toThrow('Деякі листи не знайдено');
    expect((await service.labels([letter.id])).filename).toBe(`Наклейка ${letter.number}.docx`);
    const print = await service.labelPrintData([letter.id]);
    expect(print.groups[0].labels[0].recipient).toBeTruthy();
  });

  it('зафіксований документ: перевірка цілісності й підписи .p7s', async () => {
    const doc = Buffer.from('signed document');
    files.set('doc-key', doc);
    files.set('sig-key', Buffer.from('p7s'));
    const [letter] = letters().seed({
      type: 'OTHER',
      number: '5',
      date: '2026-11-01',
      year: 2026,
      sequence: 95,
      params: {},
      documentKey: 'doc-key',
      documentSha256: sha256(doc),
      documentFilename: 'Лист.docx',
    } as never);
    signatures().seed({ letterId: letter.id, fileKey: 'sig-key', signerName: 'x', certSerial: '1', size: 3 } as never);
    expect((await service.document(letter.id)).filename).toBe('Лист.docx');
    const attachments = await service.signedAttachments(letter.id);
    expect(attachments?.map((x) => x.filename)).toEqual(['Лист.docx', 'Лист.docx.p7s']);
    files.set('doc-key', Buffer.from('tampered'));
    await expect(service.frozenDocument(letter.id)).rejects.toThrow('Цілісність');
    const plain = letters().seed({
      type: 'OTHER',
      number: '6',
      date: '2026-11-01',
      year: 2026,
      sequence: 94,
      params: {},
    } as never)[0];
    await expect(service.frozenDocument(plain.id)).rejects.toThrow('зафіксуйте');
    expect(await service.signedAttachments(plain.id)).toBeNull();
  });

  it('внесене вручну — документа немає', async () => {
    const { a } = queue();
    const letter = await service.createExternalNotice(
      { employeeId: a.id, date: '2026-10-01', number: '7', changeType: 'DATA' } as never,
      HR,
    );
    await expect(service.document(letter.id)).rejects.toThrow('внесено вручну');
  });
});

describe('LettersService: «Відомість ВТО»', () => {
  it('лист: тема зі «станом на», ТЦК з реквізитів відомості, знімок у параметрах — не змінюється потім', async () => {
    const letter = await service.createVtoLetter({ legalEntityId: 'le1', reportDate: '2026-12-01' }, HR);
    expect(vto.statement).toHaveBeenCalledWith('le1', '2026-12-01');
    expect(letter).toMatchObject({
      type: 'VTO_STATEMENT',
      tckId: 't1',
      legalEntityId: 'le1',
      subject: 'Відомість про наявність і технічний стан транспортних засобів і техніки станом на 01.12.2026',
      params: {
        reportDate: '2026-12-01',
        vtoSummary: {
          reportDate: '2026-12-01',
          vehicles: 1,
          driversTotal: 2,
          driversLiable: 1,
          tckName: 'Шевченківський РТЦК та СП',
        },
      },
    });
    expect(letter.number).toMatch(/^ВО-\d+$/);
    // the statement itself never goes through the letter API
    expect(letter.params).not.toHaveProperty('vto');
    letters().qb({ getMany: () => letters().rows.map((r) => letters().hydrate({ ...r })) });
    expect((await service.list({} as never, 'le1'))[0].params).not.toHaveProperty('vto');
    // at rest: encrypted, no name in plain text; decrypted — exactly the statement formed
    const stored = letters().rows[0].params as Record<string, unknown>;
    expect(stored.vto).toMatch(/^enc:v1:/);
    expect(JSON.stringify(stored)).not.toContain('Водієнко');
    expect(readVtoSnapshot(stored)).toEqual(VTO_SNAPSHOT);
    // a later statement (the vehicles changed) never reaches the letter already formed
    vto.statement.mockResolvedValueOnce({ snapshot: { ...VTO_SNAPSHOT, driversTotal: 9 }, tckId: 't1' });
    expect((await service.get(letter.id)).params).toMatchObject({ vtoSummary: { driversTotal: 2 } });
  });

  it('інший ТЦК листа — і у відомості адресат той самий', async () => {
    const letter = await service.createVtoLetter({ legalEntityId: 'le1', reportDate: '2026-12-01' }, HR);
    const moved = await service.update(letter.id, { tckId: 't2' });
    expect(moved.tckId).toBe('t2');
    expect(moved.params).toMatchObject({ vtoSummary: { tckName: 'Франківський РТЦК та СП', driversTotal: 2 } });
    const stored = letters().rows.find((r) => r.id === letter.id)!.params as Record<string, unknown>;
    expect(stored.vto).toMatch(/^enc:v1:/);
    expect(readVtoSnapshot(stored)).toMatchObject({ tckName: 'Франківський РТЦК та СП', driversTotal: 2 });
  });

  it('ТЦК не обрано — 400 біля поля tckId, лист не створено', async () => {
    vto.statement.mockResolvedValueOnce({ snapshot: VTO_SNAPSHOT, tckId: null });
    await expect(service.createVtoLetter({ legalEntityId: 'le1', reportDate: '2026-12-01' }, HR)).rejects.toMatchObject(
      {
        status: 400,
        response: {
          errors: [
            expect.objectContaining({
              field: 'tckId',
              message: 'Оберіть ТЦК, якому подається відомість, у реквізитах відомості ВТО',
            }),
          ],
        },
      },
    );
    expect(letters().rows).toHaveLength(0);
  });

  it('документ, опис ф107 і пакет «для пошти» — зі знімка листа', async () => {
    const builder = await import('../documents/vto.builder.js');
    const letter = await service.createVtoLetter(
      { legalEntityId: 'le1', reportDate: '2026-12-01', date: '2026-12-02' },
      HR,
    );
    const doc = await service.document(letter.id);
    expect(doc.filename).toBe(`Відомість ВТО ${letter.number} 2026-12-01.docx`);
    expect(builder.buildVtoDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        letter: { number: letter.number, date: '2026-12-02' },
        snapshot: VTO_SNAPSHOT,
        tck: expect.objectContaining({ id: 't1' }),
      }),
    );
    expect((await service.inventory(letter.id)).filename).toBe(`Опис вкладення ф107 ${letter.number}.docx`);
    expect(builder.vtoInventoryItems).toHaveBeenCalledWith(
      { number: letter.number, date: '2026-12-02' },
      VTO_SNAPSHOT,
      expect.objectContaining({ tck: expect.objectContaining({ id: 't1' }) }),
    );
    const pack = await JSZip.loadAsync((await service.postPackage(letter.id)).buffer);
    expect(Object.keys(pack.files)).toEqual([
      `1 Відомість ВТО ${letter.number} 2026-12-01.docx`,
      `2 Опис вкладення ф107 ${letter.number}.docx`,
      `3 Наклейка ${letter.number}.docx`,
    ]);
  });

  it('лист, сформований до шифрування (знімок відкритим об’єктом), — документ є, API показує лише підсумок', async () => {
    const builder = await import('../documents/vto.builder.js');
    const legacy = letters().seed({
      type: 'VTO_STATEMENT',
      legalEntityId: 'le1',
      number: '9',
      date: '2026-12-01',
      year: 2026,
      sequence: 92,
      tckId: 't1',
      params: { reportDate: '2026-12-01', vto: VTO_SNAPSHOT },
    } as never)[0];
    await service.document(legacy.id);
    expect(builder.buildVtoDocument).toHaveBeenLastCalledWith(expect.objectContaining({ snapshot: VTO_SNAPSHOT }));
    const view = await service.get(legacy.id);
    expect(view.params).not.toHaveProperty('vto');
    expect(view.params).toMatchObject({ vtoSummary: { vehicles: 1, driversTotal: 2 } });
  });

  it('лист без знімка (пошкоджений) — зрозуміла помилка, а не порожня відомість', async () => {
    const broken = letters().seed({
      type: 'VTO_STATEMENT',
      number: '8',
      date: '2026-12-01',
      year: 2026,
      sequence: 93,
      tckId: 't1',
      params: { reportDate: '2026-12-01' },
    } as never)[0];
    await expect(service.document(broken.id)).rejects.toThrow('сформуйте відомість заново');
    await expect(service.inventory(broken.id)).rejects.toThrow('сформуйте відомість заново');
  });
});

describe('LettersService: «Повідомлення про відчуження» (п. 15, 7 днів)', () => {
  it('лист: тема з транспортом, ТЦК з реквізитів відомості, знімок зашифровано, id і дати — відкрито', async () => {
    const letter = await service.createVtoDisposalLetter({ legalEntityId: 'le1', vehicleIds: ['v1'] }, HR);
    expect(vto.disposal).toHaveBeenCalledWith('le1', ['v1']);
    expect(letter).toMatchObject({
      type: 'VTO_DISPOSAL_NOTICE',
      tckId: 't1',
      legalEntityId: 'le1',
      subject: 'Повідомлення про відчуження транспортних засобів: Уявна-100 ВС0001АА',
      params: { vtoDisposalRefs: [{ vehicleId: 'v1', disposedAt: '2026-12-10' }] },
    });
    expect(letter.params).not.toHaveProperty('vtoDisposal');
    const stored = letters().rows[0].params as Record<string, unknown>;
    expect(stored.vtoDisposal).toMatch(/^enc:v1:/);
    expect(JSON.stringify(stored)).not.toContain('Покупченко');
    expect(readDisposalSnapshot(stored)).toEqual(DISPOSAL_SNAPSHOT);
  });

  it('кілька одиниць — кількість у темі; інший ТЦК листа — і в знімку', async () => {
    const two = {
      ...DISPOSAL_SNAPSHOT,
      vehicles: [...DISPOSAL_SNAPSHOT.vehicles, { ...DISPOSAL_SNAPSHOT.vehicles[0], vehicleId: 'v2' }],
    };
    vto.disposal.mockResolvedValueOnce({ snapshot: two, tckId: 't1' });
    const letter = await service.createVtoDisposalLetter({ legalEntityId: 'le1', vehicleIds: ['v1', 'v2'] }, HR);
    expect(letter.subject).toBe('Повідомлення про відчуження транспортних засобів (2 од.)');
    await service.update(letter.id, { tckId: 't2' });
    const stored = letters().rows.find((r) => r.id === letter.id)!.params as Record<string, unknown>;
    expect(readDisposalSnapshot(stored)).toMatchObject({ tckName: 'Франківський РТЦК та СП' });
  });

  it('ТЦК не обрано — 400 біля поля tckId, лист не створено', async () => {
    vto.disposal.mockResolvedValueOnce({ snapshot: DISPOSAL_SNAPSHOT, tckId: null });
    await expect(
      service.createVtoDisposalLetter({ legalEntityId: 'le1', vehicleIds: ['v1'] }, HR),
    ).rejects.toMatchObject({ status: 400, response: { errors: [expect.objectContaining({ field: 'tckId' })] } });
    expect(letters().rows).toHaveLength(0);
  });

  it('документ, опис ф107 і пакет «для пошти» — зі знімка листа; без знімка — зрозуміла помилка', async () => {
    const builder = await import('../documents/vto-disposal.builder.js');
    const letter = await service.createVtoDisposalLetter(
      { legalEntityId: 'le1', vehicleIds: ['v1'], date: '2026-12-14' },
      HR,
    );
    const doc = await service.document(letter.id);
    expect(doc.filename).toBe(`Повідомлення про відчуження ТЗ ${letter.number}.docx`);
    expect(builder.buildVtoDisposalNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        letter: { number: letter.number, date: '2026-12-14' },
        snapshot: DISPOSAL_SNAPSHOT,
        tck: expect.objectContaining({ id: 't1' }),
      }),
    );
    expect((await service.inventory(letter.id)).filename).toBe(`Опис вкладення ф107 ${letter.number}.docx`);
    expect(builder.vtoDisposalInventoryItems).toHaveBeenCalledWith(
      { number: letter.number, date: '2026-12-14' },
      DISPOSAL_SNAPSHOT,
    );
    const pack = await JSZip.loadAsync((await service.postPackage(letter.id)).buffer);
    expect(Object.keys(pack.files)).toHaveLength(3);
    const broken = letters().seed({
      type: 'VTO_DISPOSAL_NOTICE',
      number: '8',
      date: '2026-12-01',
      year: 2026,
      sequence: 93,
      tckId: 't1',
      params: {},
    } as never)[0];
    await expect(service.document(broken.id)).rejects.toThrow('сформуйте повідомлення заново');
    await expect(service.inventory(broken.id)).rejects.toThrow('сформуйте повідомлення заново');
  });
});

describe('LettersService.list', () => {
  it('без ключа документа, з позначкою «зафіксовано» і ПІБ працівника', async () => {
    const { a } = queue();
    await service.createChangeNotice({ employeeId: a.id } as never, HR);
    letters().qb({ getMany: () => letters().rows.map((r) => letters().hydrate({ ...r, documentKey: 'k' })) });
    const [row] = await service.list({} as never, 'le1');
    expect(row).not.toHaveProperty('documentKey');
    expect(row.frozen).toBe(true);
    expect(row.employee?.fullName).toContain('Бойко');
  });
});
