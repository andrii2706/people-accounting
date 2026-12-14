/** The vehicles of a legal entity as the page and the statement read them. */
import { fullName } from '../../military/employee-format.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { VtoVehicleView } from '../../shared/interfaces/vto.interface.js';
import type { VtoVehicle } from '../entities/vto-vehicle.entity.js';
import type { CreateVtoVehicleDto, UpdateVtoVehicleDto } from '../vto.dto.js';
import { normalizePlate } from './vto-plate.utils.js';

/** A vehicle for the API: the name of the employee from his card as it is now. */
export function vtoVehicleView(v: VtoVehicle): VtoVehicleView {
  return {
    id: v.id,
    legalEntityId: v.legalEntityId,
    type: v.type,
    brand: v.brand,
    plateNumber: v.plateNumber,
    technicalCondition: v.technicalCondition,
    manufactureYear: v.manufactureYear ?? null,
    residualValue: v.residualValue ?? null,
    acquiredAt: v.acquiredAt ?? null,
    disposedAt: v.disposedAt ?? null,
    disposalBasis: v.disposedAt ? (v.disposalBasis ?? null) : null,
    disposedTo: v.disposedAt ? (v.disposedTo ?? '') : '',
    // the letters are not read here: VtoService.vehicles fills these in
    disposalNotice: null,
    disposalNoticeDue: null,
    driverEmployeeId: v.driverEmployeeId ?? null,
    driverName: v.driver ? fullName(v.driver) : '',
    notes: v.notes,
  };
}

/** The enterprise has it on the date: acquired on or before it (or always had), not taken off the books by then. */
export function vehicleOnDate(v: Pick<VtoVehicleView, 'acquiredAt' | 'disposedAt'>, date: IsoDate): boolean {
  return (!v.acquiredAt || v.acquiredAt <= date) && (!v.disposedAt || v.disposedAt > date);
}

/** The order of the table and of the statement: by type, brand and plate. */
export function compareVehicles(
  a: Pick<VtoVehicleView, 'type' | 'brand' | 'plateNumber'>,
  b: Pick<VtoVehicleView, 'type' | 'brand' | 'plateNumber'>,
): number {
  return (
    a.type.localeCompare(b.type, 'uk') ||
    a.brand.localeCompare(b.brand, 'uk') ||
    a.plateNumber.localeCompare(b.plateNumber, 'uk')
  );
}

/** The columns a create / an edit writes: only what was sent; an empty date is no date. */
export function vtoVehiclePatch(dto: UpdateVtoVehicleDto): Partial<VtoVehicle> {
  const out: Partial<VtoVehicle> = {};
  if (dto.type !== undefined) out.type = dto.type.trim();
  if (dto.brand !== undefined) out.brand = dto.brand.trim();
  if (dto.plateNumber !== undefined) out.plateNumber = normalizePlate(dto.plateNumber);
  if (dto.technicalCondition !== undefined) out.technicalCondition = dto.technicalCondition.trim();
  if (dto.manufactureYear !== undefined) out.manufactureYear = dto.manufactureYear;
  if (dto.residualValue !== undefined) out.residualValue = dto.residualValue;
  if (dto.acquiredAt !== undefined) out.acquiredAt = dto.acquiredAt || null;
  if (dto.disposedAt !== undefined) out.disposedAt = dto.disposedAt || null;
  if (dto.disposalBasis !== undefined) out.disposalBasis = dto.disposalBasis || null;
  if (dto.disposedTo !== undefined) out.disposedTo = dto.disposedTo.trim();
  // back on the books: how and to whom it left no longer apply
  if (dto.disposedAt !== undefined && !out.disposedAt) {
    out.disposalBasis = null;
    out.disposedTo = '';
  }
  if (dto.driverEmployeeId !== undefined) out.driverEmployeeId = dto.driverEmployeeId || null;
  if (dto.notes !== undefined) out.notes = dto.notes.trim();
  return out;
}

/** A new vehicle: what was not sent is empty. */
export function vtoVehicleNew(legalEntityId: string, dto: CreateVtoVehicleDto): Partial<VtoVehicle> {
  return {
    legalEntityId,
    plateNumber: '',
    technicalCondition: '',
    manufactureYear: null,
    residualValue: null,
    acquiredAt: null,
    disposedAt: null,
    disposalBasis: null,
    disposedTo: '',
    driverEmployeeId: null,
    notes: '',
    ...vtoVehiclePatch(dto),
  };
}
