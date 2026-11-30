import { ChangeDetectionStrategy, Component } from '@angular/core';
import { UiA11yPanelComponent } from '@mr/ui';

/**
 * «Доступність» right in the module: the text, the contrast, the motion, the links, the spacing, the focus. The
 * choice is kept by this browser; behind the portal every module of the domain follows it at once.
 */
@Component({
  selector: 'app-accessibility',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiA11yPanelComponent],
  template: `
    <h1 class="text-2xl font-semibold tracking-tight">Доступність</h1>
    <p class="mt-1 mb-5 max-w-[640px] text-sm text-muted">
      Розмір тексту, контраст, рух і фокус — як зручно саме вам. Зміни діють одразу, а вибір
      пам’ятає цей браузер.
    </p>
    <ui-a11y-panel class="max-w-[720px]" />
  `,
})
export class AccessibilityComponent {}
