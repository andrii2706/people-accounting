import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { UiIconComponent } from '@mr/ui';
import type { DeliveryInfo } from '../../interfaces/letter.interface';
import { UaDatePipe } from '../../pipes/ua-date.pipe';
import { deliveryMethodText, deliveryState, receivedText } from '../../utils/letter.utils';

/**
 * One or two short lines under a letter reference: how and when it was handed over to the TCK and what proves
 * it — the TCK incoming number, a proof file, or a reminder that nothing proves it yet.
 */
@Component({
  selector: 'app-delivery-line',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiIconComponent, UaDatePipe],
  templateUrl: './delivery-line.component.html',
})
export class DeliveryLineComponent {
  readonly letter = input.required<DeliveryInfo>();

  protected readonly state = computed(() => deliveryState(this.letter()));
  protected readonly method = computed(() => deliveryMethodText(this.letter()));
  protected readonly received = computed(() => receivedText(this.letter()));
}
