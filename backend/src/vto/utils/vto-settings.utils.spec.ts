import { describe, expect, it } from 'vitest';
import type { VtoSettings } from '../entities/vto-settings.entity.js';
import type { VtoSettingsDto } from '../vto.dto.js';
import { emptyContainers, vtoSettingsRow, vtoSettingsView, type VtoSettingsDefaults } from './vto-settings.utils.js';

// all people and phones are fictional
const DEFAULTS: VtoSettingsDefaults = {
  tckId: 'main-tck',
  headPosition: 'Директор',
  headName: 'Вигаданий Директор Тестович',
  phone: '+380320000000',
};

const stored = (over: Partial<VtoSettings> = {}): VtoSettings =>
  ({
    legalEntityId: 'le1',
    tckId: 't2',
    ownershipForm: 'приватна власність',
    garageLocation: 'м. Тестове, вул. Гаражна, 2',
    contacts: [
      {
        role: 'HEAD',
        position: 'Генеральний директор',
        fullName: 'Обраний Директор',
        officePhone: '',
        address: '',
        mobilePhone: '',
      },
    ],
    alertPhone: '+380320000002',
    containers: { ...emptyContainers(), available: { ...emptyContainers().available, canisters: 3 } },
    repairs: [
      {
        specialization: 'Вантажні',
        vehiclesCapital: 0,
        vehiclesMedium: 1,
        engines: 0,
        units: 0,
        tires: 0,
        repairPlaces: 1,
      },
    ],
    ...over,
  }) as VtoSettings;

describe('vtoSettingsView: підстановки лише при читанні', () => {
  it('нічого не збережено — основний ТЦК і директор з реквізитів, обидва позначено як підставлені', () => {
    const view = vtoSettingsView('le1', null, DEFAULTS);
    expect(view.tckId).toBe('main-tck');
    expect(view.contacts).toEqual([expect.objectContaining({ role: 'HEAD', fullName: 'Вигаданий Директор Тестович' })]);
    expect(view.defaults).toEqual({ tck: true, headContact: true });
  });

  it('збережено ТЦК і директора — нічого не підставлено', () => {
    const view = vtoSettingsView('le1', stored(), { ...DEFAULTS, tckId: null });
    expect(view.tckId).toBe('t2');
    expect(view.contacts.map((c) => c.fullName)).toEqual(['Обраний Директор']);
    expect(view.defaults).toEqual({ tck: false, headContact: false });
  });

  it('серед збережених керівників немає директора — його додано з реквізитів першим', () => {
    const hr = {
      role: 'HR' as const,
      position: 'Кадровик',
      fullName: 'Кадрова Тестова',
      officePhone: '',
      address: '',
      mobilePhone: '',
    };
    const view = vtoSettingsView('le1', stored({ tckId: null, contacts: [hr] }), DEFAULTS);
    expect(view.contacts.map((c) => c.role)).toEqual(['HEAD', 'HR']);
    expect(view.defaults).toEqual({ tck: true, headContact: true });
  });

  it('немає ні обраного, ні основного ТЦК — ТЦК порожній і не позначений як підставлений', () => {
    const view = vtoSettingsView('le1', null, { ...DEFAULTS, tckId: null });
    expect(view.tckId).toBeNull();
    expect(view.defaults.tck).toBe(false);
  });
});

describe('vtoSettingsRow: збереження — злиття', () => {
  it('«Тара та ремонт» без збереженого рядка — реквізити лишаються порожніми (підстановки не заморожено)', () => {
    const row = vtoSettingsRow({ containers: { available: { canisters: 2 } }, repairs: [] } as VtoSettingsDto, null);
    expect(row).toMatchObject({ tckId: null, ownershipForm: '', contacts: [], alertPhone: '' });
    expect(row.containers.available.canisters).toBe(2);
  });

  it('«Тара та ремонт» не чіпає збережених реквізитів, «Реквізити» — тари й ремонту', () => {
    const equipment = vtoSettingsRow(
      { containers: { assigned: { handPumps: 1 } }, repairs: [] } as VtoSettingsDto,
      stored(),
    );
    expect(equipment).toMatchObject({ tckId: 't2', ownershipForm: 'приватна власність', alertPhone: '+380320000002' });
    expect(equipment.contacts.map((c) => c.fullName)).toEqual(['Обраний Директор']);
    expect(equipment.containers.available.canisters).toBe(0);
    expect(equipment.containers.assigned.handPumps).toBe(1);
    expect(equipment.repairs).toEqual([]);

    const requisites = vtoSettingsRow(
      {
        tckId: null,
        ownershipForm: '  державна власність ',
        garageLocation: '',
        contacts: [],
        alertPhone: '',
      } as VtoSettingsDto,
      stored(),
    );
    expect(requisites).toMatchObject({
      tckId: null,
      ownershipForm: 'державна власність',
      garageLocation: '',
      contacts: [],
    });
    expect(requisites.containers.available.canisters).toBe(3);
    expect(requisites.repairs).toHaveLength(1);
  });

  it('порожні рядки ремонту не зберігаються', () => {
    const row = vtoSettingsRow({
      repairs: [{ specialization: '' }, { specialization: 'Шини', tires: 2 }],
    } as VtoSettingsDto);
    expect(row.repairs.map((r) => r.specialization)).toEqual(['Шини']);
  });
});
