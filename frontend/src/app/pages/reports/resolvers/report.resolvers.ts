import { inject } from '@angular/core';
import type { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
import type {
  ListSnapshotReport,
  ListsPageData,
} from '../../../shared/interfaces/list-settings.interface';
import type {
  OperationalReport,
  TckExtractSummary,
} from '../../../shared/interfaces/report.interface';
import type { VtoReportData } from '../../../shared/interfaces/vto.interface';
import { VtoService } from '../../../shared/services/vto.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import type { VtoEntity } from '../../vto/resolvers/vto.resolvers';
import { vtoEntityResolver } from '../../vto/resolvers/vto.resolvers';
import { ListsService } from '../../../shared/services/lists.service';
import { ReportsService } from '../../../shared/services/reports.service';
import { reportDateOrToday } from '../../../shared/utils/date.utils';
import { resolveOr } from '../../../shared/utils/router.utils';

const dateOf = (route: ActivatedRouteSnapshot) =>
  reportDateOrToday(route.queryParamMap.get('date'));
const entityOf = (route: ActivatedRouteSnapshot) => route.queryParamMap.get('entity') ?? '';

/**
 * The lists page shows formed lists only: ?snapshot= — the chosen ones, otherwise the latest; none — the page
 * offers «Сформувати».
 */
export const listsPageResolver: ResolveFn<ListsPageData> = (route) => {
  const service = inject(ListsService);
  const wanted = route.queryParamMap.get('snapshot');
  return resolveOr(
    service.snapshots(entityOf(route)).pipe(
      switchMap((snapshots) => {
        const id = snapshots.some((s) => s.id === wanted) ? wanted : snapshots[0]?.id;
        if (!id) return of<ListsPageData>({ snapshots, report: null });
        return service.snapshot(id).pipe(
          catchError(() => of<ListSnapshotReport | null>(null)),
          map((report) => ({ snapshots, report })),
        );
      }),
    ),
    '/',
  ) as never;
};

export const operationalReportResolver: ResolveFn<OperationalReport> = (route) =>
  resolveOr(inject(ReportsService).operational(dateOf(route), entityOf(route)), '/') as never;

/** Extracts: every TCK with the number of people in each list. */
export const extractsResolver: ResolveFn<TckExtractSummary[]> = (route) =>
  resolveOr(inject(ReportsService).extracts(dateOf(route), entityOf(route)), '/') as never;

/**
 * «Відомість ВТО»: the preview and the deadline on ?date= for the legal entity of vtoEntityResolver. A preview the
 * server rejects (a date after today — 400 «Дата не може бути в майбутньому»; no access…) does not cancel the
 * navigation — the page shows the server's message instead of the preview.
 */
export const vtoReportResolver: ResolveFn<VtoReportData> = (route, state) => {
  const vto = inject(VtoService);
  const date = dateOf(route);
  const { entityId } = vtoEntityResolver(route, state) as VtoEntity;
  if (!entityId) {
    return of<VtoReportData>({ entityId, date, preview: null, previewError: '', deadline: null });
  }
  return forkJoin({
    preview: vto.preview(entityId, date).pipe(
      map((preview) => ({ preview, previewError: '' })),
      catchError((err: unknown) =>
        of({ preview: null, previewError: apiErrorMessage(err, 'Не вдалося сформувати перегляд') }),
      ),
    ),
    deadline: vto.deadline(entityId).pipe(catchError(() => of(null))),
  }).pipe(map(({ preview, deadline }) => ({ entityId, date, ...preview, deadline })));
};
