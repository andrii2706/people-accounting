import type { LegalEntitySummary } from '../../../shared/interfaces/legal-entity.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { renderPage } from '../../../testing/page.testing';
import { LegalEntityListComponent } from './legal-entity-list.component';

/** A fictional legal entity with a quota. */
const ENTITY = (over: Partial<LegalEntitySummary> = {}): LegalEntitySummary =>
  ({
    id: 'le1',
    fullName: 'Товариство з обмеженою відповідальністю «Уявна компанія»',
    shortName: 'ТОВ «Уявна компанія»',
    edrpou: '12345678',
    headPosition: 'Директор',
    headName: 'Вигаданий Петро',
    responsibleName: 'Вигадана Олена',
    responsiblePosition: 'Інспектор з кадрів',
    headUserId: null,
    responsibleUserId: null,
    employees: 30,
    allEmployees: 30,
    quota: {
      percent: 50,
      base: 20,
      mobilizedInBase: 2,
      partTimeExcluded: 1,
      quota: 10,
      reservedCompany: 4,
      available: 6,
      exceeded: false,
      expired: false,
      validUntil: null,
    },
    ...over,
  }) as unknown as LegalEntitySummary;

type State = { entityActions: (e: LegalEntitySummary) => MenuAction[] };

describe('LegalEntityListComponent — юридичні особи', () => {
  it('короткі заголовки з повним текстом у підказці; деталі квоти — у підказці', () => {
    const { el } = renderPage<LegalEntityListComponent, State>(LegalEntityListComponent, {
      inputs: { entities: [ENTITY()] },
    });
    const headers = [...el.querySelectorAll('thead th')].map((h) => [
      h.textContent?.trim(),
      h.getAttribute('title'),
    ]);
    expect(headers).toContainEqual(['Юрособа', 'Юридична особа']);
    expect(headers).toContainEqual(['Відповідальний', 'Відповідальний за військовий облік']);
    expect(el.textContent).not.toContain('мобіліз.');
    expect(el.querySelector('[title*="у т.ч. 2 мобілізованих, без 1 сумісників"]')).toBeTruthy();
  });

  it('усі дії рядка — у меню (YouControl теж); видалення — останнє, лише адміністратору', () => {
    const { el, s } = renderPage<LegalEntityListComponent, State>(LegalEntityListComponent, {
      inputs: { entities: [ENTITY()] },
      auth: { isAdmin: () => true },
    });
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(el.querySelectorAll('tbody a[target="_blank"], tbody a[download]')).toHaveLength(0);
    const actions = s.entityActions(ENTITY());
    expect(actions.map((a) => a.label)).toEqual([
      'Квота бронювання',
      'Редагувати',
      'Бланк листа',
      'Наклейки на конверти',
      'Власна база даних',
      'Інтеграція з 1С',
      'Перевірити в YouControl',
      'Видалити юрособу',
    ]);
    expect(actions.at(-1)).toMatchObject({ danger: true, disabled: true });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    actions.find((a) => a.label === 'Перевірити в YouControl')?.run?.();
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining('12345678'),
      '_blank',
      'noopener,noreferrer',
    );
    open.mockRestore();
  });

  it('без прав редагування — лише перегляд квоти й YouControl', () => {
    const { s } = renderPage<LegalEntityListComponent, State>(LegalEntityListComponent, {
      inputs: { entities: [ENTITY()] },
      auth: { isEntityManager: () => false, canEdit: () => false },
    });
    expect(s.entityActions(ENTITY({ edrpou: '123' })).map((a) => a.label)).toEqual([
      'Квота бронювання',
    ]);
  });
});
