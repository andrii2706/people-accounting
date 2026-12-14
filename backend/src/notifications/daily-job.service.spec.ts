import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import type { Organization } from '../organization/organization.entity.js';
import { DailyJobService } from './daily-job.service.js';
import type { NotificationsService } from './notifications.service.js';

// loadEnv() runs in the constructor: a minimal development configuration (no real secrets); fixed test keys
// keep the «ключі похідні від JWT_SECRET» warning out of the output
process.env['DATABASE_URL'] ??= 'postgres://test:test@localhost/test';
process.env['JWT_SECRET'] ??= 'test-only-secret-0123456789abcdef-0123';
process.env['DATA_ENCRYPTION_KEY'] ??= Buffer.alloc(32, 1).toString('base64');
process.env['BLIND_INDEX_KEY'] ??= Buffer.alloc(32, 2).toString('base64');

const LIST = `<h3><a href="/documents/10612026-62225">УКАЗ ПРЕЗИДЕНТА УКРАЇНИ №1061/2026</a></h3>
  <p>26 жовтня 2026 року</p><p>Про продовження строку проведення загальної мобілізації</p>`;
const DECREE = '<p>продовжити з 31 жовтня 2026 року строк проведення загальної мобілізації на 90 діб.</p>';

function service() {
  const saved: Partial<Organization>[] = [];
  const org = {
    id: 1,
    mobilizationUntil: null,
    mobilizationConfirmedUntil: null,
    mobilizationDecree: '',
    mobilizationEstimated: false,
  };
  const orgRepo = {
    findOneBy: async () => org,
    create: () => org,
    save: async (o: Partial<Organization>) => saved.push({ ...o }),
  } as unknown as Repository<Organization>;
  const notified: string[] = [];
  const notifications = {
    notifyUsers: async (subject: string) => notified.push(subject),
  } as unknown as NotificationsService;
  const job = new DailyJobService({} as never, orgRepo, notifications, {} as never, {} as never, {} as never);
  return { job, saved, notified };
}

const connectTimeout = () =>
  Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });

describe('строк мобілізації, коли zakon.rada.gov.ua недоступний', () => {
  // the site failures are simulated on purpose — their log lines are not test failures
  beforeAll(() => Logger.overrideLogger(false));
  afterAll(() => Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']));
  afterEach(() => vi.unstubAllGlobals());

  it('бере строк з указу на president.gov.ua', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('zakon.rada.gov.ua')) throw connectTimeout();
      if (url.includes('/documents/decrees')) return new Response(LIST);
      if (url.endsWith('/documents/10612026-62225')) return new Response(DECREE);
      return new Response('', { status: 404 });
    });
    const { job, saved, notified } = service();
    const result = await job.updateMobilization('2026-11-17');
    expect(result).toMatchObject({
      ok: true,
      until: '2027-01-29',
      decree: 'Указ Президента України № 1061/2026 від 26.10.2026',
      changed: true,
    });
    expect(saved.at(-1)).toMatchObject({
      mobilizationUntil: '2027-01-29',
      mobilizationSource: 'https://www.president.gov.ua/documents/10612026-62225',
    });
    expect(notified).toEqual(['Мобілізацію продовжено до 29.01.2027']);
  });

  it('обидва сайти недоступні — зрозуміла помилка, як раніше', async () => {
    vi.stubGlobal('fetch', async () => {
      throw connectTimeout();
    });
    const result = await service().job.updateMobilization('2026-11-17');
    expect(result).toMatchObject({ ok: false, until: null });
    expect(result.ok === false && result.message).toContain('UND_ERR_CONNECT_TIMEOUT');
  });
});

describe('нагадування про відомість ВТО (до 20.06 / 20.12)', () => {
  /** Two fictional legal entities; the second has sent its statement of the half-year. */
  function vtoJob(sentLetters: Record<string, unknown[]> = {}) {
    const log = new Set<string>();
    const mails: { subject: string; text: string; entityId: string | null }[] = [];
    const notifications = {
      notifyUsers: vi.fn(async (subject: string, text: string, entityId: string | null) => {
        mails.push({ subject, text, entityId });
        return 2;
      }),
      wasSent: vi.fn(async (kind: string, refId: string, refDate: string) => log.has(`${kind}|${refId}|${refDate}`)),
      markSent: vi.fn(async (kind: string, refs: { refId: string; refDate: string }[]) => {
        for (const r of refs) log.add(`${kind}|${r.refId}|${r.refDate}`);
      }),
    } as unknown as NotificationsService;
    const entities = [
      { id: 'le1', fullName: 'ТОВ «Вигадана компанія»', shortName: 'Вигадана' },
      { id: 'le2', fullName: 'ТОВ «Друга вигадана»', shortName: '' },
    ];
    const legalEntities = { all: async () => entities };
    const letters = {
      find: vi.fn(async ({ where }: { where: { legalEntityId: string } }) => sentLetters[where.legalEntityId] ?? []),
    };
    const job = new DailyJobService(
      {} as never,
      {} as never,
      notifications,
      legalEntities as never,
      {} as never,
      {} as never,
      undefined,
      letters as never,
    );
    return { job, mails, letters };
  }

  const SENT_H1 = {
    id: 'l1',
    number: 'ВО-1',
    date: '2026-06-05',
    status: 'SENT',
    params: { reportDate: '2026-06-01' },
  };

  it('поза вікном (до 1-го і після 20-го) — нічого', async () => {
    const { job, mails } = vtoJob();
    expect(await job.vtoReminders('2026-05-31')).toBe(0);
    expect(await job.vtoReminders('2026-06-21')).toBe(0);
    expect(mails).toEqual([]);
  });

  it('1 червня — кожній юрособі без надісланої відомості, раз; за 5 днів — ще раз; без персональних даних', async () => {
    const { job, mails } = vtoJob({ le2: [SENT_H1] });
    expect(await job.vtoReminders('2026-06-01')).toBe(1);
    expect(await job.vtoReminders('2026-06-02')).toBe(0);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      entityId: 'le1',
      subject: 'Вигадана: Відомість ВТО до 20.06.2026 ще не надіслано',
    });
    // 20.06.2026 is a Saturday — the Friday is advised
    expect(mails[0].text).toContain('радимо подати до 19.06.2026');
    expect(mails[0].text).toContain('http://localhost:8400/oblik/reports/vto');
    expect(await job.vtoReminders('2026-06-15')).toBe(1);
    expect(await job.vtoReminders('2026-06-20')).toBe(0);
    expect(mails).toHaveLength(2);
  });

  it('відомість першого півріччя не звільняє від грудневої', async () => {
    const { job, mails } = vtoJob({ le1: [SENT_H1], le2: [SENT_H1] });
    expect(await job.vtoReminders('2026-12-01')).toBe(2);
    expect(mails.map((m) => m.subject)).toEqual([
      'Вигадана: Відомість ВТО до 20.12.2026 ще не надіслано',
      'ТОВ «Друга вигадана»: Відомість ВТО до 20.12.2026 ще не надіслано',
    ]);
  });
});

describe('нагадування про повідомлення ТЦК щодо відчуження транспорту (п. 15, 7 днів)', () => {
  /** Two fictional legal entities with vehicles taken off the books. */
  function disposalJob(vehicles: unknown[], sent: unknown[] = []) {
    const log = new Set<string>();
    const mails: { subject: string; text: string; entityId: string | null }[] = [];
    const notifications = {
      notifyUsers: vi.fn(async (subject: string, text: string, entityId: string | null) => {
        mails.push({ subject, text, entityId });
        return 2;
      }),
      wasSent: vi.fn(async (kind: string, refId: string, refDate: string) => log.has(`${kind}|${refId}|${refDate}`)),
      markSent: vi.fn(async (kind: string, refs: { refId: string; refDate: string }[]) => {
        for (const r of refs) log.add(`${kind}|${r.refId}|${r.refDate}`);
      }),
    } as unknown as NotificationsService;
    const entities = [
      { id: 'le1', fullName: 'ТОВ «Вигадана компанія»', shortName: 'Вигадана' },
      { id: 'le2', fullName: 'ТОВ «Друга вигадана»', shortName: '' },
    ];
    const job = new DailyJobService(
      {} as never,
      {} as never,
      notifications,
      { all: async () => entities } as never,
      {} as never,
      {} as never,
      undefined,
      { find: vi.fn(async () => sent) } as never,
      undefined,
      { find: vi.fn(async () => vehicles) } as never,
    );
    return { job, mails };
  }

  const truck = (id: string, legalEntityId: string, disposedAt: string) => ({
    id,
    legalEntityId,
    type: 'Вантажний автомобіль',
    brand: 'Уявна-100',
    plateNumber: `ВС000${id}АА`,
    disposedAt,
  });

  it('лист на юрособу, кожен транспорт — раз; без номерів і ПІБ; надіслане повідомлення закриває', async () => {
    const vehicles = [
      truck('1', 'le1', '2026-12-10'),
      truck('2', 'le1', '2026-12-01'),
      truck('3', 'le2', '2026-12-12'),
    ];
    const sent = [
      {
        id: 'l1',
        number: 'ВО-1',
        date: '2026-12-13',
        status: 'SENT',
        params: { vtoDisposalRefs: [{ vehicleId: '3', disposedAt: '2026-12-12' }] },
      },
    ];
    const { job, mails } = disposalJob(vehicles, sent);
    expect(await job.vtoDisposalReminders('2026-12-14')).toBe(2);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      entityId: 'le1',
      subject: 'Вигадана: Повідомте ТЦК про відчуження транспорту: 2 од.',
    });
    expect(mails[0].text).toContain('п. 15 Положення про військово-транспортний обов’язок');
    expect(mails[0].text).toContain('7-денний');
    expect(mails[0].text).toContain('строк уже минув для 1 од.');
    expect(mails[0].text).toContain('/vto/vehicles?entity=le1');
    expect(mails[0].text).not.toContain('ВС000');
    // the next day — nothing new
    expect(await job.vtoDisposalReminders('2026-12-15')).toBe(0);
    expect(mails).toHaveLength(1);
  });

  it('у строк — найближча дата', async () => {
    const { job, mails } = disposalJob([truck('1', 'le2', '2026-12-10')]);
    expect(await job.vtoDisposalReminders('2026-12-11')).toBe(1);
    expect(mails[0].subject).toBe('ТОВ «Друга вигадана»: Повідомте ТЦК про відчуження транспорту: 1 од.');
    expect(mails[0].text).toContain('найближчий строк — до 17.12.2026');
  });
});
