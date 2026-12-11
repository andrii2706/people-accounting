import { computed, inject, type Signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import type { VtoVehicleView } from '../interfaces/vto.interface';
import { VtoService } from '../services/vto.service';

/**
 * «Закріплений транспорт» of the employee card (the view and the form): loaded in the background for a saved card of
 * a legal entity, null while loading, when there is none or when the request fails (silently). Call in an injection
 * context (a field initializer).
 */
export function injectAssignedVehicle(
  card: () => { entityId: string; employeeId: string } | undefined,
): Signal<VtoVehicleView | null> {
  const vto = inject(VtoService);
  const vehicle = rxResource({
    params: card,
    stream: ({ params }) => vto.assignedVehicle(params.entityId, params.employeeId),
  });
  return computed(() => (vehicle.hasValue() ? vehicle.value() : null));
}
