import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';
import {
  CdkDrag,
  CdkDragHandle,
  CdkDragPlaceholder,
  CdkDragPreview,
  CdkDropList,
  type CdkDragDrop,
} from '@angular/cdk/drag-drop';
import type {
  PriorityItem,
  PriorityToggle,
} from '../../../../shared/interfaces/list-settings.interface';
import { moveItem } from '../../../../shared/utils/label-settings.utils';
import { UiIconButtonComponent, UiIconComponent } from '@mr/ui';

let nextId = 0;

/**
 * A short list whose order is a priority: rows dragged by the handle (CDK drag and drop, the mouse and a touch
 * screen) or moved with «вище / нижче» (the keyboard, a screen reader); every move is announced. Rows may have
 * a switch — the switched-off ones keep their place but do not count.
 */
@Component({
  selector: 'app-priority-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    CdkDragPreview,
    CdkDragPlaceholder,
    UiIconComponent,
    UiIconButtonComponent,
  ],
  templateUrl: './priority-list.component.html',
  styles: `
    .cdk-drop-list-dragging .priority-row:not(.cdk-drag-placeholder) {
      transition: transform 200ms cubic-bezier(0, 0, 0.2, 1);
    }
    .cdk-drag-animating {
      transition: transform 200ms cubic-bezier(0, 0, 0.2, 1);
    }
  `,
})
export class PriorityListComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** In the current order. */
  readonly items = input.required<PriorityItem[]>();
  readonly ariaLabel = input.required<string>();
  /** Rows have switches (`on` of an item). */
  readonly toggleable = input(false);
  /** The values in the new order. */
  readonly reorder = output<string[]>();
  readonly toggle = output<PriorityToggle>();

  protected readonly id = `priority-${++nextId}`;
  /** What the screen reader says after a move. */
  protected readonly announcement = signal('');

  /** The number shown in a row: its place, or its level among the switched-on ones; none for a switched-off one. */
  protected position(index: number): string {
    const items = this.items();
    if (!this.toggleable()) return String(index + 1);
    if (!items[index].on) return '–';
    return String(items.slice(0, index + 1).filter((i) => i.on).length);
  }

  protected dropped(event: CdkDragDrop<PriorityItem[]>) {
    this.move(event.previousIndex, event.currentIndex);
  }

  /** Moves a row; `focus` — the arrow pressed (the focus follows the row). */
  protected move(from: number, to: number, focus?: 'up' | 'down') {
    const items = this.items();
    if (from === to || to < 0 || to >= items.length) return;
    this.reorder.emit(moveItem(items, from, to).map((i) => i.value));
    this.announcement.set(`«${items[from].label}» — тепер ${to + 1}-й з ${items.length}`);
    if (focus) this.refocus(items[from].value, focus, to === 0 || to === items.length - 1);
  }

  protected switch(item: PriorityItem, event: Event) {
    this.toggle.emit({ value: item.value, on: (event.target as HTMLInputElement).checked });
  }

  /** The moved row is rendered anew: the focus goes back to its arrow (the other one at the edge of the list). */
  private refocus(value: string, arrow: 'up' | 'down', atEdge: boolean) {
    const target = atEdge ? (arrow === 'up' ? 'down' : 'up') : arrow;
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`[data-row="${value}"] [data-arrow="${target}"] button`)
          ?.focus(),
      { injector: this.injector },
    );
  }
}
