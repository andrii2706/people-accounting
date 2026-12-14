import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HR } from '../../test/fixtures.js';
import { wire } from '../../test/wiring.js';
import { Tck } from '../dictionaries/tck.entity.js';
import type { UpdateEmployeeDto } from '../employees/employees.dto.js';
import { EmployeesService } from '../employees/employees.service.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { EmployeeVersionStore } from '../employees/versions/employee-version-store.service.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import type { ListDocumentsService } from '../reports/lists/list-documents.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { VtoSettings } from './entities/vto-settings.entity.js';
import { VtoVehicle } from './entities/vto-vehicle.entity.js';
import type { UpdateVtoVehicleDto, VtoSettingsDto } from './vto.dto.js';
import { VtoService } from './vto.service.js';

/** The vehicles, the settings, the statement on a date and the deadline — on the in-memory database, all fictional. */
let w: ReturnType<typeof wire>;
let employees: EmployeesService;
let service: VtoService;
const day = (iso: string) => vi.setSystemTime(new Date(`${iso}T10:00:00Z`));
const vehicles = () => w.db.getRepository<VtoVehicle>(VtoVehicle);
const letters = () => w.db.getRepository<OutgoingLetter>(OutgoingLetter);

const TRUCK: { type: string; brand: string; plateNumber: string } = {
  type: 'Вантажний автомобіль',
  brand: 'Уявна-100',
  plateNumber: 'ВС0001АА',
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  day('2026-10-01');
  w = wire();
  const store = new EmployeeVersionStore(w.db.dataSource as never);
  employees = new EmployeesService(
    w.db.getRepository(Employee) as never,
    w.db.getRepository(EmployeeChange) as never,
    w.db.getRepository(AuditLog) as never,
    w.db.dataSource as never,
    w.org,
    w.audit,
    w.legalEntities,
    undefined,
    undefined,
    store,
  );
  const reports = new ReportsService(
    w.db.getRepository(Employee) as never,
    w.db.getRepository(EmployeeChange) as never,
    w.db.getRepository(Tck) as never,
    w.org,
    w.legalEntities,
    {} as ListDocumentsService,
    store,
  );
  service = new VtoService(
    vehicles() as never,
    w.db.getRepository(VtoSettings) as never,
    w.db.getRepository(Employee) as never,
    w.db.getRepository(Tck) as never,
    letters() as never,
    w.legalEntities,
    reports,
  );
});

afterEach(() => vi.useRealTimers());

describe('VtoService: транспорт', () => {
  it('додає транспорт: знак нормалізовано, працівник — з картки; спершу ті, що є, потім зняті з обліку', async () => {
    const driver = w.seedEmployee({ lastName: 'Водієнко' });
    const created = await service.createVehicle('le1', {
      ...TRUCK,
      plateNumber: 'вс 0001 аа',
      driverEmployeeId: driver.id,
    });
    expect(created).toMatchObject({ plateNumber: 'ВС0001АА', driverEmployeeId: driver.id, legalEntityId: 'le1' });
    expect(created.driverName).toContain('Водієнко');
    await service.createVehicle('le1', { ...TRUCK, brand: 'Продана', plateNumber: '', disposedAt: '2026-09-01' });
    expect((await service.vehicles('le1')).map((v) => v.brand)).toEqual(['Уявна-100', 'Продана']);
  });

  it('той самий знак у юрособі серед незнятих з обліку — 409, і латиницею теж; знятий з обліку не заважає', async () => {
    await service.createVehicle('le1', TRUCK);
    await expect(service.createVehicle('le1', { ...TRUCK, plateNumber: 'BC0001AA' })).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('номерним знаком'),
    });
    // another legal entity may have the same plate
    await expect(service.createVehicle('le2', TRUCK)).resolves.toBeTruthy();
    // sold — the plate is free again
    const [first] = vehicles().rows;
    await service.updateVehicle('le1', first.id, { disposedAt: '2026-09-30' } as UpdateVtoVehicleDto);
    await expect(service.createVehicle('le1', TRUCK)).resolves.toBeTruthy();
    // and the sold one cannot come back while the new one is there
    await expect(
      service.updateVehicle('le1', first.id, { disposedAt: null } as UpdateVtoVehicleDto),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('працівник іншої юрособи — помилка біля поля; чужий транспорт — «не знайдено»', async () => {
    const stranger = w.seedEmployee({ legalEntityId: 'le2' });
    await expect(service.createVehicle('le1', { ...TRUCK, driverEmployeeId: stranger.id })).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'driverEmployeeId' })] },
    });
    const own = await service.createVehicle('le1', TRUCK);
    await expect(service.updateVehicle('le2', own.id, { brand: 'Х' } as UpdateVtoVehicleDto)).rejects.toThrow(
      'не знайдено',
    );
    await expect(service.removeVehicle('le2', own.id)).rejects.toThrow('не знайдено');
  });

  it('редагування: дата зняття раніша за дату придбання — помилка; закріплення іншого працівника; видалення', async () => {
    const a = w.seedEmployee({ lastName: 'Перший' });
    const b = w.seedEmployee({ lastName: 'Другий', personnelNumber: '008' });
    const v = await service.createVehicle('le1', { ...TRUCK, acquiredAt: '2026-01-10', driverEmployeeId: a.id });
    await expect(
      service.updateVehicle('le1', v.id, { disposedAt: '2026-01-01' } as UpdateVtoVehicleDto),
    ).rejects.toMatchObject({ response: { errors: [expect.objectContaining({ field: 'disposedAt' })] } });
    const moved = await service.updateVehicle('le1', v.id, { driverEmployeeId: b.id } as UpdateVtoVehicleDto);
    expect(moved.driverName).toContain('Другий');
    expect((await service.updateVehicle('le1', v.id, { driverEmployeeId: null })).driverName).toBe('');
    await service.removeVehicle('le1', v.id);
    expect(await service.vehicles('le1')).toEqual([]);
  });
});

describe('VtoService: реквізити відомості', () => {
  it('нічого не збережено — директор з реквізитів юрособи, ТЦК — основний її ТЦК', async () => {
    w.db.getRepository(Employee).qb({ getRawOne: { tckId: 't1' } });
    const view = await service.settings('le1');
    expect(view).toMatchObject({ legalEntityId: 'le1', tckId: 't1', ownershipForm: '', repairs: [] });
    expect(view.contacts).toEqual([
      expect.objectContaining({ role: 'HEAD', position: 'Директор', fullName: 'Вигаданий Директор Тестович' }),
    ]);
    expect(view.containers.available.canisters).toBe(0);
    expect(view.defaults).toEqual({ tck: true, headContact: true });
  });

  it('«Тара та ремонт» зберігає лише своє: підставлені ТЦК і директор не заморожуються, обрані — не стираються', async () => {
    w.db.getRepository(Employee).qb({ getRawOne: { tckId: 't1' } });
    const equipment = await service.saveSettings('le1', {
      containers: { available: { canisters: 3 } },
      repairs: [{ specialization: 'Вантажні', engines: 1 }],
    } as VtoSettingsDto);
    expect(equipment).toMatchObject({ tckId: 't1', defaults: { tck: true, headContact: true } });
    const [row] = w.db.getRepository<VtoSettings>(VtoSettings).rows;
    expect(row).toMatchObject({ tckId: null, contacts: [] });

    const requisites = await service.saveSettings('le1', {
      tckId: 't2',
      ownershipForm: 'приватна власність',
      garageLocation: '',
      contacts: [{ role: 'HEAD', fullName: 'Обраний Директор' }],
      alertPhone: '',
    } as VtoSettingsDto);
    expect(requisites).toMatchObject({ tckId: 't2', defaults: { tck: false, headContact: false } });
    // the equipment saved before is kept
    expect(requisites.containers.available.canisters).toBe(3);
    expect(requisites.repairs).toHaveLength(1);

    const again = await service.saveSettings('le1', { containers: {}, repairs: [] } as VtoSettingsDto);
    expect(again).toMatchObject({ tckId: 't2', ownershipForm: 'приватна власність', repairs: [] });
    expect(again.contacts.map((c) => c.fullName)).toEqual(['Обраний Директор']);
  });

  it('збереження: свій ТЦК, керівники в порядку форми, порожні рядки ремонту відкинуто; невідомий ТЦК — помилка', async () => {
    const dto = {
      tckId: 't2',
      ownershipForm: 'приватна власність, торгівля',
      contacts: [
        { role: 'HR', fullName: 'Кадрова Тестова' },
        { role: 'HEAD', fullName: 'Вигаданий Директор Тестович' },
      ],
      containers: { available: { canisters: 3 } },
      repairs: [{ specialization: 'Вантажні', engines: 2 }, { specialization: '' }],
    } as VtoSettingsDto;
    const view = await service.saveSettings('le1', dto);
    expect(view.tckId).toBe('t2');
    expect(view.contacts.map((c) => c.role)).toEqual(['HEAD', 'HR']);
    expect(view.containers).toMatchObject({ available: { canisters: 3 }, assigned: { canisters: 0 } });
    expect(view.repairs).toHaveLength(1);
    await expect(service.saveSettings('le1', { tckId: '00000000-0000-4000-8000-000000000000' })).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'tckId' })] },
    });
  });
});

describe('VtoService: відомість на дату', () => {
  it('водій — за карткою станом на дату (версії картки), як у списках', async () => {
    const e = w.seedEmployee({ lastName: 'Водієнко', passportType: 'ID_CARD' });
    await service.saveSettings('le1', { tckId: 't1' });
    await service.createVehicle('le1', { ...TRUCK, driverEmployeeId: e.id });
    day('2026-11-01');
    await employees.update(e.id, { isDriver: true } as unknown as UpdateEmployeeDto, HR);
    day('2026-12-01');

    const before = await service.preview('le1', '2026-10-15');
    expect(before.snapshot).toMatchObject({ driversTotal: 0, driversLiable: 0, tckName: 'Шевченківський РТЦК та СП' });
    // the person of the row is there either way: he is assigned to the vehicle and worked then
    expect(before.snapshot.vehicles[0].person?.fullName).toContain('Водієнко');
    expect(before.warnings.map((x) => x.code)).toContain('DRIVERS_MARKED_LATER');

    const now = await service.preview('le1', '2026-12-01');
    expect(now.snapshot).toMatchObject({ driversTotal: 1, driversLiable: 1 });
    expect(now.warnings.map((x) => x.code)).not.toContain('DRIVERS_MARKED_LATER');
  });

  it('ТЦК не обрано і немає основного — у відомості його немає (лист не сформується)', async () => {
    const parts = await service.statement('le1', '2026-12-01');
    expect(parts.tckId).toBeNull();
    expect(parts.snapshot).toMatchObject({ tckName: '', vehicles: [], driversTotal: 0 });
    expect(parts.snapshot.org).toMatchObject({ edrpou: '12345678', headName: 'Вигаданий Директор Тестович' });
  });
});

describe('VtoService: водії й відомість у .docx', () => {
  it('водії: лише позначені й не звільнені, за прізвищем; закріплений транспорт — той, що на обліку', async () => {
    const b = w.seedEmployee({ lastName: 'Бондар', isDriver: true });
    const a = w.seedEmployee({ lastName: 'Андрієнко', isDriver: true });
    w.seedEmployee({ lastName: 'Не-водій', isDriver: false });
    w.seedEmployee({ lastName: 'Звільнений', isDriver: true, dismissalDate: '2026-09-01' });
    w.seedEmployee({ lastName: 'Чужий', isDriver: true, legalEntityId: 'le2' });
    const own = await service.createVehicle('le1', { ...TRUCK, driverEmployeeId: a.id });
    await service.createVehicle('le1', {
      ...TRUCK,
      plateNumber: 'ВС0002АА',
      driverEmployeeId: a.id,
      disposedAt: '2026-09-01',
    });
    const list = await service.drivers('le1', '2026-10-01');
    expect(list.map((d) => d.fullName.split(' ')[0])).toEqual(['Андрієнко', 'Бондар']);
    expect(list[0]).toMatchObject({ id: a.id, vehicleIds: [own.id], liable: true });
    expect(list[1]).toMatchObject({ id: b.id, vehicleIds: [] });
    expect(list[0]).toEqual(expect.objectContaining({ rank: expect.any(String), vos: expect.any(String) }));
  });

  it('відомість .docx: файл з назвою юрособи й датою, без недозволених символів', async () => {
    await service.saveSettings('le1', { tckId: 't1' });
    const { buffer, filename } = await service.statementDocx('le1', '2026-12-01');
    expect(filename).toMatch(/^Відомість ВТО .+ 2026-12-01\.docx$/);
    expect(filename).not.toMatch(/[\\/:*?"<>|]/);
    // a .docx is a zip
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
  });
});

describe('VtoService: строк подання', () => {
  it('найближчий строк і чи надіслано відомість за це півріччя', async () => {
    const seed = (over: Record<string, unknown>) =>
      letters().seed({
        legalEntityId: 'le1',
        type: 'VTO_STATEMENT',
        year: 2026,
        number: `ВО-${letters().rows.length + 1}`,
        date: '2026-12-05',
        status: 'DRAFT',
        params: { reportDate: '2026-12-01' },
        ...over,
      } as never)[0];
    // the first half-year's statement does not count for the second
    seed({ status: 'SENT', date: '2026-06-10', params: { reportDate: '2026-06-10' } });
    let view = await service.deadline('le1', '2026-12-10');
    expect(view).toMatchObject({ deadline: '2026-12-20', submitBy: '2026-12-18', daysLeft: 8, sent: false });
    expect(view.lastLetter).toBeNull();
    const draft = seed({});
    view = await service.deadline('le1', '2026-12-10');
    expect(view).toMatchObject({ sent: false, lastLetter: { id: draft.id, status: 'DRAFT' } });
    const sent = seed({ status: 'SENT', date: '2026-12-02' });
    view = await service.deadline('le1', '2026-12-10');
    expect(view).toMatchObject({ sent: true, lastLetter: { id: sent.id, status: 'SENT', reportDate: '2026-12-01' } });
    // another legal entity sees none of it
    expect((await service.deadline('le2', '2026-12-10')).sent).toBe(false);
  });
});

describe('VtoService: відчуження транспорту (п. 15, 7 днів)', () => {
  it('зняття з обліку з підставою і кому; повернення на облік — їх прибрано', async () => {
    const v = await service.createVehicle('le1', TRUCK);
    const sold = await service.updateVehicle('le1', v.id, {
      disposedAt: '2026-09-28',
      disposalBasis: 'SOLD',
      disposedTo: ' ТОВ «Покупець», код 87654321 ',
    });
    expect(sold).toMatchObject({ disposalBasis: 'SOLD', disposedTo: 'ТОВ «Покупець», код 87654321' });
    const back = await service.updateVehicle('le1', v.id, { disposedAt: null });
    expect(back).toMatchObject({ disposedAt: null, disposalBasis: null, disposedTo: '' });
  });

  it('у таблиці — повідомлення і строк, поки його не надіслано', async () => {
    const v = await service.createVehicle('le1', { ...TRUCK, disposedAt: '2026-09-28', disposalBasis: 'WRITTEN_OFF' });
    let [row] = await service.vehicles('le1');
    expect(row).toMatchObject({ disposalNotice: null, disposalNoticeDue: '2026-10-05' });
    const notice = letters().seed({
      legalEntityId: 'le1',
      type: 'VTO_DISPOSAL_NOTICE',
      year: 2026,
      number: 'ВО-7',
      date: '2026-09-30',
      status: 'SENT',
      params: { vtoDisposalRefs: [{ vehicleId: v.id, disposedAt: '2026-09-28' }] },
    } as never)[0];
    [row] = await service.vehicles('le1');
    expect(row).toMatchObject({
      disposalNotice: { id: notice.id, number: 'ВО-7', status: 'SENT' },
      disposalNoticeDue: null,
    });
  });

  it('знімок повідомлення: лише зняті з обліку своєї юрособи, адресат — ТЦК відомості', async () => {
    await service.saveSettings('le1', { tckId: 't1' });
    const sold = await service.createVehicle('le1', {
      ...TRUCK,
      disposedAt: '2026-09-28',
      disposalBasis: 'TRANSFERRED',
      disposedTo: 'Філія «Уявна»',
    });
    const { snapshot, tckId } = await service.disposal('le1', [sold.id]);
    expect(tckId).toBe('t1');
    expect(snapshot.tckName).toBeTruthy();
    expect(snapshot.vehicles).toEqual([
      {
        vehicleId: sold.id,
        type: TRUCK.type,
        brand: TRUCK.brand,
        plateNumber: TRUCK.plateNumber,
        manufactureYear: null,
        disposedAt: '2026-09-28',
        basis: 'TRANSFERRED',
        disposedTo: 'Філія «Уявна»',
      },
    ]);
    const onBooks = await service.createVehicle('le1', { ...TRUCK, plateNumber: 'ВС0002АА' });
    await expect(service.disposal('le1', [onBooks.id])).rejects.toMatchObject({
      response: { errors: [expect.objectContaining({ field: 'vehicleIds' })] },
    });
    // a vehicle of another legal entity is answered as missing
    await expect(service.disposal('le2', [sold.id])).rejects.toMatchObject({ status: 404 });
  });
});
