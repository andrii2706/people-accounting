import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, HR } from '../../../test/fixtures.js';
import { wire } from '../../../test/wiring.js';
import { todayIso } from '../../common/utils/dates.utils.js';
import { EmployeeVersionStore } from './employee-version-store.service.js';
import { EmployeeVersionsController } from './employee-versions.controller.js';
import { EmployeeVersionsService } from './employee-versions.service.js';

let w: ReturnType<typeof wire>;
let controller: EmployeeVersionsController;

beforeEach(() => {
  w = wire();
  const store = new EmployeeVersionStore(w.db.dataSource as never);
  controller = new EmployeeVersionsController(
    w.employees,
    new EmployeeVersionsService(w.employees, store, w.audit, w.db.dataSource as never),
  );
});

describe('EmployeeVersionsController: межі юрособи', () => {
  it('версії чужого працівника — «не знайдено», жодного натяку, що він є', async () => {
    const e = w.seedEmployee({ legalEntityId: 'le2' });
    const id = '11111111-1111-4111-8111-111111111111';
    await expect(controller.list(e.id, 'le1')).rejects.toThrow('Працівника не знайдено');
    await expect(controller.asOf(e.id, { date: todayIso() }, HR, 'le1')).rejects.toThrow('Працівника не знайдено');
    await expect(controller.get(e.id, id, HR, 'le1')).rejects.toThrow('Працівника не знайдено');
    await expect(controller.restore(e.id, id, { reason: 'Перевірка' }, HR, 'le1')).rejects.toThrow(
      'Працівника не знайдено',
    );
  });

  it('свій працівник: перелік версій, дані на дату, версія; головний адміністратор бачить усіх', async () => {
    const e = w.seedEmployee({ passportType: 'ID_CARD' });
    const list = await controller.list(e.id, 'le1');
    expect(list).toHaveLength(1);
    expect((await controller.asOf(e.id, { date: todayIso() }, HR, 'le1')).version.number).toBe(1);
    expect((await controller.get(e.id, list[0].id, ADMIN, null)).employeeId).toBe(e.id);
    await expect(controller.restore(e.id, list[0].id, { reason: 'Перевірка' }, HR, 'le1')).rejects.toThrow(
      'повертати нічого',
    );
  });
});
