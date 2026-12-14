import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, firstValueFrom, map, type Observable, of } from 'rxjs';
import type { Letter } from '../interfaces/letter.interface';
import type {
  VtoDeadlineView,
  VtoDisposalLetterRequest,
  VtoDriverView,
  VtoLetterRequest,
  VtoPreview,
  VtoSettingsInput,
  VtoSettingsView,
  VtoVehicleInput,
  VtoVehicleView,
} from '../interfaces/vto.interface';
import { assignedVehicleOf } from '../utils/vto.utils';

/**
 * «Транспорт (ВТО)»: the vehicles, the settings of the statement, the preview, the deadline, the drivers and the
 * statement as a letter. Statements already formed are in the letters list (`type: 'VTO_STATEMENT'`).
 */
@Injectable({ providedIn: 'root' })
export class VtoService {
  private readonly http = inject(HttpClient);
  private readonly url = (entityId: string, path = '') =>
    `api/legal-entities/${entityId}/vto${path}`;

  vehicles(entityId: string) {
    return this.http.get<VtoVehicleView[]>(this.url(entityId, '/vehicles'));
  }

  /**
   * The vehicle on the books the employee is assigned to (the line of the employee card): null when there is none or
   * the request fails — silently, the card just does not show the line.
   */
  assignedVehicle(entityId: string, employeeId: string): Observable<VtoVehicleView | null> {
    return this.vehicles(entityId).pipe(
      map((list) => assignedVehicleOf(list, employeeId)),
      catchError(() => of(null)),
    );
  }

  createVehicle(entityId: string, input: VtoVehicleInput) {
    return firstValueFrom(this.http.post<VtoVehicleView>(this.url(entityId, '/vehicles'), input));
  }

  updateVehicle(entityId: string, id: string, patch: Partial<VtoVehicleInput>) {
    return firstValueFrom(
      this.http.patch<VtoVehicleView>(this.url(entityId, `/vehicles/${id}`), patch),
    );
  }

  deleteVehicle(entityId: string, id: string) {
    return firstValueFrom(this.http.delete<void>(this.url(entityId, `/vehicles/${id}`)));
  }

  settings(entityId: string) {
    return this.http.get<VtoSettingsView>(this.url(entityId, '/settings'));
  }

  saveSettings(entityId: string, settings: VtoSettingsInput) {
    return firstValueFrom(
      this.http.put<VtoSettingsView>(this.url(entityId, '/settings'), settings),
    );
  }

  /** What the statement on `date` would hold (not saved anywhere). */
  preview(entityId: string, date: string) {
    return this.http.get<VtoPreview>(this.url(entityId, '/preview'), { params: { date } });
  }

  deadline(entityId: string) {
    return this.http.get<VtoDeadlineView>(this.url(entityId, '/deadline'));
  }

  drivers(entityId: string) {
    return this.http.get<VtoDriverView[]>(this.url(entityId, '/drivers'));
  }

  statementDocxUrl(entityId: string, date: string) {
    return `${this.url(entityId, '/statement/docx')}?date=${date}`;
  }

  /** «Сформувати відомість»: the statement on `reportDate` is frozen into a new letter to the TCK. */
  createLetter(body: VtoLetterRequest) {
    return firstValueFrom(this.http.post<Letter>('api/letters/vto', body));
  }

  /**
   * «Сформувати повідомлення ТЦК»: the vehicles taken off the books are frozen into a new letter «Повідомлення про
   * відчуження» (p. 15 of the Regulation, within 7 days) to the TCK of the statement.
   */
  createDisposalLetter(body: VtoDisposalLetterRequest) {
    return firstValueFrom(this.http.post<Letter>('api/letters/vto-disposal', body));
  }
}
