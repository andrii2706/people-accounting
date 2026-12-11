import type { MenuAction, MenuPosition, SelectOption, UiFieldLike, UiIconName } from '@mr/ui';

/** The list, the menu, the field and the icons are the library's (@mr/ui) — the same in every module. */
export type { MenuAction, MenuPosition, SelectOption };
export type FieldLike = UiFieldLike;
export type IconName = UiIconName;

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  adminOnly?: boolean;
}

export interface InfoRow {
  label: string;
  value: string;
  /** «з 12.11.2026» — since when the value is in force. */
  since?: string;
  /** A button next to the label that opens the window changing this value. */
  action?: { label: string; dialog: EmployeeDialog };
  /** A muted line under the value. */
  note?: string;
  /** Earlier values (the TCKs before). */
  earlier?: string[];
  /** The value is a stand-in (e.g. «як зареєстроване»), shown muted. */
  muted?: boolean;
  /** The value is a link to another page of the app. */
  link?: { path: string; queryParams?: Record<string, string> };
}

/** The windows of the employee card that change one part of it with the date of the change. */
export type EmployeeDialog = 'contacts' | 'passport' | 'tck';

/** One line of the global search (Ctrl K): an employee or a quick action. */
export interface PaletteEntry {
  id: string;
  icon: IconName;
  title: string;
  hint: string;
  go: () => unknown;
}

/** Group of items in the side menu («Робота», «Звітність»). */
export interface NavGroup {
  title: string;
  items: NavItem[];
}

/** Look of a status badge: text, Tailwind classes and an optional tooltip. */
export interface BadgeStyle {
  label: string;
  cls: string;
  hint?: string;
}

/** A day cell of the date picker calendar. */
export interface CalendarCell {
  day: number;
  iso: string;
  today: boolean;
  selected: boolean;
}

/** A titled block of rows on the employee card. */
export interface InfoSection {
  title: string;
  rows: InfoRow[];
}

/** A view in the report switch (full lists / extracts). */
export interface ReportView {
  path: string;
  label: string;
  icon: IconName;
  hint: string;
}
