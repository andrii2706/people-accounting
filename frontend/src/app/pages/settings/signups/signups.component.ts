import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SIGNUP_REASON_LABELS } from '../../../shared/constants/subscription.constants';
import { SIGNUPS_TABLE_HEADERS } from '../../../shared/constants/settings-table.constants';
import type { SignupRequestView } from '../../../shared/interfaces/auth.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { UaDateTimePipe } from '../../../shared/pipes/ua-date-time.pipe';
import {
  UiButtonLinkDirective,
  UiIconComponent,
  UiMenuComponent,
  UiPageHeaderComponent,
} from '@mr/ui';

/** The main administrator: who signed up which legal entity with KEP, and the refused attempts. */
@Component({
  selector: 'app-signups',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiPageHeaderComponent,
    UiIconComponent,
    UiMenuComponent,
    RouterLink,
    UaDateTimePipe,
    UiButtonLinkDirective,
  ],
  templateUrl: './signups.component.html',
})
export class SignupsComponent {
  /** signupsResolver */
  readonly rows = input.required<SignupRequestView[]>();

  protected readonly reasons = SIGNUP_REASON_LABELS;
  protected readonly cols = SIGNUPS_TABLE_HEADERS;
  protected readonly onlyRefused = signal(false);
  protected readonly shown = computed(() =>
    this.onlyRefused() ? this.rows().filter((r) => r.status === 'REJECTED') : this.rows(),
  );
  protected readonly refused = computed(
    () => this.rows().filter((r) => r.status === 'REJECTED').length,
  );

  /** The menu of a row: the legal entity a confirmed sign-up created. */
  protected signupActions(r: SignupRequestView): MenuAction[] {
    return r.status === 'APPROVED' && r.legalEntityId
      ? [
          {
            label: 'Відкрити юрособу',
            icon: 'building',
            link: ['/settings/legal-entities', r.legalEntityId],
          },
        ]
      : [];
  }
}
