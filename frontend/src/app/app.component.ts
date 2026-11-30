import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfirmHostComponent } from './shared/components/confirm-host/confirm-host.component';
import { SnackbarHostComponent } from './shared/components/snackbar-host/snackbar-host.component';
import { ConfirmService } from './shared/services/confirm.service';
import { ToastService } from './shared/services/toast.service';
import {
  A11ySettingsService,
  UiThemeService,
  UiActivityHostComponent,
  UiLongActionHostComponent,
  UiSkipLinkComponent,
} from '@mr/ui';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiSkipLinkComponent,
    UiLongActionHostComponent,
    UiActivityHostComponent,
    RouterOutlet,
    SnackbarHostComponent,
    ConfirmHostComponent,
  ],
  templateUrl: './app.component.html',
})
export class AppComponent {
  /** «Доступність» of the person — applied on every page, the sign-in too */
  protected readonly a11y = inject(A11ySettingsService);
  /** light or dark: the choice of the person (the whole domain), applied at once */
  protected readonly theme = inject(UiThemeService);
  protected readonly toasts = inject(ToastService);
  protected readonly confirm = inject(ConfirmService);
}
