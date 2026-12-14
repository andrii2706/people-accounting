import type { WritableSignal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import type {
  HrBatchView,
  HrFetchDecision,
  HrFetchRequestView,
  HrSyncPageData,
} from '../../../shared/interfaces/hr-sync.interface';
import { HrSyncService } from '../../../shared/services/hr-sync.service';
import { renderPage, submitEvent } from '../../../testing/page.testing';
import { HrSyncComponent } from './hr-sync.component';

const SETTINGS = {
  configured: true,
  system: 'ZUP',
  mode: 'PUSH',
  fetchedAt: null,
  fetchState: 'FREE',
  approvalExpiresAt: null,
  pushWindowUntil: null,
  odataUrl: '',
  odataUser: '',
  hasOdataPassword: false,
  organizationCode: '',
  autoApply: true,
  militaryPolicy: 'FILL_EMPTY',
  importDismissed: false,
  tokenPrefix: '',
  tokenIssuedAt: null,
  tokenExpiresAt: null,
  pushAllowedIps: '',
  lastRunAt: null,
  lastStatus: null,
  lastMessage: '',
  pushUrl: '/api/integrations/1c/employees',
  allowPrivateHosts: false,
};
const LOCKED = { fetchedAt: '2026-12-01T10:00:00Z', fetchState: 'LOCKED' };

/** A request of a fictional responsible person waiting for the director. */
const REQUEST: HrFetchRequestView = {
  id: 'r1',
  status: 'PENDING',
  reason: 'Прийняли новий підрозділ',
  requestedById: 'u-hr',
  requestedBy: 'Ольга ОБЛІКОВА',
  requestedAt: '2026-12-05T09:00:00Z',
  decidedBy: '',
  decidedAt: null,
  decisionComment: '',
  expiresAt: null,
  usedAt: null,
  canDecide: false,
};

const DATA = (over: Record<string, unknown> = {}, requests: HrFetchRequestView[] = []) =>
  ({
    entityId: 'le1',
    entityName: 'Вигадана компанія',
    edrpou: '12345678',
    settings: { ...SETTINGS, ...over },
    history: [],
    requests,
  }) as unknown as HrSyncPageData;

/** A delivery from 1C about fictional people. */
const BATCH = {
  id: 'b1',
  status: 'PENDING',
  message: 'Чекає на перегляд',
  items: [
    { action: 'UPDATE', fullName: 'Вигаданий Петро', messages: [] },
    { action: 'CREATE', fullName: 'Тестова Олена', messages: [] },
    { action: 'UNCHANGED', fullName: 'Бойко Іван', messages: [] },
  ],
} as unknown as HrBatchView;

type State = {
  model: WritableSignal<Record<string, unknown>>;
  done: () => boolean;
  canFetch: () => boolean;
  tokenEndsSoon: () => boolean;
  setMode: (m: string) => void;
  setSystem: (v: string) => void;
  setPolicy: (v: string) => void;
  save: (e: Event) => Promise<void>;
  requestModel: WritableSignal<{ reason: string }>;
  request: (e: Event) => Promise<void>;
  confirmSelf: WritableSignal<boolean>;
  confirmOwn: () => Promise<void>;
  requestActions: (r: HrFetchRequestView) => { label: string; run?: () => unknown }[];
  decision: () => HrFetchDecision | null;
  decisionModel: WritableSignal<{ comment: string }>;
  decide: () => Promise<void>;
  toDecide: () => HrFetchRequestView[];
  tokenDays: WritableSignal<string>;
  issueToken: () => Promise<void>;
  issuedToken: () => string;
  revokeToken: () => Promise<void>;
  confirmRevoke: () => boolean;
  check: () => Promise<void>;
  checkResult: () => unknown;
  pull: () => Promise<void>;
  open: (id: string) => Promise<void>;
  batch: () => HrBatchView | null;
  batchItems: () => { action: string }[];
  batchActions: () => { action: string; count: number }[];
  actionFilter: WritableSignal<string>;
  apply: () => Promise<void>;
  discard: () => Promise<void>;
  remove: () => Promise<void>;
  confirmRemove: () => boolean;
  copy: (t: string, w: string) => Promise<void>;
};

function render(
  over: Record<string, unknown> = {},
  auth: Record<string, unknown> = {},
  requests: HrFetchRequestView[] = [],
  confirm = true,
) {
  const service = {
    save: vi.fn(async () => ({})),
    requestFetch: vi.fn(async (_id: string, body: { confirmed?: boolean }) => ({
      ...REQUEST,
      status: body.confirmed ? 'APPROVED' : 'PENDING',
    })),
    decideFetch: vi.fn(async () => ({ ...REQUEST, status: 'APPROVED' })),
    issueToken: vi.fn(async () => ({ token: 'mr1c_0000_secret' })),
    revokeToken: vi.fn(async () => ({})),
    check: vi.fn(async () => ({ ok: true, message: 'З’єднання є' })),
    pull: vi.fn(async () => ({ ...BATCH, message: 'Отримано' })),
    batch: vi.fn(async () => BATCH),
    apply: vi.fn(async () => ({ ...BATCH, status: 'APPLIED', message: 'Застосовано' })),
    discard: vi.fn(async () => ({ ...BATCH, status: 'DISCARDED' })),
    remove: vi.fn(async () => undefined),
  };
  const page = renderPage<HrSyncComponent, State>(HrSyncComponent, {
    inputs: { data: DATA(over, requests) },
    providers: [{ provide: HrSyncService, useValue: service }],
    auth,
    confirm,
  });
  return { ...page, service };
}

describe('HrSyncComponent — інтеграція з 1С', () => {
  it('спосіб, система, політика; збереження з підказкою «видайте ключ»; жодної частоти чи розкладу', async () => {
    const { s, service, toast, el } = render();
    s.setMode('ODATA');
    s.setSystem('BAS');
    s.setPolicy('OVERWRITE');
    expect(s.model()).toMatchObject({ mode: 'ODATA', system: 'BAS', militaryPolicy: 'OVERWRITE' });
    for (const gone of ['frequency', 'scheduleEnabled', 'scheduleHour']) {
      expect(s.model()).not.toHaveProperty(gone);
    }
    for (const gone of [
      'Постійно',
      'Як часто',
      'Читати щодня',
      'Отримати зараз',
      'Отримати ще раз',
    ]) {
      expect(el.textContent).not.toContain(gone);
    }
    s.setMode('PUSH');
    s.model.update((m) => ({ ...m, pushAllowedIps: ' 10.0.0.1 ' }));
    await s.save(submitEvent());
    expect(service.save).toHaveBeenCalledWith(
      'le1',
      expect.objectContaining({ pushAllowedIps: '10.0.0.1' }),
    );
    expect(toast.success).toHaveBeenCalledWith('Збережено — тепер видайте ключ для 1С');
  });

  it('OData без адреси й користувача — не зберігає; з ними — «перевірте з’єднання»', async () => {
    const { s, service, toast } = render();
    s.setMode('ODATA');
    await s.save(submitEvent());
    expect(service.save).not.toHaveBeenCalled();
    s.model.update((m) => ({
      ...m,
      odataUrl: 'https://1c.example.com/base',
      odataUser: 'u',
      odataPassword: 'p',
    }));
    await s.save(submitEvent());
    expect(toast.success).toHaveBeenCalledWith('Збережено — перевірте з’єднання');
  });

  it('кадровик бачить, але не змінює спосіб', () => {
    const { s } = render({}, { isEntityManager: () => false });
    s.setMode('ODATA');
    expect(s.model()['mode']).toBe('PUSH');
  });

  it('ключ: видати (показано раз), відкликати з підтвердженням; скоро закінчиться', async () => {
    const { s, service } = render({
      tokenPrefix: 'mr1c_0000',
      tokenExpiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    });
    expect(s.tokenEndsSoon()).toBe(true);
    s.tokenDays.set('30');
    await s.issueToken();
    expect(service.issueToken).toHaveBeenCalledWith('le1', 30);
    expect(s.issuedToken()).toBe('mr1c_0000_secret');
    await s.revokeToken();
    expect(s.confirmRevoke()).toBe(true);
    expect(service.revokeToken).not.toHaveBeenCalled();
    await s.revokeToken();
    expect(service.revokeToken).toHaveBeenCalled();
    expect(s.issuedToken()).toBe('');
  });

  it('перше отримання: стан «ще не отримували», кнопка «Отримати» з підтвердженням', async () => {
    const { s, service, el, confirm } = render({ mode: 'ODATA' });
    expect(s.done()).toBe(false);
    expect(el.querySelector('[data-state="FREE"]')?.textContent).toContain('ще не отримували');
    expect(el.textContent).toContain('Повторне отримання — лише з погодження директора');
    expect(el.querySelector('textarea')).toBeNull();
    await s.pull();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Отримати дані' }),
    );
    expect(service.pull).toHaveBeenCalledWith('le1');
  });

  it('«Отримати» без підтвердження в діалозі — нічого не читає', async () => {
    const refused = render({ mode: 'ODATA' }, {}, [], false);
    await refused.s.pull();
    expect(refused.service.pull).not.toHaveBeenCalled();
  });

  it('заблоковано: банер з датою, форма запиту з обов’язковою причиною; кнопки «Отримати» немає', async () => {
    const { s, service, toast, el } = render(
      { mode: 'ODATA', ...LOCKED },
      { isDirector: () => false },
    );
    expect(s.done()).toBe(true);
    expect(s.canFetch()).toBe(false);
    expect(el.querySelector('[data-state="LOCKED"]')?.textContent).toContain(
      'Дані з 1С отримано 01.12.2026. Повторне отримання — лише з погодження директора',
    );
    const buttons = [...el.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(buttons).toContain('Запросити повторне отримання');
    expect(buttons).not.toContain('Отримати');

    await s.request(submitEvent());
    expect(service.requestFetch).not.toHaveBeenCalled();
    s.requestModel.set({ reason: 'я'.repeat(301) });
    await s.request(submitEvent());
    expect(service.requestFetch).not.toHaveBeenCalled();
    s.requestModel.set({ reason: '  Прийняли новий підрозділ  ' });
    await s.request(submitEvent());
    expect(service.requestFetch).toHaveBeenCalledWith('le1', {
      reason: 'Прийняли новий підрозділ',
    });
    expect(toast.success).toHaveBeenCalledWith(
      'Запит надіслано директору — отримаєте дані після його погодження',
    );
    expect(s.requestModel().reason).toBe('');
    expect(service.pull).not.toHaveBeenCalled();
  });

  it('директор: «Отримати повторно» — лише після явного підтвердження в діалозі; записується як погоджений запит', async () => {
    const { s, service, update, el } = render(
      { mode: 'ODATA', ...LOCKED },
      { isDirector: () => true },
    );
    s.requestModel.set({ reason: 'Оновили штатний розпис' });
    await s.request(submitEvent());
    expect(s.confirmSelf()).toBe(true);
    expect(service.requestFetch).not.toHaveBeenCalled();
    update();
    expect(el.textContent).toContain('погоджений вами запит');
    await s.confirmOwn();
    expect(service.requestFetch).toHaveBeenCalledWith('le1', {
      reason: 'Оновили штатний розпис',
      confirmed: true,
    });
    expect(s.confirmSelf()).toBe(false);
    // OData: the data are read at once, without a second question
    expect(service.pull).toHaveBeenCalledWith('le1');
  });

  it('директор, надсилання з 1С: підтвердження лише погоджує — читати нема чого', async () => {
    const { s, service } = render({ mode: 'PUSH', ...LOCKED }, { isDirector: () => true });
    s.requestModel.set({ reason: 'Оновили штатний розпис' });
    await s.request(submitEvent());
    await s.confirmOwn();
    expect(service.requestFetch).toHaveBeenCalled();
    expect(service.pull).not.toHaveBeenCalled();
  });

  it('запит очікує: форми немає; директор бачить запит і погоджує або відхиляє через меню рядка', async () => {
    const pending = { ...REQUEST, canDecide: true };
    const { s, service, toast, el, update } = render(
      { mode: 'ODATA', ...LOCKED, fetchState: 'REQUESTED' },
      { isDirector: () => true },
      [pending],
    );
    expect(el.querySelector('textarea')).toBeNull();
    expect(el.textContent).toContain('очікує рішення директора');
    expect(el.textContent).toContain('Очікує вашого рішення: 1');
    expect(el.textContent).toContain('Прийняли новий підрозділ');
    expect(el.querySelector('ui-menu')).not.toBeNull();
    expect(s.toDecide()).toHaveLength(1);

    const [approve, reject] = s.requestActions(pending);
    expect([approve.label, reject.label]).toEqual(['Погодити', 'Відхилити']);
    approve.run?.();
    expect(s.decision()).toMatchObject({ action: 'approve' });
    update();
    expect(el.textContent).toContain('рівно одне отримання');
    s.decisionModel.set({ comment: ' Гаразд ' });
    await s.decide();
    expect(service.decideFetch).toHaveBeenCalledWith('le1', 'r1', 'approve', 'Гаразд');
    expect(toast.success).toHaveBeenCalledWith('Погоджено: одне отримання протягом 7 днів');
    expect(s.decision()).toBeNull();

    reject.run?.();
    await s.decide();
    expect(service.decideFetch).toHaveBeenLastCalledWith('le1', 'r1', 'reject', '');
    await s.decide();
    expect(service.decideFetch).toHaveBeenCalledTimes(2);
  });

  it('відповідальний за облік бачить історію запитів, але рішень не приймає', () => {
    const { el } = render({ mode: 'ODATA', ...LOCKED }, { isDirector: () => false }, [
      {
        ...REQUEST,
        status: 'REJECTED',
        decidedBy: 'Іван ДИРЕКТОРСЬКИЙ',
        decidedAt: '2026-12-06T09:00:00Z',
        decisionComment: 'Не зараз',
      },
      { ...REQUEST, id: 'r0', status: 'USED', usedAt: '2026-12-02T09:00:00Z' },
      { ...REQUEST, id: 'r00', status: 'EXPIRED' },
    ]);
    expect(el.querySelector('ui-menu')).toBeNull();
    for (const text of ['Відхилено', '«Не зараз»', 'Використано', 'Строк погодження минув']) {
      expect(el.textContent).toContain(text);
    }
  });

  it('погоджено: банер зі строком і «Отримати за погодженням»; відмова сервера HR_FETCH_LOCKED оновлює стан', async () => {
    const { s, service, el, toast, confirm } = render({
      mode: 'ODATA',
      ...LOCKED,
      fetchState: 'APPROVED',
      approvalExpiresAt: '2026-12-12T10:00:00Z',
    });
    expect(s.canFetch()).toBe(true);
    expect(el.querySelector('[data-state="APPROVED"]')?.textContent).toContain('до 12.12.2026');
    expect([...el.querySelectorAll('button')].map((b) => b.textContent?.trim())).toContain(
      'Отримати за погодженням',
    );
    service.pull.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 409,
        error: { code: 'HR_FETCH_LOCKED', message: 'Дані з 1С уже отримано 01.12.2026' },
      }),
    );
    await s.pull();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Отримати дані з 1С за погодженням?' }),
    );
    expect(toast.error).toHaveBeenCalledWith('Дані з 1С уже отримано 01.12.2026');
  });

  it('помилки запиту й рішення — повідомлення, діалог лишається', async () => {
    const { s, service, toast } = render(
      { mode: 'ODATA', ...LOCKED },
      { isDirector: () => false },
      [{ ...REQUEST, canDecide: true }],
    );
    service.requestFetch.mockRejectedValueOnce(new Error('x'));
    s.requestModel.set({ reason: 'Причина' });
    await s.request(submitEvent());
    service.decideFetch.mockRejectedValueOnce(new Error('x'));
    s.requestActions(REQUEST)[1].run?.();
    await s.decide();
    expect(s.decision()).not.toBeNull();
    expect(toast.error).toHaveBeenCalledTimes(2);
  });

  it('перевірити з’єднання й отримати; помилки — повідомлення', async () => {
    const { s, service, toast } = render({ mode: 'ODATA' });
    await s.check();
    expect(toast.success).toHaveBeenCalledWith('З’єднання є');
    service.check.mockResolvedValueOnce({ ok: false, message: 'Невірний пароль' });
    await s.check();
    expect(toast.error).toHaveBeenCalledWith('Невірний пароль');
    service.check.mockRejectedValueOnce(new Error('offline'));
    await s.check();
    await s.pull();
    expect(s.batch()?.id).toBe('b1');
    service.pull.mockRejectedValueOnce(new Error('offline'));
    await s.pull();
    expect(toast.error).toHaveBeenCalledTimes(3);
  });

  it('таблиця отримання: короткий заголовок «Зміни» з повним текстом у підказці', async () => {
    const { s, service, el, update } = render();
    service.batch.mockResolvedValueOnce({
      ...BATCH,
      receivedAt: '2026-11-28T10:00:00Z',
      appliedAt: null,
      appliedBy: '',
      counts: { create: 1, update: 1, dismiss: 0 },
      items: BATCH.items.map((i, n) => ({ ...i, key: `k${n}`, changes: [] })),
    } as unknown as HrBatchView);
    await s.open('b1');
    update();
    const changes = [...el.querySelectorAll('thead th')].find(
      (th) => th.textContent?.trim() === 'Зміни',
    );
    expect(changes?.getAttribute('title')).toBe('Що зміниться');
  });

  it('отримання: відкрити / закрити, фільтр дій, застосувати, відхилити', async () => {
    const { s, service, toast } = render();
    await s.open('b1');
    expect(s.batchActions().map((a) => a.action)).toEqual(
      expect.arrayContaining(['CREATE', 'UPDATE', 'UNCHANGED']),
    );
    s.actionFilter.set('CREATE');
    expect(s.batchItems()).toHaveLength(1);
    await s.apply();
    expect(toast.success).toHaveBeenCalledWith('Застосовано');
    service.apply.mockResolvedValueOnce({ ...BATCH, status: 'PARTIAL', message: 'Частково' });
    await s.apply();
    expect(toast.error).toHaveBeenCalledWith('Частково');
    await s.discard();
    expect(s.batch()?.status).toBe('DISCARDED');
    await s.open('b1');
    expect(s.batch()).toBeNull();
    await s.apply();
    expect(service.apply).toHaveBeenCalledTimes(2);
  });

  it('вимкнути інтеграцію — з підтвердженням; копіювати ключ', async () => {
    const { s, service, toast } = render();
    await s.remove();
    expect(s.confirmRemove()).toBe(true);
    await s.remove();
    expect(service.remove).toHaveBeenCalledWith('le1');
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } });
    await s.copy('mr1c_x', 'Ключ');
    expect(toast.success).toHaveBeenCalledWith('Ключ скопійовано');
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) },
    });
    await s.copy('mr1c_x', 'Ключ');
    expect(toast.error).toHaveBeenCalledWith('Не вдалося скопіювати — виділіть і скопіюйте вручну');
  });

  it('помилки сервера при ключі, відкликанні, відкритті, відхиленні, вимкненні', async () => {
    const { s, service, toast } = render();
    service.issueToken.mockRejectedValueOnce(new Error('x'));
    await s.issueToken();
    service.batch.mockRejectedValueOnce(new Error('x'));
    await s.open('b9');
    await s.open('b1');
    service.discard.mockRejectedValueOnce(new Error('x'));
    await s.discard();
    service.apply.mockRejectedValueOnce(new Error('x'));
    await s.apply();
    await s.revokeToken();
    service.revokeToken.mockRejectedValueOnce(new Error('x'));
    await s.revokeToken();
    await s.remove();
    service.remove.mockRejectedValueOnce(new Error('x'));
    await s.remove();
    expect(toast.error).toHaveBeenCalledTimes(6);
  });
});
