import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { from } from 'rxjs';
import {
  UiButtonComponent,
  UiConfirmService,
  UiIconButtonComponent,
  UiIconComponent,
  UiToastService,
} from '@mr/ui';
import {
  EMPLOYEE_FILE_ACCEPT,
  EMPLOYEE_FILE_MAX_MB,
  EMPLOYEE_FILES_MAX,
} from '../../../../shared/constants/employee-file.constants';
import type { EmployeeFile } from '../../../../shared/interfaces/employee-file.interface';
import { UaDatePipe } from '../../../../shared/pipes/ua-date.pipe';
import { AuthService } from '../../../../shared/services/auth.service';
import { EmployeesService } from '../../../../shared/services/employees.service';
import { FileDownloadService } from '../../../../shared/services/file-download.service';
import { apiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { fileSize } from '../../../../shared/utils/list-settings.utils';

/**
 * «Копії військово-облікових документів» of a card (п. 37, 38 of the Procedure): scans and photos kept with the lists
 * and — after the removal from the registration — in a case of their own. Stored encrypted; who added or removed one
 * is in the journal.
 */
@Component({
  selector: 'app-employee-files',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButtonComponent, UiIconButtonComponent, UiIconComponent, UaDatePipe],
  templateUrl: './employee-files.component.html',
})
export class EmployeeFilesComponent {
  protected readonly auth = inject(AuthService);
  private readonly employees = inject(EmployeesService);
  protected readonly downloads = inject(FileDownloadService);
  private readonly dialogs = inject(UiConfirmService);
  private readonly toast = inject(UiToastService);

  readonly employeeId = input.required<string>();

  protected readonly accept = EMPLOYEE_FILE_ACCEPT;
  protected readonly maxMb = EMPLOYEE_FILE_MAX_MB;
  protected readonly maxFiles = EMPLOYEE_FILES_MAX;
  protected readonly size = fileSize;

  protected readonly files = rxResource({
    params: () => this.employeeId(),
    stream: ({ params }) => from(this.employees.files(params)),
    defaultValue: [] as EmployeeFile[],
  });
  protected readonly list = computed(() => (this.files.hasValue() ? this.files.value() : []));
  protected readonly uploading = signal(false);

  protected async upload(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (!picked.length || this.uploading()) return;
    if (picked.length > EMPLOYEE_FILES_MAX - this.list().length) {
      this.toast.error(`До картки можна додати не більше ${EMPLOYEE_FILES_MAX} файлів`);
      return;
    }
    const tooBig = picked.find((f) => f.size > EMPLOYEE_FILE_MAX_MB * 1024 * 1024);
    if (tooBig) {
      this.toast.error(`«${tooBig.name}» більший за ${EMPLOYEE_FILE_MAX_MB} МБ`);
      return;
    }
    this.uploading.set(true);
    let added = 0;
    try {
      for (const file of picked) {
        await this.employees.uploadFile(this.employeeId(), file);
        added++;
      }
      this.toast.success(added === 1 ? 'Копію додано' : `Додано файлів: ${added}`);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.uploading.set(false);
      if (added) this.files.reload();
    }
  }

  protected url(f: EmployeeFile) {
    return this.employees.fileUrl(this.employeeId(), f.id);
  }

  protected download(f: EmployeeFile) {
    void this.downloads.download(this.url(f), f.filename);
  }

  protected async remove(f: EmployeeFile) {
    const ok = await this.dialogs.confirm({
      title: `Видалити «${f.filename}»?`,
      text: 'Копію буде видалено з картки та зі сховища. Журнал збереже, хто й коли її видалив.',
      confirmLabel: 'Видалити',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await this.employees.removeFile(this.employeeId(), f.id);
      this.toast.success('Копію видалено');
      this.files.reload();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    }
  }
}
