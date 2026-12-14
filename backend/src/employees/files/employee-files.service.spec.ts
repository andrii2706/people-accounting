import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../../test/fake-db.js';
import { HR, person } from '../../../test/fixtures.js';
import { AuditService } from '../../audit/audit.service.js';
import { sha256 } from '../../common/utils/hash.utils.js';
import type { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import type { SecurityService } from '../../security/security.service.js';
import { UploadGuardService } from '../../security/upload-guard.service.js';
import type { StorageService } from '../../storage/storage.service.js';
import { AuditLog } from '../entities/audit-log.entity.js';
import { EmployeeFile } from '../entities/employee-file.entity.js';
import { Employee } from '../entities/employee.entity.js';
import { EmployeeFilesService } from './employee-files.service.js';

let db: FakeDb;
let objects: Map<string, Buffer>;
let storage: { put: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
let security: { record: ReturnType<typeof vi.fn> };
let service: EmployeeFilesService;

const rows = () => db.getRepository<EmployeeFile>(EmployeeFile).rows;
const journal = () => db.getRepository<AuditLog>(AuditLog).rows;
const pdf = (text = 'скан', name = 'Військовий квиток Вигаданого.pdf') => ({
  buffer: Buffer.from(`%PDF-1.7 ${text}`),
  // multer hands the name over in latin1
  originalname: Buffer.from(name).toString('latin1'),
});

beforeEach(() => {
  db = new FakeDb();
  db.getRepository(Employee).seed(
    { id: 'e1', ...person() } as never,
    {
      id: 'e2',
      ...person({ lastName: 'Звільнений', dismissalDate: '2026-11-30' }),
    } as never,
  );
  objects = new Map();
  storage = {
    put: vi.fn(async (key: string, data: Buffer) => {
      objects.set(key, data);
      return { key, size: data.length };
    }),
    get: vi.fn(async (key: string) => objects.get(key)),
    delete: vi.fn(async (key: string) => void objects.delete(key)),
  };
  security = { record: vi.fn() };
  const entities = {
    requisites: async () => ({ fullName: 'ТОВ «Вигадана компанія»', shortName: '' }),
    responsible: async () => null,
  } as unknown as LegalEntitiesService;
  service = new EmployeeFilesService(
    db.getRepository(EmployeeFile) as never,
    db.getRepository(Employee) as never,
    storage as unknown as StorageService,
    new UploadGuardService(security as unknown as SecurityService),
    new AuditService(db.getRepository(AuditLog) as never),
    entities,
  );
});

describe('копії ВОД: завантаження', () => {
  it('PDF — у сховищі зашифрований, хеш і назва в записі, у журналі лише id', async () => {
    const file = pdf();
    const saved = await service.upload('e1', file, HR);
    expect(saved).toMatchObject({
      kind: 'VOD_COPY',
      filename: 'Військовий квиток Вигаданого.pdf',
      mime: 'application/pdf',
    });
    expect(saved).not.toHaveProperty('fileKey');
    const [row] = rows();
    expect(row.sha256).toBe(sha256(file.buffer));
    expect(row.fileKey).toMatch(/^employees\/e1\/vod-[0-9a-f-]+\.enc$/);
    const stored = objects.get(row.fileKey)!;
    expect(stored.includes(file.buffer)).toBe(false);
    const log = journal().find((r) => r.entity === 'employee-file' && r.action === 'CREATE');
    expect(log).toMatchObject({ entityId: saved.id, diff: { employeeId: [null, 'e1'] } });
    expect(JSON.stringify(log?.diff)).not.toContain('Вигаданого');
  });

  it('JPEG і PNG — так; без файлу, понад 5 МБ, не той вміст, дубль — відмова', async () => {
    const jpeg = { buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]), originalname: 'фото.jpg' };
    const png = { buffer: Buffer.from('89504e470d0a1a0a0001', 'hex'), originalname: 'фото.png' };
    expect((await service.upload('e1', jpeg, HR)).mime).toBe('image/jpeg');
    expect((await service.upload('e1', png, HR)).mime).toBe('image/png');
    await expect(service.upload('e1', undefined, HR)).rejects.toThrow('Оберіть файл');
    const big = { buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 1), originalname: 'a.pdf' };
    await expect(service.upload('e1', big, HR)).rejects.toThrow('5 МБ');
    const exe = { buffer: Buffer.from('MZ\x90\x00program'), originalname: 'квиток.pdf' };
    await expect(service.upload('e1', exe, HR)).rejects.toThrow();
    const docx = { buffer: Buffer.from('PK\x03\x04word'), originalname: 'квиток.docx' };
    await expect(service.upload('e1', docx, HR)).rejects.toThrow();
    await expect(service.upload('e1', jpeg, HR)).rejects.toThrow('уже додано');
    expect(rows()).toHaveLength(2);
  });

  it('не більше 10 на працівника; неіснуючий працівник — «не знайдено»', async () => {
    for (let i = 0; i < 10; i++) await service.upload('e1', pdf(String(i), `${i}.pdf`), HR);
    await expect(service.upload('e1', pdf('x', 'x.pdf'), HR)).rejects.toThrow('не більше 10');
    await expect(service.upload('nobody', pdf(), HR)).rejects.toThrow('не знайдено');
  });
});

describe('копії ВОД: завантаження назад, видалення', () => {
  it('файл розшифровано як був; змінений у сховищі — «цілісність порушено»; журнал — EXPORT з id', async () => {
    const file = pdf();
    const saved = await service.upload('e1', file, HR);
    const back = await service.download('e1', saved.id, HR);
    expect(back.buffer.equals(file.buffer)).toBe(true);
    expect(back).toMatchObject({ filename: 'Військовий квиток Вигаданого.pdf', mime: 'application/pdf' });
    expect(journal().some((r) => r.action === 'EXPORT' && r.entityId === saved.id)).toBe(true);
    // a file of another card by its id — not found
    await expect(service.download('e2', saved.id, HR)).rejects.toThrow('не знайдено');
    objects.set(rows()[0].fileKey, Buffer.from('змінено'));
    await expect(service.download('e1', saved.id, HR)).rejects.toThrow('Цілісність');
  });

  it('видалення: запис і об’єкт у сховищі зникають, у журналі DELETE з id', async () => {
    const saved = await service.upload('e1', pdf(), HR);
    const key = rows()[0].fileKey;
    await service.remove('e1', saved.id, HR);
    expect(rows()).toHaveLength(0);
    expect(objects.has(key)).toBe(false);
    expect(journal().find((r) => r.action === 'DELETE')).toMatchObject({ entityId: saved.id });
    await expect(service.remove('e1', saved.id, HR)).rejects.toThrow('не знайдено');
  });

  it('removeAllForEmployee: усі файли працівника (для знеособлення), інших не чіпає; сховище відмовило — решта йде далі', async () => {
    await service.upload('e1', pdf('1', '1.pdf'), HR);
    await service.upload('e1', pdf('2', '2.pdf'), HR);
    await service.upload('e2', pdf('3', '3.pdf'), HR);
    storage.delete.mockRejectedValueOnce(new Error('retention policy'));
    expect(await service.removeAllForEmployee('e1')).toBe(2);
    expect(rows().map((r) => r.employeeId)).toEqual(['e2']);
    expect(storage.delete).toHaveBeenCalledTimes(2);
    expect(objects.size).toBe(2);
    expect(await service.removeAllForEmployee('nobody')).toBe(0);
  });

  it('keysOf + deleteObjects — ключі до видалення картки, об’єкти після', async () => {
    await service.upload('e1', pdf(), HR);
    const keys = await service.keysOf('e1');
    expect(keys).toHaveLength(1);
    expect(await service.deleteObjects(keys)).toBe(1);
    expect(objects.size).toBe(0);
  });
});

describe('опис справи', () => {
  it('працівник із копіями — у справі зі списками, звільнений — окремо', async () => {
    await service.upload('e1', pdf('1'), HR);
    await service.upload('e2', pdf('2'), HR);
    const buffer = await service.caseInventory('le1', '2026-12-14');
    const xml = (await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '';
    const text = xml.replace(/<[^>]+>/g, '');
    expect(text).toContain('Список персонального військового обліку');
    expect(text).toContain('Вигаданий Петро');
    expect(text).toContain('звільнено 30.11.2026');
  });
});
