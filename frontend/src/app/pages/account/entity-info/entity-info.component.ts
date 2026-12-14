import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { LegalEntityInfo } from '../../../shared/interfaces/legal-entity.interface';
import { entityInfoRows } from '../../../shared/utils/legal-entity.utils';
import { UiIconComponent } from '@mr/ui';

/**
 * «Юридична особа» of the accountant: the general requisites of his legal entity, read-only — the name, the code,
 * the address and the contacts, the head. No employees, no responsible person, no settings.
 */
@Component({
  selector: 'app-entity-info',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiIconComponent],
  templateUrl: './entity-info.component.html',
})
export class EntityInfoComponent {
  /** entityInfoResolver */
  readonly entity = input.required<LegalEntityInfo>();

  protected readonly rows = computed(() => entityInfoRows(this.entity()));
}
