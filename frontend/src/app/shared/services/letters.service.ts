import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  DeliveryUpdate,
  LetterProof,
  MarkSentRequest,
  EmployeeNotice,
  Letter,
  LetterDetails,
  LetterUpdate,
  ExternalNoticeRequest,
  ReportLetterRequest,
  ReconciliationPart,
} from '../interfaces/letter.interface';
import type { LabelPrintData } from '../interfaces/label-settings.interface';

/** Register of outgoing letters to the TCK, documents and hand-over. */
@Injectable({ providedIn: 'root' })
export class LettersService {
  private readonly http = inject(HttpClient);

  list(params: Record<string, string>) {
    return this.http.get<Letter[]>('api/letters', { params });
  }

  details(id: string) {
    return this.http.get<LetterDetails>(`api/letters/${id}`);
  }

  documentUrl(id: string) {
    return `api/letters/${id}/docx`;
  }

  /** Reconciliation: the cover letter, the inventory (form 107) or both — for a letter with lists / extracts. */
  /** The inventory for the post office (form 107) of the operational report and other letters. */
  inventoryUrl(id: string) {
    return `api/letters/${id}/inventory`;
  }

  /** The letter, form 107 and the label in one .zip — each a file of its own. */
  postPackageUrl(id: string) {
    return `api/letters/${id}/post-package`;
  }

  reconciliationUrl(id: string, part: ReconciliationPart = 'all') {
    return `api/letters/${id}/reconciliation?part=${part}`;
  }

  /** Notices for several employees — the server creates one letter per TCK. */
  createChangeNotices(employeeIds: string[], changeIds?: string[]) {
    return firstValueFrom(
      this.http.post<LetterDetails[]>('api/letters/change-notices', { employeeIds, changeIds }),
    );
  }

  /** Stored notices of an employee (history in the employee card). */
  employeeNotices(employeeId: string) {
    return this.http.get<EmployeeNotice[]>('api/change-notices', { params: { employeeId } });
  }

  /** URL of a page of «Надіслані» (all notices of the scope). */
  noticeRegistryUrl(params: { q?: string; state?: string; page?: number }) {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.state) query.set('state', params.state);
    if (params.page && params.page > 1) query.set('page', String(params.page));
    const text = query.toString();
    return `api/change-notices/registry${text ? `?${text}` : ''}`;
  }

  noticeDocxUrl(noticeId: string) {
    return `api/change-notices/${noticeId}/docx`;
  }

  /** «Створити таке саме»: a new draft letter with the same notice for the same employee (data from the card now). */
  copyNotice(noticeId: string) {
    return firstValueFrom(this.http.post<LetterDetails>(`api/change-notices/${noticeId}/copy`, {}));
  }

  /** Envelope labels (sender / recipient) for one or many letters, .docx. */
  labelsUrl(letterIds: string[]) {
    return `api/letters/labels?ids=${letterIds.join(',')}`;
  }

  /** The same labels for printing from the browser — with the label settings of each legal entity. */
  labelPrintData(letterIds: string[]) {
    return this.http.get<LabelPrintData>('api/letters/labels/print', {
      params: { ids: letterIds.join(',') },
    });
  }

  /** The print page of the app (opens in a new tab and calls the print dialog). */
  labelsPrintUrl(letterIds: string[]) {
    return `/print/labels?ids=${letterIds.join(',')}`;
  }

  createChangeNotice(employeeId: string, changeIds?: string[]) {
    return firstValueFrom(
      this.http.post<LetterDetails>('api/letters/change-notice', { employeeId, changeIds }),
    );
  }

  createReport(body: ReportLetterRequest) {
    return firstValueFrom(this.http.post<LetterDetails>('api/letters/report', body));
  }

  /** A notice sent before the system: stored with its real number, without a document. */
  createExternalNotice(body: ExternalNoticeRequest) {
    return firstValueFrom(this.http.post<LetterDetails>('api/letters/external-notice', body));
  }

  update(id: string, body: LetterUpdate) {
    return firstValueFrom(this.http.patch<LetterDetails>(`api/letters/${id}`, body));
  }

  remove(id: string) {
    return firstValueFrom(this.http.delete<void>(`api/letters/${id}`));
  }

  /** The letter was handed over to the TCK outside the system: how, when, under which number. */
  markSent(id: string, body: MarkSentRequest) {
    return firstValueFrom(this.http.post<LetterDetails>(`api/letters/${id}/mark-sent`, body));
  }

  /** Delivery details added later: the tracking number, the TCK incoming number and date. */
  updateDelivery(id: string, body: DeliveryUpdate) {
    return firstValueFrom(this.http.patch<LetterDetails>(`api/letters/${id}/delivery`, body));
  }

  /** A proof of the hand-over: a scan / photo (PDF, JPG, PNG). */
  addProof(id: string, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return firstValueFrom(this.http.post<LetterProof>(`api/letters/${id}/proofs`, body));
  }

  proofUrl(id: string, proofId: string) {
    return `api/letters/${id}/proofs/${proofId}`;
  }

  removeProof(id: string, proofId: string) {
    return firstValueFrom(this.http.delete<void>(`api/letters/${id}/proofs/${proofId}`));
  }
}
