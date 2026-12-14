import { Pipe, type PipeTransform } from '@angular/core';
import { uiFormatPhone } from '@mr/ui';

/** «+380671234567» → «+380 67 123 45 67» (stored without spaces, shown in groups). */
@Pipe({ name: 'phone' })
export class PhonePipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return uiFormatPhone(value);
  }
}
