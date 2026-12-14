import { describe, expect, it } from 'vitest';
import type { VtoStatementSnapshot } from '../../shared/interfaces/vto.interface.js';
import { publicLetterParams, readVtoSnapshot, sealVtoSnapshot, vtoSummary } from './vto-letter.utils.js';

/** A fictional statement with one person in it. */
const SNAPSHOT = {
  reportDate: '2026-12-01',
  tckName: 'Уявний РТЦК та СП',
  vehicles: [{ plateNumber: 'ВС0001АА', person: { fullName: 'Водієнко Степан Петрович', address: 'м. Тестове' } }],
  contacts: [{ role: 'HEAD', fullName: 'Вигаданий Директор Тестович', mobilePhone: '+380500000001' }],
  driversTotal: 3,
  driversLiable: 2,
} as unknown as VtoStatementSnapshot;

describe('знімок відомості в листі', () => {
  it('зашифровано ключами карток; поруч — підсумок без персональних даних', () => {
    const sealed = sealVtoSnapshot(SNAPSHOT);
    expect(sealed.vto).toMatch(/^enc:v1:/);
    expect(JSON.stringify(sealed)).not.toMatch(/Водієнко|Вигаданий|\+380500000001/);
    expect(sealed.vtoSummary).toEqual({
      reportDate: '2026-12-01',
      vehicles: 1,
      driversTotal: 3,
      driversLiable: 2,
      tckName: 'Уявний РТЦК та СП',
    });
    expect(readVtoSnapshot({ reportDate: '2026-12-01', ...sealed })).toEqual(SNAPSHOT);
  });

  it('старий лист з відкритим знімком читається як є; без знімка — нічого', () => {
    expect(readVtoSnapshot({ vto: SNAPSHOT })).toBe(SNAPSHOT);
    expect(readVtoSnapshot({ reportDate: '2026-12-01' })).toBeNull();
    expect(readVtoSnapshot(null)).toBeNull();
  });

  it('API листа: без знімка (зашифрованого чи відкритого), з підсумком', () => {
    const sealed = { reportDate: '2026-12-01', ...sealVtoSnapshot(SNAPSHOT) };
    expect(publicLetterParams(sealed)).toEqual({ reportDate: '2026-12-01', vtoSummary: vtoSummary(SNAPSHOT) });
    expect(publicLetterParams({ vto: SNAPSHOT })).toEqual({ vtoSummary: vtoSummary(SNAPSHOT) });
    // the params of other letters are untouched
    const lists = { reportDate: '2026-11-01', groups: null };
    expect(publicLetterParams(lists)).toBe(lists);
    expect(publicLetterParams(null)).toEqual({});
  });

  it('API листа про відчуження: без знімка, лише id і дати', () => {
    const refs = [{ vehicleId: 'v1', disposedAt: '2026-12-10' }];
    expect(publicLetterParams({ vtoDisposal: 'enc:v1:x', vtoDisposalRefs: refs })).toEqual({ vtoDisposalRefs: refs });
  });
});
