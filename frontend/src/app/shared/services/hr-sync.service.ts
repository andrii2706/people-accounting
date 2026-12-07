import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  HrBatchSummary,
  HrBatchView,
  HrFetchRequestForm,
  HrFetchRequestView,
  HrODataCheck,
  HrSyncForm,
  HrSyncSettingsView,
  HrTokenIssued,
} from '../interfaces/hr-sync.interface';

/**
 * Employees from 1C / BAS: the settings of a legal entity, the key for 1C, the single fetch, the deliveries and
 * their review, the requests for a repeat fetch (the director decides).
 */
@Injectable({ providedIn: 'root' })
export class HrSyncService {
  private readonly http = inject(HttpClient);
  private readonly url = (entityId: string, path = '') =>
    `api/legal-entities/${entityId}/hr-sync${path}`;

  get(entityId: string) {
    return this.http.get<HrSyncSettingsView>(this.url(entityId));
  }

  history(entityId: string) {
    return this.http.get<HrBatchSummary[]>(this.url(entityId, '/batches'));
  }

  save(entityId: string, body: HrSyncForm) {
    return firstValueFrom(this.http.put<HrSyncSettingsView>(this.url(entityId), body));
  }

  remove(entityId: string) {
    return firstValueFrom(this.http.delete<void>(this.url(entityId)));
  }

  issueToken(entityId: string, validDays: number) {
    return firstValueFrom(
      this.http.post<HrTokenIssued>(this.url(entityId, '/token'), { validDays }),
    );
  }

  revokeToken(entityId: string) {
    return firstValueFrom(this.http.delete<HrSyncSettingsView>(this.url(entityId, '/token')));
  }

  check(entityId: string) {
    return firstValueFrom(this.http.post<HrODataCheck>(this.url(entityId, '/check'), {}));
  }

  /** «Отримати»: the first time freely, later only with an approval (409 HR_FETCH_LOCKED otherwise). */
  pull(entityId: string) {
    return firstValueFrom(this.http.post<HrBatchView>(this.url(entityId, '/pull'), {}));
  }

  fetchRequests(entityId: string) {
    return this.http.get<HrFetchRequestView[]>(this.url(entityId, '/fetch-requests'));
  }

  requestFetch(entityId: string, body: HrFetchRequestForm) {
    return firstValueFrom(
      this.http.post<HrFetchRequestView>(this.url(entityId, '/fetch-requests'), body),
    );
  }

  decideFetch(entityId: string, requestId: string, action: 'approve' | 'reject', comment: string) {
    return firstValueFrom(
      this.http.post<HrFetchRequestView>(
        this.url(entityId, `/fetch-requests/${requestId}/${action}`),
        comment ? { comment } : {},
      ),
    );
  }

  batch(entityId: string, batchId: string) {
    return firstValueFrom(this.http.get<HrBatchView>(this.url(entityId, `/batches/${batchId}`)));
  }

  apply(entityId: string, batchId: string) {
    return firstValueFrom(
      this.http.post<HrBatchView>(this.url(entityId, `/batches/${batchId}/apply`), {}),
    );
  }

  discard(entityId: string, batchId: string) {
    return firstValueFrom(
      this.http.post<HrBatchView>(this.url(entityId, `/batches/${batchId}/discard`), {}),
    );
  }
}
