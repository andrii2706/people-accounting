import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { EmployeeDetails } from '../interfaces/employee.interface';
import type {
  RestoreVersionPayload,
  VersionCard,
  VersionSummary,
} from '../interfaces/employee-version.interface';

/**
 * The saved versions of an employee card: «Дані станом на дату», one version with its comparison, and
 * «Повернути попередні дані». *Resource — reactive data of the page (the request follows the date / the version).
 */
@Injectable({ providedIn: 'root' })
export class EmployeeVersionsService {
  private readonly http = inject(HttpClient);

  /** The versions of the card, the latest first. */
  listResource(employeeId: () => string | undefined) {
    return httpResource<VersionSummary[]>(
      () => (employeeId() ? `api/employees/${employeeId()}/versions` : undefined),
      { defaultValue: [] },
    );
  }

  /** The card of a version: opened directly (`version`), or the one in force on the `date`. */
  cardResource(query: () => { employeeId: string; version?: string; date?: string } | undefined) {
    return httpResource<VersionCard>(() => {
      const q = query();
      if (!q) return undefined;
      const base = `api/employees/${q.employeeId}/versions`;
      if (q.version) return `${base}/${encodeURIComponent(q.version)}`;
      return q.date ? `${base}/as-of?date=${encodeURIComponent(q.date)}` : undefined;
    });
  }

  restore(employeeId: string, versionId: string, payload: RestoreVersionPayload) {
    return firstValueFrom(
      this.http.post<EmployeeDetails>(
        `api/employees/${employeeId}/versions/${versionId}/restore`,
        payload,
      ),
    );
  }
}
