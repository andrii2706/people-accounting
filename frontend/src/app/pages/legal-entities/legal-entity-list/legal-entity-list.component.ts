import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { LEGAL_ENTITY_TABLE_HEADERS } from '../../../shared/constants/legal-entity.constants';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import type { LegalEntitySummary } from '../../../shared/interfaces/legal-entity.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { LegalEntitiesService } from '../../../shared/services/legal-entities.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import {
  legalEntityName,
  percentText,
  youControlUrl,
} from '../../../shared/utils/legal-entity.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import {
  UiButtonLinkDirective,
  UiConfirmService,
  UiIconComponent,
  UiMenuComponent,
  UiPageHeaderComponent,
  UiToastService,
} from '@mr/ui';

/** Legal entities of the client: who is the head and who keeps the military registration. */
@Component({
  selector: 'app-legal-entity-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UaDatePipe,
    UiPageHeaderComponent,
    UiIconComponent,
    RouterLink,
    UiMenuComponent,
    UiButtonLinkDirective,
  ],
  templateUrl: './legal-entity-list.component.html',
})
export class LegalEntityListComponent {
  private readonly dialogs = inject(UiConfirmService);
  protected readonly auth = inject(AuthService);
  private readonly service = inject(LegalEntitiesService);
  private readonly dict = inject(DictionariesService);
  private readonly toast = inject(UiToastService);
  private readonly refresh = injectRouteRefresh();

  /** legalEntitiesResolver */
  readonly entities = input.required<LegalEntitySummary[]>();

  protected readonly headers = LEGAL_ENTITY_TABLE_HEADERS;
  protected readonly name = legalEntityName;
  protected readonly percent = percentText;

  /** The full basis of the quota (the cell shows it short): percent of the liable, mobilized, part-timers. */
  protected quotaHint(e: LegalEntitySummary): string {
    const q = e.quota;
    if (q.quota === null) return '';
    let text = `${percentText(q.percent!)}% від ${q.base} військовозобов’язаних`;
    if (q.mobilizedInBase) text += `, у т.ч. ${q.mobilizedInBase} мобілізованих`;
    if (q.partTimeExcluded) text += `, без ${q.partTimeExcluded} сумісників`;
    return text;
  }

  /**
   * The «⋯» menu of a row: the settings pages of the legal entity, the check in YouControl and (the main
   * administrator) deleting it.
   */
  protected entityActions(e: LegalEntitySummary): MenuAction[] {
    const actions: MenuAction[] = [
      {
        label: 'Квота бронювання',
        icon: 'shield',
        hint: 'Перерахунки й листи про перевищення',
        link: ['/settings/legal-entities', e.id, 'quota'],
      },
    ];
    if (this.auth.isEntityManager())
      actions.push(
        { label: 'Редагувати', icon: 'edit', link: ['/settings/legal-entities', e.id] },
        {
          label: 'Бланк листа',
          icon: 'file',
          hint: 'Шапка супровідних листів з реквізитами',
          link: ['/settings/legal-entities', e.id, 'letterhead'],
        },
        {
          label: 'Наклейки на конверти',
          icon: 'mail',
          hint: 'Шрифт, розміри, A4 чи конверт',
          link: ['/settings/legal-entities', e.id, 'labels'],
        },
        {
          label: 'Власна база даних',
          icon: 'database',
          hint: 'Підключення до сервера вашої компанії',
          link: ['/settings/legal-entities', e.id, 'database'],
        },
      );
    if (this.auth.canEdit())
      actions.push({
        label: 'Інтеграція з 1С',
        icon: 'download',
        hint: 'Працівники з ЗУП / BAS',
        link: ['/settings/legal-entities', e.id, '1c'],
      });
    const youControl = youControlUrl(e.edrpou);
    if (youControl)
      actions.push({
        label: 'Перевірити в YouControl',
        icon: 'externalLink',
        hint: 'Відкриється в новій вкладці',
        run: () => window.open(youControl, '_blank', 'noopener,noreferrer'),
      });
    if (this.auth.isAdmin())
      actions.push({
        label: 'Видалити юрособу',
        icon: 'trash',
        danger: true,
        disabled: e.allEmployees > 0,
        hint:
          e.allEmployees > 0
            ? 'Спершу переведіть працівників (разом зі звільненими) в іншу юрособу'
            : undefined,
        run: () => this.remove(e),
      });
    return actions;
  }

  protected async remove(e: LegalEntitySummary) {
    const ok = await this.dialogs.confirm({
      title: `Видалити юрособу «${legalEntityName(e)}»?`,
      text: 'Разом з нею зникнуть її працівники, листи до ТЦК і налаштування. Відновити не вийде.',
      confirmLabel: 'Видалити юрособу',
      tone: 'danger',
      typeToConfirm: { label: `Щоб підтвердити, введіть код ЄДРПОУ ${e.edrpou}`, value: e.edrpou },
    });
    if (!ok) return;
    try {
      await this.service.remove(e.id);
      this.toast.success(`«${legalEntityName(e)}» видалено`);
      await this.dict.reloadLegalEntities();
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    }
  }
}
