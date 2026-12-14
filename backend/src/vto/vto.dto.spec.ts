import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { flattenValidationErrors } from '../common/validators/validators.js';
import { CreateVtoDisposalLetterDto, CreateVtoLetterDto } from '../letters/letters.dto.js';
import { normalizePlate, plateKey, samePlate } from './utils/vto-plate.utils.js';
import { CreateVtoVehicleDto, UpdateVtoVehicleDto, VtoSettingsDto } from './vto.dto.js';

async function check<T extends object>(cls: new () => T, payload: Record<string, unknown>) {
  const dto = plainToInstance(cls, payload);
  const errors = flattenValidationErrors(await validate(dto, { whitelist: true, forbidNonWhitelisted: true }));
  return { dto, errors, fields: errors.map((e) => e.field) };
}

const VEHICLE = { type: 'Вантажний автомобіль', brand: 'Уявна-100', plateNumber: ' вс 0001 аа ' };

describe('номерний знак', () => {
  it('великими, без пробілів; кирилиця й латиниця, схожі на вигляд, — той самий знак', () => {
    expect(normalizePlate(' вс 0001 аа ')).toBe('ВС0001АА');
    // Latin «BC0001AA» and Cyrillic «ВС0001АА» are kept as typed but compared as one plate
    expect(normalizePlate('bc0001aa')).toBe('BC0001AA');
    expect(plateKey('ВС0001АА')).toBe('BC0001AA');
    expect(samePlate('ВС 0001 АА', 'bc0001aa')).toBe(true);
    expect(samePlate('ВС0001АА', 'ВС0002АА')).toBe(false);
    expect(samePlate('', '')).toBe(false);
  });
});

describe('валідація транспорту', () => {
  it('приймає коректні дані й нормалізує знак', async () => {
    const { dto, errors } = await check(CreateVtoVehicleDto, {
      ...VEHICLE,
      manufactureYear: 2015,
      residualValue: 120.5,
      acquiredAt: '2020-01-01',
      disposedAt: null,
      driverEmployeeId: null,
    });
    expect(errors).toEqual([]);
    expect(dto.plateNumber).toBe('ВС0001АА');
  });

  it('тип і марка обов’язкові; рік, вартість, дати, працівник — українською біля поля', async () => {
    const { errors } = await check(CreateVtoVehicleDto, {
      type: '  ',
      brand: '',
      manufactureYear: 1800,
      residualValue: -1,
      acquiredAt: '2026-01-10',
      disposedAt: '2026-01-01',
      driverEmployeeId: 'не-id',
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        { field: 'type', message: 'Вкажіть тип транспортного засобу' },
        { field: 'brand', message: 'Вкажіть марку' },
        { field: 'manufactureYear', message: 'Рік випуску — не раніше 1900' },
        { field: 'residualValue', message: 'Вартість не може бути від’ємною' },
        { field: 'disposedAt', message: 'Дата зняття з обліку раніша за дату, з якої транспорт є' },
        { field: 'driverEmployeeId', message: 'Оберіть працівника зі списку' },
      ]),
    );
    const future = await check(CreateVtoVehicleDto, { ...VEHICLE, manufactureYear: new Date().getFullYear() + 2 });
    expect(future.fields).toEqual(['manufactureYear']);
  });

  it('редагування — лише надіслані поля; невідоме поле — помилка', async () => {
    expect((await check(UpdateVtoVehicleDto, { disposedAt: '2026-12-01' })).errors).toEqual([]);
    expect((await check(UpdateVtoVehicleDto, { type: '' })).fields).toEqual(['type']);
    expect((await check(UpdateVtoVehicleDto, { owner: 'х' })).fields).toEqual(['owner']);
  });
});

describe('валідація реквізитів відомості', () => {
  it('приймає реквізити, керівників, тару й ремонт; телефони нормалізовано', async () => {
    const { dto, errors } = await check(VtoSettingsDto, {
      tckId: null,
      ownershipForm: 'приватна власність, торгівля',
      contacts: [
        { role: 'HEAD', position: 'Директор', fullName: 'Вигаданий Директор Тестович', officePhone: '032 200 00 00' },
      ],
      alertPhone: '+380 50 000 00 00',
      containers: { available: { canisters: 3 }, assigned: { canisters: 1 } },
      repairs: [{ specialization: 'Вантажні автомобілі', vehiclesMedium: 4 }],
    });
    expect(errors).toEqual([]);
    expect(dto.alertPhone).toBe('+380500000000');
    expect(dto.contacts?.[0].officePhone).toBe('+380322000000');
  });

  it('двічі той самий керівник, невідома роль, дробова чи від’ємна кількість — помилки', async () => {
    const { fields } = await check(VtoSettingsDto, {
      tckId: 'не-id',
      contacts: [{ role: 'HEAD' }, { role: 'HEAD' }, { role: 'BOSS' }],
      containers: { available: { canisters: 1.5, handPumps: -1 } },
      repairs: [{ tires: -2 }],
    });
    expect(fields).toEqual(
      expect.arrayContaining([
        'tckId',
        'contacts',
        'contacts.2.role',
        'containers.available.canisters',
        'containers.available.handPumps',
        'repairs.0.tires',
      ]),
    );
  });
});

describe('валідація листа «Відомість ВТО»', () => {
  it('потрібна дата «станом на»', async () => {
    expect((await check(CreateVtoLetterDto, { reportDate: '2026-12-01' })).errors).toEqual([]);
    expect((await check(CreateVtoLetterDto, {})).fields).toEqual(['reportDate']);
    expect((await check(CreateVtoLetterDto, { reportDate: '01.12.2026', legalEntityId: 'x' })).fields).toEqual([
      'legalEntityId',
      'reportDate',
    ]);
  });
});

describe('відчуження транспорту', () => {
  it('підстава — продано / списано / передано або нічого; кому — до 500 знаків', async () => {
    const ok = await check(UpdateVtoVehicleDto, {
      disposedAt: '2026-12-10',
      disposalBasis: 'SOLD',
      disposedTo: ' ТОВ «Покупець», код 87654321 ',
    });
    expect(ok.errors).toEqual([]);
    expect(ok.dto.disposedTo).toBe('ТОВ «Покупець», код 87654321');
    expect((await check(UpdateVtoVehicleDto, { disposalBasis: null })).errors).toEqual([]);
    expect((await check(UpdateVtoVehicleDto, { disposalBasis: 'STOLEN' })).fields).toEqual(['disposalBasis']);
    expect((await check(UpdateVtoVehicleDto, { disposedTo: 'х'.repeat(501) })).fields).toEqual(['disposedTo']);
  });

  it('повідомлення ТЦК: хоча б одна одиниця, id — UUID', async () => {
    const id = '3f1d2c4b-5a69-4e78-9f01-23456789abcd';
    expect((await check(CreateVtoDisposalLetterDto, { vehicleIds: [id] })).errors).toEqual([]);
    expect((await check(CreateVtoDisposalLetterDto, { vehicleIds: [] })).fields).toEqual(['vehicleIds']);
    expect((await check(CreateVtoDisposalLetterDto, { vehicleIds: ['x'] })).fields).toEqual(['vehicleIds']);
    expect((await check(CreateVtoDisposalLetterDto, {})).fields).toContain('vehicleIds');
  });
});
