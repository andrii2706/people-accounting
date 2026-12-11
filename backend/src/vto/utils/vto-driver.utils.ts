/** The drivers of a legal entity working on a date, as the vehicle form offers them. */
import type { Employee } from '../../employees/entities/employee.entity.js';
import { fullName } from '../../military/employee-format.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { VtoDriverView, VtoVehicleView } from '../../shared/interfaces/vto.interface.js';
import { isDriverOn, isLiable, statementPerson } from './vto-snapshot.utils.js';
import { vehicleOnDate } from './vto-vehicle.utils.js';

/** Marked as drivers and working on the date, by surname; each with the vehicles on the books assigned to him. */
export function vtoDriverViews(cards: Employee[], vehicles: VtoVehicleView[], date: IsoDate): VtoDriverView[] {
  const onBooks = vehicles.filter((v) => v.driverEmployeeId && vehicleOnDate(v, date));
  return cards
    .filter((c) => isDriverOn(c, date))
    .map((c) => {
      const person = statementPerson(c);
      return {
        id: c.id,
        fullName: fullName(c),
        rank: person.rank,
        vos: person.vos,
        liable: isLiable(c),
        vehicleIds: onBooks.filter((v) => v.driverEmployeeId === c.id).map((v) => v.id),
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'uk'));
}
