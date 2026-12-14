import {
  A11ySettingsService,
  UiAppIconComponent,
  UiAppSwitcherComponent,
  UiButtonComponent,
  UiCopyrightComponent,
  UiIconButtonComponent,
  UiIconComponent,
  UiIdleHostComponent,
  UiIdleService,
  UiThemeToggleComponent,
} from '@mr/ui';
import { PlatformLocation } from '@angular/common';
import { VTO_NAV_TITLES } from '../../shared/constants/vto.constants';
import { REPORT_NAMES } from '../../shared/constants/lists.constants';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  untracked,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AccountService } from '../../shared/services/account.service';
import { AuthService } from '../../shared/services/auth.service';
import { EmployeesService } from '../../shared/services/employees.service';
import { InboxService } from '../../shared/services/inbox.service';
import { InboxListComponent } from '../../shared/components/inbox-list/inbox-list.component';
import { BillingNoticeComponent } from '../../shared/components/billing-notice/billing-notice.component';
import type { BillingStatus } from '../../shared/interfaces/billing.interface';
import { BillingService } from '../../shared/services/billing.service';
import type { InboxItem } from '../../shared/interfaces/inbox.interface';
import { NavigationStateService } from '../../shared/services/navigation-state.service';
import { CommandPaletteComponent } from '../command-palette/command-palette.component';
import { DictionariesService } from '../../shared/services/dictionaries.service';
import { KYIV_TIME } from '../../shared/utils/date.utils';
import { legalEntitiesCount, legalEntityName } from '../../shared/utils/legal-entity.utils';
import type { NavGroup } from '../../shared/interfaces/ui.interface';
import {
  PAYMENT_VIEWER_ROLES,
  PAYMENTS_PAGE_TITLE,
} from '../../shared/constants/subscription.constants';

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiThemeToggleComponent,
    UiIdleHostComponent,
    UiIconComponent,
    UiAppSwitcherComponent,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    UiAppIconComponent,
    UiIconComponent,
    InboxListComponent,
    CommandPaletteComponent,
    BillingNoticeComponent,
    UiCopyrightComponent,
    UiButtonComponent,
    UiIconButtonComponent,
  ],
  host: {
    '(document:keydown.escape)': 'closeInbox()',
    '(document:keydown)': 'onShortcut($event)',
  },
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly a11y = inject(A11ySettingsService);
  protected readonly account = inject(AccountService);
  private readonly dict = inject(DictionariesService);
  protected readonly menuOpen = signal(false);
  /** Indicator shown while resolvers load data of the next page. */
  protected readonly isNavigating = inject(NavigationStateService).isNavigating;
  /** Sign-out after 10 minutes without mouse / keyboard activity (only in the browser). */
  private readonly idle = inject(UiIdleService);

  /** In-app notifications: the bell (panel) and the window with the new ones after a sign-in. */
  protected readonly inbox = inject(InboxService);
  private readonly router = inject(Router);
  protected readonly inboxOpen = signal(false);
  protected readonly paletteOpen = signal(false);
  protected readonly profileOpen = signal(false);
  protected readonly today = new Intl.DateTimeFormat('uk-UA', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  /**
   * Company name under the app title: the user's legal entity. Only the main administrator sees how many legal
   * entities the system holds — nobody else learns about the other clients.
   */
  protected readonly orgName = computed(() => {
    const entities = this.dict.legalEntities();
    if (!this.auth.isAdmin()) {
      const own = entities.find((e) => e.id === this.auth.user()?.legalEntityId) ?? entities[0];
      return own ? legalEntityName(own) : '';
    }
    if (entities.length === 1) return legalEntityName(entities[0]);
    return entities.length ? legalEntitiesCount(entities.length) : '';
  });
  private readonly baseHref = inject(PlatformLocation).getBaseHrefFromDOM() || '/';
  /**
   * The application behind the gateway of the domain (/oblik/): the portal and the other modules are there — the
   * switcher at the top of the menu; when the application has the domain to itself there is none.
   */
  protected readonly behindPortal = () => this.baseHref !== '/';
  /**
   * The portal and the other modules in the menu: behind the gateway and only for the one who came in from the
   * portal — whoever signed in on the page of this module (sold on its own as well) sees this module only.
   */
  protected readonly toPortal = computed(() => this.behindPortal() && this.auth.fromPortal());
  /** A support access of the main administrator: read-only, to one company, until a time — said at the top. */
  protected readonly support = computed(() => {
    const support = this.auth.user()?.support;
    return support ? { ...support, untilText: KYIV_TIME.format(support.until * 1000) } : null;
  });
  protected readonly welcomeOpen = signal(false);
  private readonly billingService = inject(BillingService);
  /** Debt check after a sign-in; null — not loaded (the window then shows only the notifications). */
  protected readonly billing = signal<BillingStatus | null>(null);
  private readonly billingChecked = signal(false);
  /** The welcome after a sign-in addresses the person in the vocative («п. Галино»), never «Галина Петренко». */
  protected readonly userAddress = computed(() => this.auth.user()?.address ?? '');
  protected readonly welcomeItems = computed(() => this.inbox.unread().slice(0, 6));
  protected readonly unreadByKind = computed(() => {
    const unread = this.inbox.unread();
    return {
      DEADLINE: unread.filter((i) => i.kind === 'DEADLINE').length,
      TCK: unread.filter((i) => i.kind === 'TCK').length,
      CARD: unread.filter((i) => i.kind === 'CARD').length,
    };
  });

  constructor() {
    afterNextRender(() => this.idle.start({ expire: () => this.auth.idleLogout() }));
    inject(DestroyRef).onDestroy(() => {
      this.idle.stop();
      this.inbox.reset();
    });
    // refresh after every navigation — the data could have changed (a card saved, a letter sent)
    // refreshed at most once a minute while moving between pages; always fresh on the dashboard
    effect(() => {
      this.navigationTick();
      if (!this.auth.isAuthenticated() || !this.auth.onboarded()) return;
      void this.inbox.refresh(untracked(() => this.router.url) === '/' ? 0 : 60_000);
    });
    // whether the legal entity pays in the module — «Оплата» in the menu (the guard asks it too, at most a minute old)
    effect(() => {
      const u = this.auth.user();
      if (!u?.legalEntityId || !this.auth.onboarded() || u.role === 'ADMIN' || u.role === 'VENDOR')
        return;
      untracked(() => void this.loadSubscription());
    });
    // right after a sign-in: check the debt for using the system
    effect(() => {
      if (!this.auth.justSignedIn() || this.auth.mustChangePassword()) return;
      untracked(() => void this.loadBilling());
    });
    // …then show the window once: «Ласкаво просимо» / «Є заборгованість» and the new notifications
    effect(() => {
      if (!this.auth.justSignedIn() || !this.inbox.loaded() || !this.billingChecked()) return;
      this.auth.justSignedIn.set(false);
      if (!this.auth.mustChangePassword() && (this.billing() || this.inbox.unreadCount() > 0))
        this.welcomeOpen.set(true);
    });
  }

  private async loadSubscription() {
    try {
      await this.account.subscriptionState();
    } catch {
      // no answer — the menu stays without «Оплата» for the others; the head still sees it
    }
  }

  private async loadBilling() {
    this.billingChecked.set(false);
    try {
      this.billing.set(await this.billingService.status());
    } catch {
      this.billing.set(null);
    } finally {
      this.billingChecked.set(true);
    }
  }

  protected toggleInbox() {
    this.inboxOpen.update((v) => !v);
  }

  protected closeInbox() {
    this.inboxOpen.set(false);
    this.welcomeOpen.set(false);
    this.profileOpen.set(false);
  }

  /** Ctrl K / ⌘K — global search. */
  protected onShortcut(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.paletteOpen.set(true);
    }
  }

  protected logout() {
    this.profileOpen.set(false);
    void this.auth.logout();
  }

  protected showAll() {
    this.welcomeOpen.set(false);
    this.inboxOpen.set(true);
  }

  protected async openItem(item: InboxItem) {
    this.closeInbox();
    void this.inbox.markRead([item.key]);
    if (item.link === 'VTO') {
      await this.router.navigate(['/vto/vehicles'], {
        queryParams: item.legalEntityId ? { entity: item.legalEntityId } : {},
      });
      return;
    }
    await this.router.navigate(
      item.link === 'NOTICES'
        ? ['/notifications']
        : item.link === 'QUOTA'
          ? ['/settings/legal-entities', item.legalEntityId, 'quota']
          : item.link === 'HR_SYNC'
            ? ['/settings/legal-entities', item.legalEntityId, '1c']
            : ['/employees', item.employeeId],
    );
  }

  protected markRead(item: InboxItem) {
    void this.inbox.markRead([item.key]);
  }

  protected async markAllRead() {
    await this.inbox.markAllRead();
    this.welcomeOpen.set(false);
  }

  private readonly navigationTick = toSignal(
    inject(Router).events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => {
        this.menuOpen.set(false);
        return (e as NavigationEnd).id;
      }),
    ),
    { initialValue: 0 },
  );

  // re-request the counter after every navigation; not requested before the temporary password is changed,
  // the agreement accepted and the legal entity added
  private readonly pending = inject(EmployeesService).pendingChangesResource(() =>
    !this.auth.onboarded() || this.auth.needsEntity() ? undefined : this.navigationTick(),
  );
  protected readonly pendingCount = computed(() =>
    this.pending.hasValue() ? this.pending.value().length : 0,
  );

  private readonly groups: NavGroup[] = [
    {
      title: 'Робота',
      items: [
        { path: '/', label: 'Огляд', icon: 'dashboard', exact: true },
        { path: '/employees', label: 'Працівники', icon: 'users' },
        { path: '/notifications', label: 'Повідомлення ТЦК', icon: 'send' },
        { path: '/letters', label: 'Вихідні листи', icon: 'mail' },
      ],
    },
    {
      title: 'Транспорт (ВТО)',
      items: [
        { path: '/vto/vehicles', label: VTO_NAV_TITLES.vehicles, icon: 'board' },
        { path: '/vto/requisites', label: VTO_NAV_TITLES.requisites, icon: 'fileText' },
        { path: '/vto/equipment', label: VTO_NAV_TITLES.equipment, icon: 'settings' },
      ],
    },
    {
      title: 'Звітність',
      items: [
        { path: '/reports/lists', label: REPORT_NAMES.lists, icon: 'table' },
        { path: '/reports/operational', label: REPORT_NAMES.operational, icon: 'file' },
        { path: '/reports/extracts', label: REPORT_NAMES.extracts, icon: 'copy' },
        { path: '/reports/vto', label: VTO_NAV_TITLES.report, icon: 'file' },
      ],
    },
    {
      title: 'Довідники',
      items: [{ path: '/tck', label: 'Довідник ТЦК', icon: 'flag' }],
    },
  ];
  /**
   * «Мої оплати» in the menu: those who see the invoices and the payments of the legal entity — its heads always
   * (they see there whether it pays here at all; a portal company — the link to the portal). HR does not: the
   * payments are not his, and an unpaid access sends him to the page with the state anyway.
   */
  protected readonly showBilling = computed(() => {
    const u = this.auth.user();
    return !!u?.legalEntityId && PAYMENT_VIEWER_ROLES.includes(u.role);
  });
  /** Without a legal entity there is nothing to open yet — no menu (the director adds his legal entity first). */
  protected readonly navGroups = computed(() =>
    this.auth.needsEntity()
      ? []
      : [
          ...this.groups.map((g) => ({
            ...g,
            items: g.items.filter((i) => !i.adminOnly || this.auth.isAdmin()),
          })),
          ...(this.showBilling()
            ? [
                {
                  title: 'Юрособа',
                  items: [
                    {
                      path: '/account/subscription',
                      label: PAYMENTS_PAGE_TITLE,
                      icon: 'file' as const,
                    },
                  ],
                },
              ]
            : []),
        ],
  );
}
