import { describe, expect, it } from 'vitest';
import { person } from '../../../test/fixtures.js';
import type { Employee } from '../../employees/entities/employee.entity.js';
import type { VtoSettingsView, VtoSnapshotInput, VtoVehicleView } from '../../shared/interfaces/vto.interface.js';
import { buildVtoSnapshot, isDriverOn, statementPerson, vtoWarnings } from './vto-snapshot.utils.js';
import { emptyContainers } from './vto-settings.utils.js';
import { vehicleOnDate } from './vto-vehicle.utils.js';

/** All people and vehicles fictional. */
const card = (over: Record<string, unknown> = {}) =>
  person({ id: `e-${Math.random()}`, ...over }) as unknown as Employee;

const vehicle = (over: Partial<VtoVehicleView> = {}): VtoVehicleView => ({
  id: `v-${Math.random()}`,
  legalEntityId: 'le1',
  type: 'Вантажний автомобіль',
  brand: 'Уявна-100',
  plateNumber: 'ВС0001АА',
  technicalCondition: 'справний',
  manufactureYear: 2015,
  residualValue: 120.5,
  acquiredAt: null,
  disposedAt: null,
  disposalBasis: null,
  disposedTo: '',
  disposalNotice: null,
  disposalNoticeDue: null,
  driverEmployeeId: null,
  driverName: '',
  notes: '',
  ...over,
});

const SETTINGS: VtoSettingsView = {
  legalEntityId: 'le1',
  tckId: 't1',
  ownershipForm: 'приватна власність, торгівля',
  garageLocation: 'м. Тестове, вул. Гаражна, 2',
  contacts: [
    {
      role: 'HR',
      position: 'Інспектор з кадрів',
      fullName: 'Кадрова Тестова Іванівна',
      officePhone: '+380320000001',
      address: '',
      mobilePhone: '',
    },
    {
      role: 'HEAD',
      position: 'Директор',
      fullName: 'Вигаданий Директор Тестович',
      officePhone: '+380320000000',
      address: 'м. Тестове, вул. Уявна, 3',
      mobilePhone: '+380500000000',
    },
  ],
  alertPhone: '+380320000002',
  containers: emptyContainers(),
  repairs: [],
  defaults: { tck: false, headContact: false },
};

const input = (over: Partial<VtoSnapshotInput> = {}): VtoSnapshotInput => ({
  reportDate: '2026-12-01',
  org: {
    fullName: 'ТОВ «Вигадана компанія»',
    shortName: 'Вигадана компанія',
    edrpou: '12345678',
    address: 'м. Тестове, вул. Уявна, 1',
    postalCode: '01001',
    headPosition: 'Директор',
    headName: 'Вигаданий Директор Тестович',
  },
  tckName: 'Шевченківський РТЦК та СП',
  settings: SETTINGS,
  vehicles: [],
  cards: [],
  ...over,
});

describe('транспорт у відомості на дату', () => {
  it('придбаний у день відомості — є; знятий з обліку в цей день — уже немає', () => {
    expect(vehicleOnDate({ acquiredAt: '2026-12-01', disposedAt: null }, '2026-12-01')).toBe(true);
    expect(vehicleOnDate({ acquiredAt: '2026-12-02', disposedAt: null }, '2026-12-01')).toBe(false);
    expect(vehicleOnDate({ acquiredAt: null, disposedAt: '2026-12-01' }, '2026-12-01')).toBe(false);
    expect(vehicleOnDate({ acquiredAt: null, disposedAt: '2026-12-02' }, '2026-12-01')).toBe(true);
  });

  it('у знімку — лише транспорт, що є на дату, за типом і маркою; без працівника — без громадянина', () => {
    const s = buildVtoSnapshot(
      input({
        vehicles: [
          vehicle({ type: 'Причіп', brand: 'Уявний-П', plateNumber: 'ВС0002ХТ' }),
          vehicle({ brand: 'Проданий', disposedAt: '2026-11-30' }),
          vehicle({ brand: 'Майбутній', acquiredAt: '2026-12-15' }),
          vehicle({ type: 'Автобус', brand: 'Уявний-А', plateNumber: 'ВС0003АВ' }),
        ],
      }),
    );
    expect(s.vehicles.map((v) => v.brand)).toEqual(['Уявний-А', 'Уявний-П']);
    expect(s.vehicles.every((v) => v.person === null)).toBe(true);
    expect(s).toMatchObject({ reportDate: '2026-12-01', tckName: 'Шевченківський РТЦК та СП', driversTotal: 0 });
    // section 4 in the order of the form
    expect(s.contacts.map((c) => c.role)).toEqual(['HEAD', 'HR']);
  });

  it('громадянин рядка — з картки на дату: звання як у списках, рік народження, фактична адреса', () => {
    const driver = card({
      lastName: 'Водієнко',
      firstName: 'Степан',
      middleName: 'Петрович',
      birthDate: '1985-03-04',
      rankCode: 1,
      vos: '837',
      registeredAddress: 'м. Тестове, вул. Реєстрова, 1',
      actualAddress: 'м. Тестове, вул. Фактична, 2',
      isDriver: true,
    });
    const s = buildVtoSnapshot(input({ vehicles: [vehicle({ driverEmployeeId: driver.id })], cards: [driver] }));
    expect(s.vehicles[0].person).toEqual({
      fullName: 'Водієнко Степан Петрович',
      birthYear: '1985',
      vos: '837',
      rank: statementPerson(driver).rank,
      address: 'м. Тестове, вул. Фактична, 2',
    });
    expect(s.vehicles[0].person?.rank).toBeTruthy();
    // no actual address — the registered one
    expect(statementPerson(card({ actualAddress: '' })).address).toBe('м. Тестове, вул. Уявна, 1');
  });

  it('звільнений до дати водій: у рядку прочерки, у лічильниках не рахується; звільнений у день відомості — ще працює', () => {
    const gone = card({ isDriver: true, dismissalDate: '2026-11-30' });
    const lastDay = card({ isDriver: true, dismissalDate: '2026-12-01' });
    const s = buildVtoSnapshot(
      input({
        vehicles: [vehicle({ driverEmployeeId: gone.id }), vehicle({ brand: 'Ще', driverEmployeeId: lastDay.id })],
        cards: [gone, lastDay],
      }),
    );
    expect(s.vehicles.find((v) => v.brand === 'Уявна-100')?.person).toBeNull();
    expect(s.vehicles.find((v) => v.brand === 'Ще')?.person).not.toBeNull();
    expect(s.driversTotal).toBe(1);
  });

  it('водії: усього — позначені й працюють на дату; військовозобов’язані — лише категорії LIABLE', () => {
    const cards = [
      card({ isDriver: true, rankCode: 1 }), // a soldier — liable
      card({ isDriver: true, rankCode: 0 }), // a conscript — not counted as liable
      card({ isDriver: true, reserveTeamNumber: 'А0000' }), // a reservist — not counted as liable
      card({ isDriver: true, gender: 'M', rankCode: null, militaryRegistered: false }), // not registered
      card({ isDriver: true, hireDate: '2026-12-02' }), // hired after the date
      card({ isDriver: false }),
    ];
    const s = buildVtoSnapshot(input({ cards }));
    expect(isDriverOn(cards[4], '2026-12-01')).toBe(false);
    expect(s.driversTotal).toBe(4);
    expect(s.driversLiable).toBe(1);
  });

  it('розділ 4: не заповнені телефони й адреса керівника — з реквізитів юридичної особи', () => {
    const org = { ...input().org, phone: '+380320000099' };
    const s = buildVtoSnapshot(input({ org }));
    // HR has no address and no contact phone; its office phone is kept
    expect(s.contacts.find((c) => c.role === 'HR')).toMatchObject({
      officePhone: '+380320000001',
      address: '01001, м. Тестове, вул. Уявна, 1',
      mobilePhone: '+380320000099',
    });
    // the director has everything filled in — nothing replaced
    expect(s.contacts.find((c) => c.role === 'HEAD')).toEqual(SETTINGS.contacts[1]);
  });

  it('розділ 4: рядок без особи не заповнюється з реквізитів', () => {
    const org = { ...input().org, phone: '+380320000099' };
    const empty = { ...SETTINGS.contacts[0], role: 'DEPUTY' as const, fullName: '', officePhone: '' };
    const s = buildVtoSnapshot(input({ org, settings: { ...SETTINGS, contacts: [empty] } }));
    expect(s.contacts[0]).toMatchObject({ officePhone: '', address: '', mobilePhone: '' });
  });

  it('телефон для оповіщення: не вказано — контактний директора, службовий директора, телефон юридичної особи', () => {
    const org = { ...input().org, phone: '+380320000099' };
    const [hr, head] = SETTINGS.contacts;
    const phoneWith = (contacts: VtoSettingsView['contacts']) =>
      buildVtoSnapshot(input({ org, settings: { ...SETTINGS, alertPhone: '', contacts } })).alertPhone;
    expect(buildVtoSnapshot(input({ org })).alertPhone).toBe('+380320000002');
    expect(phoneWith([hr, head])).toBe('+380500000000');
    expect(phoneWith([hr, { ...head, mobilePhone: '' }])).toBe('+380320000000');
    expect(phoneWith([hr, { ...head, mobilePhone: '', officePhone: '' }])).toBe('+380320000099');
    expect(phoneWith([hr])).toBe('+380320000099');
  });

  it('знімок — копія: зміна налаштувань після нього знімок не змінює', () => {
    const settings = structuredClone(SETTINGS);
    const s = buildVtoSnapshot(input({ settings }));
    settings.contacts[0].fullName = 'Інший';
    settings.containers.available.canisters = 7;
    expect(s.contacts.find((c) => c.role === 'HR')?.fullName).toBe('Кадрова Тестова Іванівна');
    expect(s.containers.available.canisters).toBe(0);
  });
});

describe('попередження перед формуванням', () => {
  it('«нульова» відомість без ТЦК, форми власності й телефону', () => {
    const s = buildVtoSnapshot(
      input({ tckName: '', settings: { ...SETTINGS, ownershipForm: '', alertPhone: '', contacts: [] } }),
    );
    const codes = vtoWarnings(s, { vehicles: [], cards: [], liveDriverIds: [] }).map((w) => w.code);
    expect(codes).toEqual(['NO_TCK', 'NO_VEHICLES', 'NO_OWNERSHIP_FORM', 'NO_HEAD_CONTACT', 'NO_ALERT_PHONE']);
  });

  it('транспорт без працівника, зі звільненим, водій без ВОС; позначку «Водій» поставлено пізніше', () => {
    const noVos = card({ rankCode: 1, vos: '' });
    const gone = card({ dismissalDate: '2026-01-31' });
    // the live card is a driver, the card on the date is not yet
    const later = card({ isDriver: false });
    const vehicles = [
      vehicle({ plateNumber: 'ВС1000АА' }),
      vehicle({ plateNumber: 'ВС2000АА', driverEmployeeId: gone.id }),
      vehicle({ plateNumber: 'ВС3000АА', driverEmployeeId: noVos.id }),
    ];
    const cards = [noVos, gone, later];
    const s = buildVtoSnapshot(input({ vehicles, cards }));
    const warnings = vtoWarnings(s, { vehicles, cards, liveDriverIds: [later.id] });
    expect(warnings.map((w) => w.code)).toEqual([
      'VEHICLE_WITHOUT_PERSON',
      'PERSON_NOT_EMPLOYED',
      'PERSON_WITHOUT_VOS',
      'DRIVERS_MARKED_LATER',
    ]);
    expect(warnings[0].message).toContain('ВС1000АА');
    // the advice names what the card form shows: the «Водій» mark and «Зміни діють з»
    expect(warnings[3].message).toContain('«Водій»');
    expect(warnings[3].message).toContain('«Зміни діють з»');
    // no personal data in the texts about the vehicles
    expect(warnings.map((w) => w.message).join(' ')).not.toContain('Вигаданий');
  });
});
