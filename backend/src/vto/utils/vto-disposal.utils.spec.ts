import { describe, expect, it } from 'vitest';
import type { VtoStatementSnapshot, VtoVehicleView } from '../../shared/interfaces/vto.interface.js';
import type { VtoLetterRow } from './vto-deadline.utils.js';
import {
  buildDisposalSnapshot,
  disposalDueDate,
  disposalNoticeOf,
  pendingDisposals,
  readDisposalSnapshot,
  sealDisposalSnapshot,
  withDisposalNotices,
} from './vto-disposal.utils.js';

/** Fictional vehicles and letters only. */
const vehicle = (over: Partial<VtoVehicleView> = {}): VtoVehicleView => ({
  id: 'v1',
  legalEntityId: 'le1',
  type: 'Вантажний автомобіль',
  brand: 'Уявна-100',
  plateNumber: 'ВС0001АА',
  technicalCondition: 'справний',
  manufactureYear: 2015,
  residualValue: 120.5,
  acquiredAt: null,
  disposedAt: '2026-12-10',
  disposalBasis: 'SOLD',
  disposedTo: 'ТОВ «Покупець», код 87654321',
  disposalNotice: null,
  disposalNoticeDue: null,
  driverEmployeeId: null,
  driverName: '',
  notes: '',
  ...over,
});

const letter = (over: Partial<VtoLetterRow> = {}): VtoLetterRow => ({
  id: 'l1',
  number: 'ВО-1',
  date: '2026-12-11',
  status: 'SENT',
  params: { vtoDisposalRefs: [{ vehicleId: 'v1', disposedAt: '2026-12-10' }] },
  ...over,
});

const ORG: VtoStatementSnapshot['org'] = {
  fullName: 'Товариство з обмеженою відповідальністю «Вигадана компанія»',
  shortName: 'ТОВ «Вигадана компанія»',
  edrpou: '12345678',
  address: 'м. Зразкове, вул. Тестова, 10',
  postalCode: '79000',
  headPosition: 'Директор',
  headName: 'Прикладна Ірина Тестівна',
};

describe('строк повідомлення про відчуження (7 днів)', () => {
  it('останній день — сьомий після дати зняття з обліку', () => {
    expect(disposalDueDate('2026-12-10')).toBe('2026-12-17');
    expect(disposalDueDate('2026-12-28')).toBe('2027-01-04');
  });

  it('без надісланого повідомлення: до сьомого дня — попередження, після — прострочено', () => {
    const v = vehicle();
    expect(pendingDisposals([v], [], '2026-12-10')).toEqual([
      {
        vehicleId: 'v1',
        legalEntityId: 'le1',
        label: 'Уявна-100 ВС0001АА',
        disposedAt: '2026-12-10',
        dueDate: '2026-12-17',
        overdue: false,
      },
    ]);
    expect(pendingDisposals([v], [], '2026-12-17')[0].overdue).toBe(false);
    expect(pendingDisposals([v], [], '2026-12-18')[0].overdue).toBe(true);
  });

  it('надіслане повідомлення про цю дату закриває; чернетка або інша дата — ні', () => {
    const v = vehicle();
    expect(pendingDisposals([v], [letter()], '2026-12-12')).toEqual([]);
    expect(pendingDisposals([v], [letter({ status: 'DRAFT' })], '2026-12-12')).toHaveLength(1);
    // the date of the disposal was corrected after the notice — the new date is not reported yet
    const moved = vehicle({ disposedAt: '2026-12-11' });
    expect(pendingDisposals([moved], [letter()], '2026-12-12')).toHaveLength(1);
  });

  it('на обліку, зняття в майбутньому або давніше за 90 днів — не нагадуємо', () => {
    expect(pendingDisposals([vehicle({ disposedAt: null })], [], '2026-12-12')).toEqual([]);
    expect(pendingDisposals([vehicle({ disposedAt: '2026-12-20' })], [], '2026-12-12')).toEqual([]);
    expect(pendingDisposals([vehicle({ disposedAt: '2026-09-12' })], [], '2026-12-12')).toEqual([]);
    expect(pendingDisposals([vehicle({ disposedAt: '2026-09-13' })], [], '2026-12-12')).toHaveLength(1);
  });

  it('без марки й номера — тип транспорту', () => {
    const [p] = pendingDisposals([vehicle({ brand: '', plateNumber: '' })], [], '2026-12-12');
    expect(p.label).toBe('Вантажний автомобіль');
  });
});

describe('повідомлення в таблиці транспорту', () => {
  it('надіслане — перш за чернетку; без надісланого — строк', () => {
    const draft = letter({ id: 'l2', number: 'ВО-2', status: 'DRAFT', date: '2026-12-12' });
    expect(disposalNoticeOf(vehicle(), [draft, letter()])).toEqual({
      id: 'l1',
      number: 'ВО-1',
      date: '2026-12-11',
      status: 'SENT',
    });
    const [withDraft] = withDisposalNotices([vehicle()], [draft]);
    expect(withDraft.disposalNotice).toMatchObject({ id: 'l2', status: 'DRAFT' });
    expect(withDraft.disposalNoticeDue).toBe('2026-12-17');
    const [sent] = withDisposalNotices([vehicle()], [draft, letter()]);
    expect(sent.disposalNoticeDue).toBeNull();
    const [onBooks] = withDisposalNotices([vehicle({ disposedAt: null })], [letter()]);
    expect(onBooks).toMatchObject({ disposalNotice: null, disposalNoticeDue: null });
  });
});

describe('знімок повідомлення', () => {
  it('лише зняті з обліку, за датою зняття; підстава й кому — як внесено', () => {
    const s = buildDisposalSnapshot(ORG, 'Вигаданий ОРТЦК та СП', [
      vehicle({ id: 'v2', brand: 'Друга', disposedAt: '2026-12-12', disposalBasis: null, disposedTo: '' }),
      vehicle(),
    ]);
    expect(s).toEqual({
      tckName: 'Вигаданий ОРТЦК та СП',
      org: ORG,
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
        expect.objectContaining({ vehicleId: 'v2', basis: null, disposedTo: '' }),
      ],
    });
  });

  it('у листі — зашифровано, поруч лише id і дати; прочитаний — той самий', () => {
    const s = buildDisposalSnapshot(ORG, 'Вигаданий ОРТЦК та СП', [vehicle()]);
    const params = sealDisposalSnapshot(s);
    expect(params.vtoDisposal).toMatch(/^enc:v1:/);
    expect(JSON.stringify(params)).not.toContain('Покупець');
    expect(params.vtoDisposalRefs).toEqual([{ vehicleId: 'v1', disposedAt: '2026-12-10' }]);
    expect(readDisposalSnapshot(params)).toEqual(s);
    expect(readDisposalSnapshot({})).toBeNull();
    // a plain object (never written so, but read as it is)
    expect(readDisposalSnapshot({ vtoDisposal: s })).toEqual(s);
  });
});
