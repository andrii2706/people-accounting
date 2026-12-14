import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { REPORT_VIEWS } from '../../constants/lists.constants';
import { UiIconComponent } from '@mr/ui';

/**
 * Switch between the full lists and the extracts for the TCKs — the same data in two views;
 * the date and the legal entity stay as chosen.
 */
@Component({
  selector: 'app-report-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, UiIconComponent],
  template: `
    <nav class="segmented" aria-label="Вигляд списків">
      @for (v of views; track v.path) {
        <a
          class="segmented-item"
          [routerLink]="v.path"
          [queryParams]="params()"
          queryParamsHandling="merge"
          routerLinkActive="is-active"
          ariaCurrentWhenActive="page"
          [title]="v.hint"
          ><ui-icon [name]="v.icon" [size]="15" /> {{ v.label }}</a
        >
      }
    </nav>
  `,
})
export class ReportSwitchComponent {
  /** The date of the current view — the other one opens on it (the formed lists are not carried). */
  readonly date = input('');
  protected readonly views = REPORT_VIEWS;
  protected readonly params = computed(() => ({ date: this.date() || null, snapshot: null }));
}
