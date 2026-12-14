import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { UiButtonLinkDirective, UiIconComponent } from '@mr/ui';

/** An account that is not bound to a legal entity yet: nothing to show until the main administrator assigns it. */
@Component({
  selector: 'app-no-entity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiIconComponent, RouterLink, UiButtonLinkDirective],
  templateUrl: './no-entity.component.html',
})
export class NoEntityComponent {
  protected readonly auth = inject(AuthService);
}
