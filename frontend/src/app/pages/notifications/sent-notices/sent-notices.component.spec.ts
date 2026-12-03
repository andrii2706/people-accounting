import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { renderPage } from '../../../testing/page.testing';
import { SentNoticesComponent } from './sent-notices.component';

/** A page of «Сформовані й надіслані» about fictional people. */
const PAGE = {
  items: [
    {
      id: 'n1',
      letterId: 'l1',
      sequence: 1,
      employeeId: 'e1',
      employeeName: 'Вигаданий Петро Іванович',
      changeType: 'HIRE',
      typeLabel: 'Прийняття на роботу',
      effectiveDate: '2026-11-01',
      createdAt: '2026-11-02T09:00:00Z',
      letter: {
        id: 'l1',
        number: '15',
        date: '2026-11-02',
        status: 'SENT',
        external: false,
        sentAt: '2026-11-03T10:00:00Z',
        sentMethod: 'HAND',
        receivedNumber: '45',
        receivedDate: '2026-11-03',
        proofCount: 1,
      },
    },
  ],
  total: 51,
  page: 1,
  pageSize: 50,
};

type State = {
  search: (v: string) => void;
  setState: (v: string) => void;
  go: (d: number) => void;
  page: () => number;
  range: () => string;
  hasNext: () => boolean;
  noticeActions: (n: (typeof PAGE.items)[number]) => MenuAction[];
};

describe('SentNoticesComponent — сформовані повідомлення', () => {
  afterEach(() => vi.useRealTimers());

  it('список з листом і станом передачі; фільтр, пошук і сторінки — у запиті', async () => {
    const { s, el, http, update, fixture } = renderPage<SentNoticesComponent, State>(
      SentNoticesComponent,
      {},
    );
    http.expectOne('api/change-notices/registry').flush(PAGE);
    await fixture.whenStable();
    update();
    expect(el.textContent).toContain('Вигаданий Петро Іванович');
    expect(el.textContent).toContain('вих. № 15');
    expect(el.textContent).toContain('отримано ТЦК: вх. № 45');
    // every action of a row is in its menu
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(el.querySelectorAll('tbody ui-button, tbody a[download]')).toHaveLength(0);
    expect(s.noticeActions(PAGE.items[0]).map((a) => a.label)).toEqual([
      'Створити таке саме',
      'Текст повідомлення .docx',
    ]);
    expect(s.range()).toBe('1–1 з 51');
    expect(s.hasNext()).toBe(true);

    s.setState('received');
    update();
    http.expectOne('api/change-notices/registry?state=received').flush(PAGE);
    vi.useFakeTimers();
    s.search('Вигад');
    vi.advanceTimersByTime(300);
    vi.useRealTimers();
    update();
    http
      .expectOne(`api/change-notices/registry?q=${encodeURIComponent('Вигад')}&state=received`)
      .flush(PAGE);
    s.go(1);
    update();
    expect(s.page()).toBe(2);
    http.match(() => true).forEach((r) => r.flush(PAGE));
  });

  it('«Створити таке саме» — нова чернетка по тому ж працівнику й одразу відкривається', async () => {
    const { s, http, update, fixture, navigate, toast } = renderPage<SentNoticesComponent, State>(
      SentNoticesComponent,
      {},
    );
    http.expectOne('api/change-notices/registry').flush(PAGE);
    await fixture.whenStable();
    update();
    const copy = s.noticeActions(PAGE.items[0]).find((a) => a.label === 'Створити таке саме');
    void copy?.run?.();
    // while it is being made, the other copies wait
    expect(s.noticeActions(PAGE.items[0])[0]).toMatchObject({
      disabled: true,
      hint: 'Створюється…',
    });
    const req = http.expectOne('api/change-notices/n1/copy');
    expect(req.request.method).toBe('POST');
    req.flush({ id: 'l2', notices: [] });
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/letters', 'l2']);
    expect(toast.success).toHaveBeenCalled();
  });

  it('лише перегляд — у меню лише текст повідомлення; внесений вручну лист — без меню', async () => {
    const { s, el, http, update, fixture } = renderPage<SentNoticesComponent, State>(
      SentNoticesComponent,
      {
        auth: { canEdit: () => false },
      },
    );
    http.expectOne('api/change-notices/registry').flush(PAGE);
    await fixture.whenStable();
    update();
    expect(s.noticeActions(PAGE.items[0]).map((a) => a.label)).toEqual([
      'Текст повідомлення .docx',
    ]);
    const external = { ...PAGE.items[0], letter: { ...PAGE.items[0].letter, external: true } };
    expect(s.noticeActions(external)).toEqual([]);
    expect(el.textContent).not.toContain('Створити таке саме');
  });

  it('текст повідомлення — через сервіс файлів (помилка сервера — у тості, не файлом)', async () => {
    const files = { busy: () => null, download: vi.fn(async () => undefined) };
    const { s, http, update, fixture } = renderPage<SentNoticesComponent, State>(
      SentNoticesComponent,
      { providers: [{ provide: FileDownloadService, useValue: files }] },
    );
    http.expectOne('api/change-notices/registry').flush(PAGE);
    await fixture.whenStable();
    update();
    s.noticeActions(PAGE.items[0])
      .find((a) => a.label === 'Текст повідомлення .docx')
      ?.run?.();
    expect(files.download).toHaveBeenCalledWith('api/change-notices/n1/docx', 'povidomlennia.docx');
  });
});
