import type { EmployeeFile } from '../../../../shared/interfaces/employee-file.interface';
import { EmployeesService } from '../../../../shared/services/employees.service';
import { FileDownloadService } from '../../../../shared/services/file-download.service';
import { renderPage } from '../../../../testing/page.testing';
import { EmployeeFilesComponent } from './employee-files.component';

/** A copy of a military document of a fictional person. */
const FILE: EmployeeFile = {
  id: 'f1',
  kind: 'VOD_COPY',
  filename: 'військовий квиток.pdf',
  mime: 'application/pdf',
  size: 240_000,
  createdAt: '2026-12-10T09:00:00Z',
};

type State = {
  upload: (e: Event) => Promise<void>;
  download: (f: EmployeeFile) => void;
  remove: (f: EmployeeFile) => Promise<void>;
  list: () => EmployeeFile[];
};

const fileEvent = (...list: File[]) =>
  ({ target: { files: list, value: 'x' } }) as unknown as Event;
const settle = () => new Promise((r) => setTimeout(r, 0));

async function render(
  files: EmployeeFile[] = [FILE],
  opts: { canEdit?: boolean; confirm?: boolean } = {},
) {
  const employees = {
    files: vi.fn(async () => files),
    uploadFile: vi.fn(async () => FILE),
    removeFile: vi.fn(async () => undefined),
    fileUrl: (id: string, f: string) => `api/employees/${id}/files/${f}`,
  };
  const downloads = { download: vi.fn(async () => undefined), busy: () => null };
  const page = renderPage<EmployeeFilesComponent, State>(EmployeeFilesComponent, {
    inputs: { employeeId: 'e1' },
    auth: { canEdit: () => opts.canEdit ?? true },
    confirm: opts.confirm ?? true,
    providers: [
      { provide: EmployeesService, useValue: employees },
      { provide: FileDownloadService, useValue: downloads },
    ],
  });
  await settle();
  page.update();
  return { ...page, employees, downloads };
}

describe('EmployeeFilesComponent — копії ВОД у картці', () => {
  it('перелік копій картки з розміром; кнопка додати й підказка про формати', async () => {
    const { el, employees } = await render();
    expect(employees.files).toHaveBeenCalledWith('e1');
    expect(el.textContent).toContain('Копії військово-облікових документів');
    expect(el.textContent).toContain('військовий квиток.pdf');
    expect(el.textContent).toContain('234 КБ');
    expect(el.textContent).toContain('Додати скан або фото');
    expect(el.textContent).toContain('PDF, JPG або PNG до 5 МБ');
  });

  it('завантаження: файл іде на сервер і перелік оновлюється; завеликий чи понад 10 — відмова без запиту', async () => {
    const { s, employees, toast } = await render();
    const pdf = new File(['%PDF-1'], 'квиток.pdf', { type: 'application/pdf' });
    await s.upload(fileEvent(pdf));
    expect(employees.uploadFile).toHaveBeenCalledWith('e1', pdf);
    expect(toast.success).toHaveBeenCalledWith('Копію додано');
    await settle();
    expect(employees.files).toHaveBeenCalledTimes(2);

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'великий.jpg');
    await s.upload(fileEvent(big));
    expect(toast.error).toHaveBeenCalledWith('«великий.jpg» більший за 5 МБ');
    const many = Array.from({ length: 10 }, (_, i) => new File(['%PDF'], `${i}.pdf`));
    await s.upload(fileEvent(...many));
    expect(toast.error).toHaveBeenCalledWith('До картки можна додати не більше 10 файлів');
    expect(employees.uploadFile).toHaveBeenCalledTimes(1);

    employees.uploadFile.mockRejectedValueOnce(new Error('Цей файл уже додано до картки'));
    await s.upload(fileEvent(pdf));
    expect(toast.error).toHaveBeenCalledTimes(3);
  });

  it('скачування й видалення — після підтвердження', async () => {
    const { s, employees, downloads } = await render();
    s.download(FILE);
    expect(downloads.download).toHaveBeenCalledWith('api/employees/e1/files/f1', FILE.filename);
    await s.remove(FILE);
    expect(employees.removeFile).toHaveBeenCalledWith('e1', 'f1');
  });

  it('«Залишити» у підтвердженні — нічого не видаляє', async () => {
    const { s, employees } = await render([FILE], { confirm: false });
    await s.remove(FILE);
    expect(employees.removeFile).not.toHaveBeenCalled();
  });

  it('без права редагування — лише перелік і скачування', async () => {
    const { el } = await render([FILE], { canEdit: false });
    expect(el.textContent).toContain('військовий квиток.pdf');
    expect(el.textContent).not.toContain('Додати скан або фото');
    expect(el.querySelector('ui-icon-button')).toBeNull();
  });

  it('копій немає — так і написано', async () => {
    const { el } = await render([]);
    expect(el.textContent).toContain('Копій ще немає');
  });
});
