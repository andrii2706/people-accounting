import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  AuditEntry,
  EmployeeChangeUpdate,
  EmployeeDetails,
  EmployeeList,
  EmployeePayload,
  PendingChange,
  TckMatch,
} from '../interfaces/employee.interface';
import type { EmployeeFile, RulesAcknowledgeResult } from '../interfaces/employee-file.interface';

/**
 * Employees and registration data changes.
 * Observable methods — for resolvers (data is ready before the page opens and not duplicated after SSR);
 * *Resource — for background/reactive data (menu counter, audit log on demand).
 */
@Injectable({ providedIn: 'root' })
export class EmployeesService {
  private readonly http = inject(HttpClient);

  list(params: Record<string, string>) {
    return this.http.get<EmployeeList>('api/employees', { params });
  }

  details(id: string) {
    return this.http.get<EmployeeDetails>(`api/employees/${id}`);
  }

  pendingChanges() {
    return this.http.get<PendingChange[]>('api/employees/changes/pending');
  }

  /** When `trigger` returns undefined the request is not made (e.g. before the temporary password is changed). */
  pendingChangesResource(trigger: () => unknown = () => 0) {
    return httpResource<PendingChange[]>(
      () => (trigger() === undefined ? undefined : 'api/employees/changes/pending'),
      { defaultValue: [] },
    );
  }

  auditResource(id: () => string | undefined) {
    return httpResource<AuditEntry[]>(() => (id() ? `api/employees/${id()}/audit` : undefined), {
      defaultValue: [],
    });
  }

  create(payload: EmployeePayload) {
    return firstValueFrom(this.http.post<EmployeeDetails>('api/employees', payload));
  }

  update(id: string, payload: EmployeePayload) {
    return firstValueFrom(this.http.patch<EmployeeDetails>(`api/employees/${id}`, payload));
  }

  dismiss(
    id: string,
    body: {
      dismissalDate: string;
      dismissalOrderNumber?: string;
      dismissalOrderDate?: string | null;
    },
  ) {
    return firstValueFrom(this.http.post<EmployeeDetails>(`api/employees/${id}/dismiss`, body));
  }

  /** Working employees without a TCK whose military document was issued by this TCK. */
  tckMatches(tckId: string) {
    return firstValueFrom(this.http.get<TckMatch[]>(`api/employees/tck-matches/${tckId}`));
  }

  assignTck(tckId: string, employeeIds: string[]) {
    return firstValueFrom(
      this.http.post<{ assigned: number }>('api/employees/tck-assign', { tckId, employeeIds }),
    );
  }

  updateChange(id: string, body: EmployeeChangeUpdate) {
    return firstValueFrom(this.http.patch(`api/employees/changes/${id}`, body));
  }

  /** «Ознайомлені з правилами військового обліку» on this day (п. 34). */
  acknowledgeRules(employeeIds: string[], rulesAcknowledgedAt: string) {
    return firstValueFrom(
      this.http.post<RulesAcknowledgeResult>('api/employees/rules-acknowledged', {
        employeeIds,
        rulesAcknowledgedAt,
      }),
    );
  }

  /** The acknowledgement sheet: the chosen employees, or everyone of the legal entity not acknowledged yet. */
  rulesSheetUrl(opts: { ids?: string[]; entity?: string }) {
    const params = new URLSearchParams();
    if (opts.ids?.length) params.set('ids', opts.ids.join(','));
    else if (opts.entity) params.set('entity', opts.entity);
    const q = params.toString();
    return `api/employees/rules-sheet.docx${q ? `?${q}` : ''}`;
  }

  /** «Опис справи»: the copies of the military registration documents (п. 37, 38). */
  caseInventoryUrl(entity: string) {
    return `api/employees/case-inventory.docx${entity ? `?entity=${entity}` : ''}`;
  }

  /** The copies of the military registration documents of a card. */
  files(id: string) {
    return firstValueFrom(this.http.get<EmployeeFile[]>(`api/employees/${id}/files`));
  }

  uploadFile(id: string, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return firstValueFrom(this.http.post<EmployeeFile>(`api/employees/${id}/files`, body));
  }

  fileUrl(id: string, fileId: string) {
    return `api/employees/${id}/files/${fileId}`;
  }

  removeFile(id: string, fileId: string) {
    return firstValueFrom(this.http.delete<void>(`api/employees/${id}/files/${fileId}`));
  }
}
