import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { passwordExpiresAt } from '../common/utils/password-policy.utils.js';
import { addDays, formatUa, todayIso } from '../common/utils/dates.utils.js';
import { loadEnv } from '../config/env.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { Organization } from '../organization/organization.entity.js';
import { htmlToText, parseMobilizationTerm } from './utils/decree-parser.utils.js';
import {
  decreeLabel,
  decreeListUrl,
  decreeSearchWindow,
  isMobilizationExtension,
  parseDecreeList,
} from './utils/president-decrees.utils.js';
import { applyMobilizationCheck } from './utils/mobilization-term.utils.js';
import type { MobilizationTerm } from '../shared/interfaces/document.interface.js';
import { NotificationsService } from './notifications.service.js';
import type { ErrorWithCause, IsoDate } from '../shared/interfaces/common.interface.js';
import type { DueDeferral } from '../shared/interfaces/employee.interface.js';
import {
  DECREE_FETCH_TIMEOUT_MS,
  DECREE_LIST_MAX_PAGES,
  DECREE_USER_AGENT,
  MOBILIZATION_ESTIMATED_NOTE,
  MOBILIZATION_EXTENSION_DAYS,
  MOBILIZATION_REMIND_DAYS,
} from './notifications.constants.js';
import { NIL_UUID } from '../common/constants/common.constants.js';
import { PASSWORD_REMINDER_LINK_HOURS, REMIND_DAYS_BEFORE } from './notifications.constants.js';
import { employeeFullName } from '../employees/utils/employee-text.utils.js';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service.js';
import { groupByEntity } from './utils/group-by-entity.utils.js';
import { QuotaWatchService } from './quota-watch.service.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { vtoReminderDue, vtoSentIn } from '../vto/utils/vto-deadline.utils.js';
import { VTO_REMINDER_KIND } from '../vto/vto.constants.js';
import { VtoVehicle } from '../vto/entities/vto-vehicle.entity.js';
import { pendingDisposals } from '../vto/utils/vto-disposal.utils.js';
import type { VtoPendingDisposal } from '../shared/interfaces/vto.interface.js';
import { VTO_DISPOSAL_NOTICE_DAYS, VTO_DISPOSAL_REMINDER_KIND } from '../vto/vto.constants.js';
import { RetentionService } from '../retention/retention.service.js';

/**
 * Runs once a day (Cloud Scheduler → Cloud Run Job «military-registry-daily»):
 *  1) reads the term of general mobilization from the presidential decrees;
 *  2) e-mails a reminder 5 days before a deferral ends (incl. «до завершення мобілізації»);
 *  3) the same for reservations;
 *  4) recalculates the reservation quota of every legal entity (+ the e-mail before its decision ends);
 *  5) from 1 June / 1 December and 5 days before the 20th — the statement of the military transport duty (ВТО)
 *     not yet sent for the half-year;
 *  6) when RETENTION_DISMISSED_YEARS is set — anonymises the cards past the retention term (RetentionService).
 * Every reminder is sent once (notification_log).
 */
@Injectable()
export class DailyJobService {
  private readonly logger = new Logger(DailyJobService.name);
  private readonly env = loadEnv();

  constructor(
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectRepository(Organization) private readonly orgRepo: Repository<Organization>,
    private readonly notifications: NotificationsService,
    private readonly legalEntities: LegalEntitiesService,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly usersService: UsersService,
    @Optional() private readonly quota?: QuotaWatchService,
    @Optional() @InjectRepository(OutgoingLetter) private readonly letters?: Repository<OutgoingLetter>,
    @Optional() private readonly retention?: RetentionService,
    @Optional() @InjectRepository(VtoVehicle) private readonly vtoVehicles?: Repository<VtoVehicle>,
  ) {}

  async run(today: IsoDate = todayIso()) {
    const mobilization = await this.updateMobilization(today);
    const org = await this.org();
    return {
      mobilization,
      mobilizationEnding: await this.mobilizationEndingReminder(org, today),
      deferrals: await this.deferralReminders(org, today),
      reservations: await this.reservationReminders(today),
      passwords: await this.passwordReminders(),
      quota: (await this.quota?.daily(today)) ?? null,
      vto: await this.vtoReminders(today),
      vtoDisposal: await this.vtoDisposalReminders(today),
      retention: (await this.retention?.run(today)) ?? null,
    };
  }

  private async org() {
    return (await this.orgRepo.findOneBy({ id: 1 })) ?? this.orgRepo.create({ id: 1 });
  }

  /**
   * Reads the latest extension of general mobilization; a newer term is saved and announced. When the term has
   * passed and no new decree is known (or the site is down), it is extended by 90 days, marked «очікується указ».
   */
  async updateMobilization(today: IsoDate = todayIso()) {
    const org = await this.org();
    let source = this.env.decreeSourceUrl;
    let term: MobilizationTerm | null = null;
    let failure: string | null = null;
    try {
      term = parseMobilizationTerm(htmlToText(await this.fetchHtml(source)));
      org.mobilizationCheckedAt = new Date();
      if (!term) {
        this.logger.warn(`No mobilization term found in ${source}`);
        failure = 'Строк мобілізації в тексті не знайдено';
      }
    } catch (err) {
      this.logger.error(`Decree check failed (${source})`, err as Error);
      failure = `Не вдалося перевірити укази: ${this.reason(err)}. Вкажіть строк вручну або спробуйте пізніше.`;
    }

    // zakon.rada.gov.ua is not always reachable from the cloud — then the list of decrees on president.gov.ua
    if (!term && this.env.decreeFallbackUrl) {
      try {
        const found = await this.termFromPresident(org.mobilizationUntil, today);
        if (found) {
          term = found.term;
          source = found.source;
          failure = null;
          org.mobilizationCheckedAt = new Date();
          this.logger.log(`Mobilization term taken from ${source}`);
        }
      } catch (err) {
        this.logger.error(`Decree check failed (${this.env.decreeFallbackUrl})`, err as Error);
      }
    }

    const { state, event } = applyMobilizationCheck(
      {
        until: org.mobilizationUntil,
        confirmedUntil: org.mobilizationConfirmedUntil,
        decree: org.mobilizationDecree,
        estimated: org.mobilizationEstimated,
      },
      term,
      today,
    );
    org.mobilizationUntil = state.until;
    org.mobilizationConfirmedUntil = state.confirmedUntil;
    org.mobilizationDecree = state.decree;
    org.mobilizationEstimated = state.estimated;
    if (event === 'decree' || event === 'confirmed') org.mobilizationSource = source;
    await this.orgRepo.save(org);

    if (event && state.until) {
      const until = formatUa(state.until);
      if (event === 'estimated') {
        await this.notifications.notifyUsers(
          `Мобілізацію продовжено до ${until} (очікується указ)`,
          `Строк загальної мобілізації минув, а нового указу ще не знайдено. Як і кожне продовження досі, строк ` +
            `подовжено на ${MOBILIZATION_EXTENSION_DAYS} діб — до ${until}, з позначкою «${MOBILIZATION_ESTIMATED_NOTE}».\n` +
            'Коли указ з’явиться, дату буде уточнено автоматично. Відстрочки «до завершення мобілізації» діють до цієї дати.',
        );
      } else {
        await this.notifications.notifyUsers(
          event === 'confirmed'
            ? `Указ підтвердив строк мобілізації до ${until}`
            : `Мобілізацію продовжено до ${until}`,
          `Строк проведення загальної мобілізації продовжено${term ? ` з ${formatUa(term.from)} на ${term.days} діб` : ''} — до ${until}` +
            `${state.decree ? ` (${state.decree})` : ''}.\n` +
            'Відстрочки «до завершення мобілізації» діють до цієї дати.',
        );
      }
    }
    const changed = event !== null;
    if (failure) return { ok: false, message: failure, until: state.until, estimated: state.estimated, changed };
    return { ok: true, until: state.until, decree: state.decree, estimated: state.estimated, changed };
  }

  /**
   * The newest decree «Про продовження строку проведення загальної мобілізації» in the list on president.gov.ua
   * (newest first, filtered by dates) → its text → the term. Null — no such decree in the window.
   */
  private async termFromPresident(
    until: IsoDate | null,
    today: IsoDate,
  ): Promise<{ term: MobilizationTerm; source: string } | null> {
    const base = this.env.decreeFallbackUrl;
    const window = decreeSearchWindow(until, today);
    for (let page = 1; page <= DECREE_LIST_MAX_PAGES; page++) {
      const items = parseDecreeList(await this.fetchHtml(decreeListUrl(base, window.from, window.to, page)), base);
      if (!items.length) return null;
      const decree = items.find(isMobilizationExtension);
      if (!decree) continue;
      const parsed = parseMobilizationTerm(htmlToText(await this.fetchHtml(decree.url)));
      if (!parsed) {
        this.logger.warn(`No mobilization term found in ${decree.url}`);
        return null;
      }
      return { term: { ...parsed, decree: parsed.decree || decreeLabel(decree) }, source: decree.url };
    }
    return null;
  }

  private async fetchHtml(url: string): Promise<string> {
    const res = await fetch(url, {
      headers: { 'User-Agent': DECREE_USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(DECREE_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  /** A fetch error in plain words: «сайт не відповідає» / «сайт недоступний (UND_ERR_CONNECT_TIMEOUT)». */
  private reason(err: unknown): string {
    const cause = (err as ErrorWithCause).cause?.code;
    if (err instanceof Error && err.name === 'TimeoutError') return 'сайт не відповідає';
    return cause ? `сайт недоступний (${cause})` : (err as Error).message;
  }

  /** If the term is about to end and no new decree has been found — remind to check it. */
  private async mobilizationEndingReminder(org: Organization, today: IsoDate) {
    const until = org.mobilizationUntil;
    if (!until || until < today || until > addDays(today, MOBILIZATION_REMIND_DAYS)) return 0;
    if (await this.notifications.wasSent('MOBILIZATION_ENDING', NIL_UUID, until)) return 0;
    const sent = await this.notifications.notifyUsers(
      `Строк мобілізації спливає ${formatUa(until)}`,
      `За останнім відомим указом загальна мобілізація триває до ${formatUa(until)}. Новий указ про продовження поки не знайдено — ` +
        'система перевіряє щодня. Після продовження строки відстрочок «до завершення мобілізації» оновляться автоматично.',
    );
    await this.notifications.markSent('MOBILIZATION_ENDING', [{ refId: NIL_UUID, refDate: until }], sent);
    return sent;
  }

  /** Deferrals that end in ≤ 5 days — one digest letter, each person once per end date. */
  private async deferralReminders(org: Organization, today: IsoDate) {
    const limit = addDays(today, REMIND_DAYS_BEFORE);
    const due: DueDeferral[] = [];
    for (const e of await this.activeEmployees(today)) {
      const end = e.deferralUntilMobilizationEnd ? org.mobilizationUntil : e.deferralUntil;
      if (!end || end < today || end > limit) continue;
      if (await this.notifications.wasSent('DEFERRAL_ENDING', e.id, end)) continue;
      due.push({ e, end });
    }
    // one digest per legal entity: its users and its extra addresses
    for (const [entityId, items] of groupByEntity(due, ({ e }) => e.legalEntityId)) {
      const lines = items.map(
        ({ e, end }) =>
          `• ${employeeFullName(e)} — відстрочка до ${formatUa(end)}${e.deferralUntilMobilizationEnd ? ' (до завершення мобілізації)' : ''}` +
          `${e.deferralMobilizationBasis || e.deferralConscriptionBasis ? `, підстава: ${e.deferralMobilizationBasis || e.deferralConscriptionBasis}` : ''}\n  ${this.env.appUrl}/employees/${e.id}`,
      );
      const sent = await this.notifications.notifyUsers(
        `${await this.prefix(entityId)}Закінчується відстрочка: ${items.length} працівн.`,
        `Через ${REMIND_DAYS_BEFORE} днів або раніше закінчується відстрочка:\n\n${lines.join('\n')}\n\n` +
          'Перевірте, чи продовжено відстрочку (Резерв+ / ТЦК), і оновіть дані в картці працівника.',
        entityId,
      );
      await this.notifications.markSent(
        'DEFERRAL_ENDING',
        items.map(({ e, end }) => ({ refId: e.id, refDate: end })),
        sent,
      );
    }
    return due.length;
  }

  private async reservationReminders(today: IsoDate) {
    const limit = addDays(today, REMIND_DAYS_BEFORE);
    const due: Employee[] = [];
    for (const e of await this.activeEmployees(today)) {
      if (!e.reserved || !e.reservationUntil || e.reservationUntil < today || e.reservationUntil > limit) continue;
      if (await this.notifications.wasSent('RESERVATION_ENDING', e.id, e.reservationUntil)) continue;
      due.push(e);
    }
    for (const [entityId, items] of groupByEntity(due, (e) => e.legalEntityId)) {
      const sent = await this.notifications.notifyUsers(
        `${await this.prefix(entityId)}Закінчується бронювання: ${items.length} працівн.`,
        `Через ${REMIND_DAYS_BEFORE} днів або раніше закінчується бронювання:\n\n` +
          items
            .map(
              (e) =>
                `• ${employeeFullName(e)} — заброньовано до ${formatUa(e.reservationUntil!)}\n  ${this.env.appUrl}/employees/${e.id}`,
            )
            .join('\n'),
        entityId,
      );
      await this.notifications.markSent(
        'RESERVATION_ENDING',
        items.map((e) => ({ refId: e.id, refDate: e.reservationUntil! })),
        sent,
      );
    }
    return due.length;
  }

  /**
   * A month before the half-year password of HR / directors expires — a letter with a link to set a new one,
   * once per expiry date.
   */
  async passwordReminders(now = new Date()) {
    const { passwordMaxAgeDays: maxAge, passwordExpiryRoles: roles, passwordReminderDays: before } = this.env;
    if (!maxAge || !roles.length) return 0;
    const users = await this.users.find({ where: { isActive: true, role: In(roles) } });
    let sent = 0;
    for (const user of users) {
      const expires = passwordExpiresAt(user, maxAge, roles);
      if (!expires || expires <= now || expires.getTime() - now.getTime() > before * 86_400_000) continue;
      const refDate = expires.toISOString().slice(0, 10);
      if (await this.notifications.wasSent('PASSWORD_EXPIRING', user.id, refDate)) continue;
      const { link, expiresAt } = await this.usersService.createPasswordLink(
        user.id,
        'EXPIRING',
        PASSWORD_REMINDER_LINK_HOURS,
      );
      const ok = await this.notifications.sendPasswordExpiring({
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        link,
        linkExpiresAt: expiresAt,
        passwordExpiresAt: expires,
      });
      // marked only when it really went out — otherwise tomorrow's run tries again
      if (ok) {
        await this.notifications.markSent('PASSWORD_EXPIRING', [{ refId: user.id, refDate }], 1);
        sent++;
      }
    }
    return sent;
  }

  /**
   * The statement of the military transport duty (by 20 June / 20 December): from the 1st of the month and once more
   * 5 days before the 20th — to the users of every legal entity that has not handed over a statement of the half-year.
   * No personal data in the letter; once per legal entity and reminder day.
   */
  async vtoReminders(today: IsoDate = todayIso()) {
    const due = vtoReminderDue(today);
    if (!due || !this.letters) return 0;
    const { period, refDate } = due;
    const weekend = period.submitBy !== period.deadline;
    let reminded = 0;
    for (const entity of await this.legalEntities.all()) {
      if (await this.notifications.wasSent(VTO_REMINDER_KIND, entity.id, refDate)) continue;
      const letters = await this.letters.find({
        where: { legalEntityId: entity.id, type: 'VTO_STATEMENT', status: 'SENT' },
        select: { id: true, number: true, date: true, status: true, params: true },
        loadEagerRelations: false,
      });
      if (vtoSentIn(letters, period)) continue;
      const sent = await this.notifications.notifyUsers(
        `${await this.prefix(entity.id)}Відомість ВТО до ${formatUa(period.deadline)} ще не надіслано`,
        `До ${formatUa(period.deadline)} включно до ТЦК подається відомість про наявність і технічний стан ` +
          'транспортних засобів і техніки та про громадян, які на них працюють (п. 15 Положення про ' +
          'військово-транспортний обов’язок). Відомість за це півріччя ще не позначено надісланою.' +
          (weekend
            ? `\n${formatUa(period.deadline)} — вихідний день, тож радимо подати до ${formatUa(period.submitBy)}.`
            : '') +
          '\nНавіть якщо транспорту немає, подається «нульова» відомість.\n\n' +
          `Сформувати відомість: ${this.env.appUrl}/reports/vto`,
        entity.id,
      );
      await this.notifications.markSent(VTO_REMINDER_KIND, [{ refId: entity.id, refDate }], sent);
      reminded++;
    }
    return reminded;
  }

  /**
   * The vehicles taken off the books not yet reported to the TCK by a sent notice (p. 15 of the Regulation on the
   * military transport duty, within 7 days of the disposal) — one letter per legal entity to its users, each vehicle
   * once (per date of disposal). Counts and dates only: no plates, no new owners, no people.
   */
  async vtoDisposalReminders(today: IsoDate = todayIso()) {
    if (!this.vtoVehicles || !this.letters) return 0;
    const [vehicles, letters] = await Promise.all([
      this.vtoVehicles.find({
        where: { disposedAt: Not(IsNull()) },
        select: { id: true, legalEntityId: true, type: true, brand: true, plateNumber: true, disposedAt: true },
        loadEagerRelations: false,
      }),
      this.letters.find({
        where: { type: 'VTO_DISPOSAL_NOTICE', status: 'SENT' },
        select: { id: true, number: true, date: true, status: true, params: true },
        loadEagerRelations: false,
      }),
    ]);
    const due: VtoPendingDisposal[] = [];
    for (const d of pendingDisposals(vehicles, letters, today)) {
      if (!(await this.notifications.wasSent(VTO_DISPOSAL_REMINDER_KIND, d.vehicleId, d.disposedAt))) due.push(d);
    }
    for (const [entityId, items] of groupByEntity(due, (d) => d.legalEntityId)) {
      const by = items.reduce((min, d) => (d.dueDate < min ? d.dueDate : min), items[0].dueDate);
      const overdue = items.filter((d) => d.overdue).length;
      const sent = await this.notifications.notifyUsers(
        `${await this.prefix(entityId)}Повідомте ТЦК про відчуження транспорту: ${items.length} од.`,
        `Знято з обліку (продано, списано, передано) транспортних засобів і техніки, про які ТЦК ще не повідомлено: ` +
          `${items.length}.\n` +
          `За п. 15 Положення про військово-транспортний обов’язок повідомлення подається у ${VTO_DISPOSAL_NOTICE_DAYS}-денний ` +
          `строк з дня відчуження — ${overdue ? `строк уже минув для ${overdue} од.` : `найближчий строк — до ${formatUa(by)}`}.\n\n` +
          `Сформувати повідомлення: ${this.env.appUrl}/vto/vehicles?entity=${entityId}`,
        entityId,
      );
      await this.notifications.markSent(
        VTO_DISPOSAL_REMINDER_KIND,
        items.map((d) => ({ refId: d.vehicleId, refDate: d.disposedAt })),
        sent,
      );
    }
    return due.length;
  }

  /** «ТОВ «Приклад»: » before the subject when there are several legal entities. */
  private async prefix(entityId: string | null) {
    const entities = await this.legalEntities.all();
    if (entities.length < 2) return '';
    const entity = entities.find((e) => e.id === entityId);
    return entity ? `${entity.shortName || entity.fullName}: ` : '';
  }

  private async activeEmployees(today: IsoDate) {
    const all = await this.employees.find({ loadEagerRelations: false });
    return all.filter((e) => !e.dismissalDate || e.dismissalDate > today);
  }
}
