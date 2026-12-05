import { TestBed } from '@angular/core/testing';
import type { CdkDragDrop } from '@angular/cdk/drag-drop';
import type { PriorityItem } from '../../../../shared/interfaces/list-settings.interface';
import { PriorityListComponent } from './priority-list.component';

const ITEMS: PriorityItem[] = [
  { value: 'NAME', label: 'Прізвище', hint: 'за абеткою' },
  { value: 'RANK', label: 'Звання' },
  { value: 'BIRTH_DATE', label: 'Дата народження' },
];

function render(items = ITEMS, toggleable = false) {
  const fixture = TestBed.createComponent(PriorityListComponent);
  fixture.componentRef.setInput('items', items);
  fixture.componentRef.setInput('ariaLabel', 'Порядок осіб');
  fixture.componentRef.setInput('toggleable', toggleable);
  const reorder = vi.fn();
  const toggle = vi.fn();
  fixture.componentInstance.reorder.subscribe(reorder);
  fixture.componentInstance.toggle.subscribe(toggle);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const status = () => el.querySelector('[aria-live="polite"]')?.textContent?.trim();
  return { fixture, el, reorder, toggle, button, status };
}

describe('PriorityListComponent — порядок перетягуванням і стрілками', () => {
  it('рядки з ручкою, номером і стрілками; крайні стрілки вимкнено', () => {
    const { el, button } = render();
    expect(el.querySelector('ol')?.getAttribute('aria-label')).toBe('Порядок осіб');
    expect(el.querySelectorAll('li [cdkdraghandle], li .cursor-grab')).toHaveLength(3);
    expect(
      [...el.querySelectorAll('li span[aria-hidden="true"]')].map((x) => x.textContent?.trim()),
    ).toEqual(['1', '2', '3']);
    expect(button('Вище: Прізвище').disabled).toBe(true);
    expect(button('Нижче: Дата народження').disabled).toBe(true);
  });

  it('«вище» / «нижче» переставляють і озвучують нове місце', async () => {
    const { fixture, reorder, button, status } = render();
    button('Вище: Звання').click();
    expect(reorder).toHaveBeenLastCalledWith(['RANK', 'NAME', 'BIRTH_DATE']);
    fixture.detectChanges();
    expect(status()).toBe('«Звання» — тепер 1-й з 3');
    fixture.componentRef.setInput('items', [ITEMS[1], ITEMS[0], ITEMS[2]]);
    fixture.detectChanges();
    expect(button('Вище: Звання').disabled).toBe(true);
    button('Нижче: Прізвище').click();
    expect(reorder).toHaveBeenLastCalledWith(['RANK', 'BIRTH_DATE', 'NAME']);
    fixture.detectChanges();
    expect(status()).toBe('«Прізвище» — тепер 3-й з 3');
  });

  it('перетягування (drop) — те саме; на те саме місце — нічого', () => {
    const { fixture, reorder } = render();
    const drop = (previousIndex: number, currentIndex: number) =>
      (
        fixture.componentInstance as unknown as {
          dropped: (e: CdkDragDrop<PriorityItem[]>) => void;
        }
      ).dropped({
        previousIndex,
        currentIndex,
      } as CdkDragDrop<PriorityItem[]>);
    drop(2, 0);
    expect(reorder).toHaveBeenCalledWith(['BIRTH_DATE', 'NAME', 'RANK']);
    drop(1, 1);
    expect(reorder).toHaveBeenCalledTimes(1);
  });

  it('перемикачі: вимкнений рядок без номера рівня, зміна — подія', () => {
    const { el, toggle } = render(
      [
        { value: 'CATEGORY', label: 'Категорія', on: false },
        { value: 'TCK', label: 'ТЦК', on: true },
        { value: 'DEPARTMENT', label: 'Підрозділ', on: true },
      ],
      true,
    );
    expect(
      [...el.querySelectorAll('li span[aria-hidden="true"]')].map((x) => x.textContent?.trim()),
    ).toEqual(['–', '1', '2']);
    const sw = el.querySelector<HTMLInputElement>('input[role="switch"][aria-label="Категорія"]')!;
    sw.checked = true;
    sw.dispatchEvent(new Event('change'));
    expect(toggle).toHaveBeenCalledWith({ value: 'CATEGORY', on: true });
  });
});
