import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ACCOUNTANT_HOME } from '../../../shared/constants/auth.constants';
import { ACCOUNTANT_NAV } from '../../../shared/constants/subscription.constants';
import { AuthService } from '../../../shared/services/auth.service';
import {
  UiButtonComponent,
  UiCopyrightComponent,
  UiIconComponent,
  UiIdleHostComponent,
  UiIdleService,
} from '@mr/ui';

/**
 * A plain frame for the agreement / plans / payments: the logo, who is signed in, the sign-out. The accountant works
 * only here — his sections (payments, the requisites, the profile) are tabs under the header.
 */
@Component({
  selector: 'app-account-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    UiIconComponent,
    UiCopyrightComponent,
    UiButtonComponent,
    UiIdleHostComponent,
  ],
  host: { class: 'flex min-h-screen flex-col' },
  templateUrl: './account-layout.component.html',
})
export class AccountLayoutComponent {
  protected readonly auth = inject(AuthService);
  protected readonly nav = ACCOUNTANT_NAV;
  /** The logo leads to the start: the registration, or «Мої оплати» for the accountant. */
  protected readonly home = computed(() => (this.auth.isAccountant() ? ACCOUNTANT_HOME : '/'));
  /** The tabs of the accountant — once the password is changed and the offer accepted. */
  protected readonly showNav = computed(() => this.auth.isAccountant() && this.auth.onboarded());
  /** Came in from the portal: the idle sign-out leads back to it. */
  protected readonly fromPortal = this.auth.fromPortal;

  constructor() {
    // the accountant works only here (never in the shell): the same sign-out after 10 idle minutes
    const idle = inject(UiIdleService);
    afterNextRender(() => {
      if (this.auth.isAccountant()) idle.start({ expire: () => this.auth.idleLogout() });
    });
    inject(DestroyRef).onDestroy(() => idle.stop());
  }
}
