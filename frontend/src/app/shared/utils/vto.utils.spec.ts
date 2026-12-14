import type {
  VtoDeadlineView,
  VtoEquipmentForm,
  VtoRequisitesForm,
  VtoVehicleView,
} from '../interfaces/vto.interface';
import {
  assignedVehicleOf,
  assignedVehicleRows,
  assignedVehicleText,
  conditionTone,
  containersTotal,
  deadlineText,
  disposalNoticeBadge,
  disposalsToReport,
  isDisposalUnreported,
  emptyVehicleForm,
  equipmentToInput,
  formatThousands,
  joinOwnershipForm,
  parseDecimal,
  requisitesToInput,
  splitOwnershipForm,
  vehicleFormToInput,
  vehicleToForm,
} from './vto.utils';

const DEADLINE = (over: Partial<VtoDeadlineView> = {}): VtoDeadlineView => ({
  from: '2026-07-01',
  to: '2026-12-31',
  deadline: '2026-12-20',
  submitBy: '2026-12-18',
  daysLeft: 8,
  sent: false,
  lastLetter: null,
  ...over,
});

describe('vto.utils', () => {
  it('formatThousands: кома, без зайвих нулів, порожнє — тире', () => {
    expect(formatThousands(412.5)).toBe('412,5');
    expect(formatThousands(412)).toBe('412');
    expect(formatThousands(0)).toBe('0');
    expect(formatThousands(1234.567)).toBe('1234,567');
    expect(formatThousands(null)).toBe('—');
  });

  it('conditionTone: справний — ok, поточний і середній ремонт — warning, капітальний і непридатний — danger', () => {
    expect(conditionTone('справний')).toBe('ok');
    expect(conditionTone('потребує поточного ремонту')).toBe('warning');
    expect(conditionTone('потребує середнього ремонту')).toBe('warning');
    expect(conditionTone('потребує капітального ремонту')).toBe('danger');
    expect(conditionTone('непридатний')).toBe('danger');
    expect(conditionTone('')).toBe('warning');
  });

  it('deadlineText: 20-те у неділю — радимо до п’ятниці 18.12.2026 (як у макеті)', () => {
    expect(deadlineText(DEADLINE())).toEqual({
      heading: 'Відомість ВТО до 20.12.2026 ще не подано',
      text:
        '20 грудня — неділя, тож радимо подати до п’ятниці 18.12.2026. ' +
        'Після реєстрації й відправлення листа тут з’явиться позначка «подано».',
    });
  });

  it('deadlineText: 20-те у робочий день — лише про позначку «подано»', () => {
    const out = deadlineText(DEADLINE({ submitBy: '2026-12-20' }));
    expect(out?.text).toBe(
      'Після реєстрації й відправлення листа тут з’явиться позначка «подано».',
    );
  });

  it('deadlineText: відправлена — null', () => {
    expect(deadlineText(DEADLINE({ sent: true }))).toBeNull();
  });

  it('containersTotal: сума бочок без каністр і насосів', () => {
    expect(
      containersTotal({
        barrels100to150: 1,
        barrels200to250: 2,
        barrels300to350: 3,
        barrels400to500: 4,
        canisters: 50,
        handPumps: 60,
      }),
    ).toBe(10);
  });

  it('parseDecimal: кома, пробіли, порожнє', () => {
    expect(parseDecimal('412,5')).toBe(412.5);
    expect(parseDecimal('1 200')).toBe(1200);
    expect(parseDecimal('  ')).toBeNull();
    expect(parseDecimal('abc')).toBeNaN();
  });

  it('форма ↔ транспорт: порожні необов’язкові поля йдуть як null', () => {
    const form = vehicleToForm({
      id: 'v1',
      legalEntityId: 'le1',
      type: 'Причіп',
      brand: 'Кремень',
      plateNumber: 'ВС0451ХТ',
      technicalCondition: 'справний',
      manufactureYear: 2021,
      residualValue: 36.2,
      acquiredAt: null,
      disposedAt: null,
      disposalBasis: null,
      disposedTo: '',
      disposalNotice: null,
      disposalNoticeDue: null,
      driverEmployeeId: null,
      driverName: '',
      notes: '',
    });
    expect(form.residualValue).toBe('36,2');
    expect(vehicleFormToInput(form)).toMatchObject({
      manufactureYear: 2021,
      residualValue: 36.2,
      acquiredAt: null,
      driverEmployeeId: null,
    });
    expect(emptyVehicleForm().technicalCondition).toBe('справний');
  });
});

describe('збереження реквізитів і тари — кожна сторінка шле лише своє', () => {
  it('«Реквізити»: ТЦК, форма власності, гараж, керівники, телефон — без тари й ремонту', () => {
    const f: VtoRequisitesForm = {
      tckId: '',
      ownership: 'приватна',
      industry: ' торгівля ',
      garageLocation: '',
      alertPhone: '',
      contacts: [
        {
          role: 'HEAD',
          position: ' Директор ',
          fullName: ' Вигаданий ',
          officePhone: '',
          address: '',
          mobilePhone: '',
        },
      ],
    };
    const body = requisitesToInput(f);
    expect(Object.keys(body).sort()).toEqual(
      ['alertPhone', 'contacts', 'garageLocation', 'ownershipForm', 'tckId'].sort(),
    );
    expect(body).toMatchObject({ tckId: null, ownershipForm: 'приватна власність, торгівля' });
    expect(body.contacts[0]).toMatchObject({ position: 'Директор', fullName: 'Вигаданий' });
  });

  it('пункт 2: форма власності й галузь — з одного рядка і назад', () => {
    expect(splitOwnershipForm('приватна власність, оптова торгівля')).toEqual({
      ownership: 'приватна',
      industry: 'оптова торгівля',
    });
    expect(splitOwnershipForm('Державна власність')).toEqual({
      ownership: 'державна',
      industry: '',
    });
    expect(splitOwnershipForm('комунальна, освіта')).toEqual({
      ownership: 'комунальна',
      industry: 'освіта',
    });
    // typed before the choice existed: kept whole as the branch, the form is to be chosen
    expect(splitOwnershipForm('ТОВ, ІТ')).toEqual({ ownership: '', industry: 'ТОВ, ІТ' });
    expect(splitOwnershipForm('')).toEqual({ ownership: '', industry: '' });
    expect(joinOwnershipForm('колективна', ' сільське господарство ')).toBe(
      'колективна власність, сільське господарство',
    );
    expect(joinOwnershipForm('приватна', '')).toBe('приватна власність');
  });

  it('«Тара та ремонт»: лише containers і repairs (ТЦК і директор, підставлені сервером, не надсилаються)', () => {
    const counts = {
      barrels100to150: '1',
      barrels200to250: '',
      barrels300to350: '0',
      barrels400to500: '0',
      canisters: '2',
      handPumps: '0',
    };
    const f: VtoEquipmentForm = { available: counts, assigned: counts, repairs: [] };
    const body = equipmentToInput(f);
    expect(Object.keys(body).sort()).toEqual(['containers', 'repairs']);
    expect(body.containers.available).toMatchObject({
      barrels100to150: 1,
      barrels200to250: 0,
      canisters: 2,
    });
  });
});

describe('закріплений транспорт картки працівника', () => {
  const v = (over: Partial<VtoVehicleView> = {}) =>
    ({
      id: 'v1',
      legalEntityId: 'le1',
      brand: 'Вигадана Марка',
      plateNumber: 'ВС0000АА',
      driverEmployeeId: 'e1',
      disposedAt: null,
      ...over,
    }) as VtoVehicleView;

  it('свій незнятий з обліку — так; чужий, знятий або не список — ні', () => {
    expect(assignedVehicleOf([v({ driverEmployeeId: 'e2' }), v()], 'e1')?.id).toBe('v1');
    expect(assignedVehicleOf([v({ disposedAt: '2026-01-01' })], 'e1')).toBeNull();
    expect(assignedVehicleOf({ mobilizationUntil: '2027-01-01' }, 'e1')).toBeNull();
  });

  it('рядок перегляду: «марка, знак» з посиланням на «Транспорт (ВТО)» юрособи; без знака — лише марка', () => {
    expect(assignedVehicleRows(null)).toEqual([]);
    expect(assignedVehicleRows(v())).toEqual([
      expect.objectContaining({
        label: 'Закріплений транспорт',
        value: 'Вигадана Марка, ВС0000АА',
        link: { path: '/vto/vehicles', queryParams: { entity: 'le1' } },
      }),
    ]);
    expect(assignedVehicleText(v({ plateNumber: '' }))).toBe('Вигадана Марка');
  });
});

describe('відчуження транспорту: повідомлення ТЦК (п. 15, 7 днів)', () => {
  const v = (over: Partial<VtoVehicleView> = {}): VtoVehicleView => ({
    id: 'v1',
    legalEntityId: 'le1',
    type: 'Вантажний автомобіль',
    brand: 'Вигадана Модель',
    plateNumber: 'ВС1234АА',
    technicalCondition: '',
    manufactureYear: null,
    residualValue: null,
    acquiredAt: null,
    disposedAt: '2026-12-10',
    disposalBasis: 'SOLD',
    disposedTo: '',
    disposalNotice: null,
    disposalNoticeDue: '2026-12-17',
    driverEmployeeId: null,
    driverName: '',
    notes: '',
    ...over,
  });
  const draft = { id: 'l1', number: 'ВО-1', date: '2026-12-11', status: 'DRAFT' as const };

  it('мітка: не повідомлено — до дати, після — строк минув; чернетка; надіслано', () => {
    expect(
      disposalNoticeBadge(v({ disposedAt: null, disposalNoticeDue: null }), '2026-12-12'),
    ).toBeNull();
    expect(disposalNoticeBadge(v(), '2026-12-12')).toEqual({
      text: 'Не повідомлено ТЦК · до 17.12.2026',
      tone: 'warning',
    });
    expect(disposalNoticeBadge(v(), '2026-12-18')).toEqual({
      text: 'Не повідомлено ТЦК · строк минув 17.12.2026',
      tone: 'danger',
    });
    expect(disposalNoticeBadge(v({ disposalNotice: draft }), '2026-12-12')?.text).toBe(
      'Чернетка повідомлення № ВО-1 · до 17.12.2026',
    );
    expect(
      disposalNoticeBadge(
        v({ disposalNotice: { ...draft, status: 'SENT' }, disposalNoticeDue: null }),
        '2026-12-12',
      ),
    ).toEqual({ text: 'ТЦК повідомлено (лист № ВО-1)', tone: 'ok' });
  });

  it('до повідомлення «для всіх» — лише без жодного листа', () => {
    const list = [
      v(),
      v({ id: 'v2', disposalNotice: draft }),
      v({ id: 'v3', disposalNotice: { ...draft, status: 'SENT' } }),
      v({ id: 'v4', disposedAt: null }),
    ];
    expect(list.filter(isDisposalUnreported).map((x) => x.id)).toEqual(['v1', 'v2']);
    expect(disposalsToReport(list).map((x) => x.id)).toEqual(['v1']);
  });
});
