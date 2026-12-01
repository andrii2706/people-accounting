import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../../shared/services/auth.service';
import { UiButtonComponent, UiCopyrightComponent, UiIconComponent } from '@mr/ui';

/** A plain frame for the agreement / plans / subscription: the logo, who is signed in, the sign-out. */
@Component({
  selector: 'app-account-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, UiIconComponent, UiCopyrightComponent, UiButtonComponent],
  host: { class: 'flex min-h-screen flex-col' },
  templateUrl: './account-layout.component.html',
})
export class AccountLayoutComponent {
  protected readonly auth = inject(AuthService);
}
