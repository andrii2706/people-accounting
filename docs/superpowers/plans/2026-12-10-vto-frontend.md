# Транспорт (ВТО) — фронтенд і два ендпоінти — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** UI «Транспорт (ВТО)» за погодженими макетами + 2 ендпоінти бекенду, яких бракує сторінкам.

**Architecture:** Бекенд ВТО вже є (модуль `backend/src/vto`, лист `VTO_STATEMENT`, комміти 0760254…b9fc3cd). Фронтенд —
Angular 22 zoneless signals + `@mr/ui`, як сторінки «Звітність» і «Налаштування»: сервіс у `shared/services`,
інтерфейси в `shared/interfaces`, константи в `shared/constants`, хелпери в `shared/utils/*.utils.ts`, сторінки з
резолверами. Нова група меню «Транспорт (ВТО)» (3 сторінки) + «Відомість ВТО» у групі «Звітність».

**Tech Stack:** Angular 22, `@mr/ui` 0.6.2 (ui-page-header, ui-select, ui-date-input, ui-modal, ui-menu, ui-checkbox,
ui-form-field, ui-button, ui-alert, ui-skeleton-list, ui-page-loader), vitest (`ng test`), NestJS 12 бекенд.

**Spec:** `docs/superpowers/specs/2026-12-10-vto-transport-design.md`; макети (погоджені 10.12.2026):
`/tmp/claude-0/mock/out/vto-1-transport.png` … `vto-7-employee-driver.png` (vto-5 — сторінка звіту, vto-6 — діалог листа).

## Global Constraints

- Не змінювати поведінку наявних функцій. Тексти UI — українською, коментарі — англійською.
- Кнопки — `cursor-pointer`; дії рядка — у `ui-menu`; лоадери: вся сторінка → `ui-page-loader`, частина → скелетони
  (`ui-skeleton-list`), кнопка → `busy`, довга дія → long-action-host.
- Інтерфейси — `shared/interfaces`, хелпери — `shared/utils/*.utils.ts`, константи — `*.constants.ts`.
- Бухгалтер не бачить нових пунктів меню (як «Працівники» / звітів — той самий механізм видимості, що в shell).
- Ніяких персональних даних у логах/console. Дані в тестах — вигадані.
- Перевірка фронтенду: `npm run format:check && npm run test:ci && npm run typecheck && npm run build`
  (у `frontend/`). Бекенду: `npx tsc --noEmit -p tsconfig.json && npm run lint && npx vitest run` (у `backend/`).

## Review Focus

1. Юрособа без транспорту й без реквізитів: усі сторінки відкриваються, показують порожній стан із дією, «Відомість ВТО»
   показує «нульову» відомість і банер; ТЦК не обрано → «Зареєструвати лист» показує помилку поля, а не 500/порожньо.
2. Головний адміністратор із кількома юрособами: без обраної юрособи сторінки просять обрати її (як інші сторінки з
   `app-legal-entity-filter`), а не шлють запит з порожнім id.
3. Держномер-дубль (409) і кирилиця/латиниця — повідомлення бекенду показується біля поля, діалог не закривається.
4. Дата «Станом на» в майбутньому або порожня — бекенд 400; сторінка показує повідомлення, не падає.
5. Позначка «водій» знята з працівника, закріпленого за транспортом — у таблиці транспорту він лишається, але з міткою
   «не позначений водієм»; у відомості рядок усе одно з людиною (так рахує бекенд) — тест на мітку.

---

### Task 1: Бекенд — .docx відомості на дату і список водіїв

**Files:**
- Modify: `backend/src/vto/vto.controller.ts`, `backend/src/vto/vto.service.ts`
- Modify: `backend/src/shared/interfaces/vto.interface.ts` (додати `VtoDriverView`)
- Test: `backend/src/vto/vto.service.spec.ts` (або наявний spec сервісу), `backend/src/vto.e2e.spec.ts`

**Interfaces:**
- Produces: `GET /api/legal-entities/:id/vto/statement/docx?date=YYYY-MM-DD` → .docx (`buildVtoStatement` зі знімка
  `preview(date)`, файл `Відомість ВТО <entityShortName> <date>.docx`, аудит EXPORT лише з id).
- Produces: `GET /api/legal-entities/:id/vto/drivers` → `VtoDriverView[]`:
  `{ id: string; fullName: string; rank: string; vos: string; liable: boolean; vehicleIds: string[] }` — працюючі
  сьогодні працівники юрособи з `isDriver = true`, за прізвищем.

- [ ] Step 1: e2e/сервісні тести: docx → 200 + content-type docx, бухгалтер 403, чужа юрособа 404; drivers → лише
  `isDriver` і не звільнені, `vehicleIds` — закріплений незнятий транспорт.
- [ ] Step 2: реалізувати; доступ і аудит — як у наявних методах контролера.
- [ ] Step 3: `npx tsc …`, `npm run lint`, `npx vitest run` — усе зелене. Commit `vto: statement docx and drivers endpoints`.

### Task 2: Фронтенд — фундамент (інтерфейси, сервіс, константи, листи, маршрути, меню)

**Files:**
- Create: `frontend/src/app/shared/interfaces/vto.interface.ts` (дзеркало бекенд-типів: `VtoVehicleView`,
  `VtoSettingsView`, `VtoContact`, `VtoContainers`, `VtoContainerCounts`, `VtoRepairRow`, `VtoPreview`,
  `VtoStatementSnapshot`, `VtoWarning`, `VtoDeadlineView`, `VtoStatementSummary`, `VtoDriverView`, `VtoVehicleInput`)
- Create: `frontend/src/app/shared/services/vto.service.ts`, `frontend/src/app/shared/constants/vto.constants.ts`,
  `frontend/src/app/shared/utils/vto.utils.ts` (+ `.spec.ts`)
- Create: `frontend/src/app/pages/vto/vto.routes.ts`, `frontend/src/app/pages/vto/resolvers/vto.resolvers.ts`
- Modify: `app.routes.ts` (шлях `vto`), `pages/reports/reports.routes.ts` (шлях `vto`), `layout/shell/shell.component.ts`
  (група «Транспорт (ВТО)» між «Робота» і «Звітність»: «Транспорт і техніка» `/vto/vehicles` icon `truck`/найближча
  з `UiIconName`, «Реквізити відомості» `/vto/requisites`, «Тара та ремонт» `/vto/equipment`; у «Звітність» після
  витягів — «Відомість ВТО» `/reports/vto` icon `file`)
- Modify: `shared/interfaces/letter.interface.ts` (`LetterType` + `'VTO_STATEMENT'`, `LetterParams.vtoSummary?`),
  `shared/constants/letter.constants.ts` (`VTO_STATEMENT: 'Відомість ВТО (Дод. 1)'`),
  `shared/constants/letters-table.constants.ts` (`VTO_STATEMENT: 'Відомість ВТО'`), фільтр типів у списку листів.

**Interfaces (Produces):**
- `VtoService` (providedIn root): `vehicles(entityId)`, `createVehicle(entityId, input)`, `updateVehicle(entityId, id,
  patch)`, `deleteVehicle(entityId, id)`, `settings(entityId)`, `saveSettings(entityId, s)`, `preview(entityId, date)`,
  `deadline(entityId)`, `drivers(entityId)`, `statementDocxUrl(entityId, date)`, `createLetter({ legalEntityId,
  reportDate, date?, number? })` → `POST api/letters/vto`; список відомостей — `LettersService.list` з фільтром
  `type: 'VTO_STATEMENT'` (перевірити наявний фільтр).
- `vto.constants.ts`: `VTO_VEHICLE_TYPES` (Легковий автомобіль, Вантажний автомобіль, Автобус, Спеціальний автомобіль,
  Мотоцикл, Причіп, Напівпричіп, Трактор, Тракторний причіп, Інша техніка), `VTO_CONDITIONS` (справний, потребує
  поточного ремонту, потребує середнього ремонту, потребує капітального ремонту, непридатний), `VTO_CONTACT_ROLES`
  з підписами форми, `VTO_NAV_TITLES`.
- `vto.utils.ts`: `formatThousands(value: number | null): string` («412,5», null → «—»), `conditionTone(c): 'ok' |
  'warning' | 'danger'`, `deadlineText(d: VtoDeadlineView): { heading: string; text: string } | null` (sent → null;
  20-те у вихідний → «… радимо подати до <день тижня> <дата>»), `containersTotal(c: VtoContainerCounts): number`
  (сума бочок).
- Резолвери: `vtoEntityResolver` (обрана юрособа з query `entity` / юрособа користувача; немає — `null`, сторінка
  просить обрати), дані сторінок — через сервіс.

- [ ] Step 1: spec для `vto.utils` (числа з комою, тони, тексти строку для 20.12.2026-неділя → «п’ятниці 18.12.2026»,
  sent → null, сума бочок).
- [ ] Step 2: реалізувати; маршрути вантажать компоненти-заглушки, які заміняться в Task 3–6.
- [ ] Step 3: перевірка фронтенду (Global Constraints). Commit `vto: frontend foundation, nav, letter type`.

### Task 3: Сторінка «Транспорт і техніка» + діалог транспорту (макети vto-1, vto-2)

**Files:** Create `frontend/src/app/pages/vto/vehicles/vehicles.component.{ts,html,spec.ts}`,
`frontend/src/app/pages/vto/vehicle-dialog/vehicle-dialog.component.{ts,html,spec.ts}`.

- Таблиця: №, Тип, Марка, Держномер (mono), Технічний стан (pill за `conditionTone`), Рік, Вартість тис. грн
  (`formatThousands`), Закріплений працівник (ім’я-посилання на картку + «звання · ВОС · військовозобов’язаний/ні» з
  `drivers`; якщо працівник не в `drivers` — мітка «не позначений водієм»), ⋯ меню: Редагувати / Зняти з обліку (діалог
  з датою → PATCH `disposedAt`) / Видалити (confirm-host).
- Прапорець «Показати зняті з обліку (N)»; кнопка «Додати транспорт»; банер строку (`deadlineText`) з кнопкою «До
  відомості» → `/reports/vto`; три картки: водіїв, з них військовозобов’язаних, без закріпленого транспорту (з `drivers`).
- Діалог: поля за макетом vto-2 (тип і стан — `ui-select` з можливістю вписати своє, якщо `ui-select` не вміє —
  `ui-suggest-input`), «На балансі з» (`acquiredAt`), закріплений працівник — лише з `drivers`; помилки бекенду (409
  держномер, валідація) — біля полів, діалог не закривається.
- Порожній стан: «Транспорту ще немає — відомість буде «нульовою»» + «Додати транспорт».
- Tests: рендер рядків і мітки «не позначений водієм»; відкриття діалогу; 409 показується біля держномера; порожній стан.
- Commit `vto: vehicles page`.

### Task 4: Сторінки «Реквізити відомості» і «Тара та ремонт» (макети vto-3, vto-4)

**Files:** Create `frontend/src/app/pages/vto/requisites/requisites.component.{ts,html,spec.ts}`,
`frontend/src/app/pages/vto/equipment/equipment.component.{ts,html,spec.ts}`.

- Реквізити: ТЦК (`ui-select` з довідника ТЦК, як в інших місцях), форма власності, гараж (порожньо → підказка
  «відсутній»), телефон оповіщення (`ui-phone-input`, якщо так зроблено для телефонів в інших формах), таблиця 3
  контактів (HEAD/DEPUTY/HR; посада, ПІБ, службовий тел., адреса, контактний тел.); «Зберегти реквізити» (busy), toast.
- Тара: 2×6 числових полів (наявність/призначено), «усього» бочок рахується; ремонт: рядки з «Додати рядок» і
  «Видалити» в ⋯; одна кнопка «Зберегти» (PUT settings цілком — бекенд приймає повний об’єкт).
- Tests: збереження шле повний об’єкт; «усього» бочок; порожні числа → 0.
- Commit `vto: requisites and equipment pages`.

### Task 5: «Відомість ВТО» у «Звітності» + діалог реєстрації листа (макети vto-5, vto-6)

**Files:** Create `frontend/src/app/pages/reports/vto/vto-report.component.{ts,html,spec.ts}`, resolver у
`pages/reports/resolvers/report.resolvers.ts` (`vtoReportResolver`: preview + deadline на `?date=&entity=`).

- Шапка як «Відомість оперативного обліку»: «Станом на» (`ui-date-input`, змінює `?date`), `app-legal-entity-filter`,
  «.docx» (`statementDocxUrl`), «Зареєструвати лист».
- Банер строку; 4 картки (транспорт, водіїв, з них в/з, адресат + «змінити в реквізитах» → `/vto/requisites`);
  попередження preview (крім `NO_TCK` — його показати як помилку з посиланням на реквізити); таблиця розділу 5 з
  об’єднаним заголовком «Інформація про громадянина»; примітка про розділи 4/6/7; «Зареєстровані відомості» — листи
  `VTO_STATEMENT` юрософи: номер (посилання на лист), дата, станом на, ТЦК, транспорт, водіїв / в/з (`vtoSummary`),
  статус (`app-letter-status` + `app-delivery-line`), ⋯ як у списку листів (відкрити, документ, опис ф107, для пошти,
  позначити надісланим — переюзати наявні дії/сервіси листів).
- Діалог «Зареєструвати лист з відомістю ВТО»: дата листа, номер (порожньо — авто), підсумок; після створення —
  перехід на сторінку листа (як після реєстрації оперативної відомості).
- Tests: таблиця з прочерками для рядка без людини; `NO_TCK` блокує реєстрацію; створення листа шле
  `reportDate` = дата сторінки.
- Commit `vto: statement report page`.

### Task 6: Картка працівника — «Водій (оператор, машиніст)» (макет vto-7)

**Files:** Modify `shared/interfaces/employee.interface.ts`, `employee-form.interface.ts`,
`shared/utils/employee-form.utils.ts` (дефолт `isDriver: false`, ключ змін — поруч із військовою службою),
`shared/constants/employee-form.constants.ts` (`isDriver: { tab: 'work', label: 'Водій (оператор, машиніст)' }` — назва
вкладки як у файлі), `pages/employees/employee-form/employee-form.component.html` (блок «Військово-транспортний
обов’язок» між «Посади» і «Звільнення»: `ui-checkbox` з підказкою з макета; якщо працівник закріплений за транспортом —
рядок «Закріплений транспорт: …» з `VtoService.vehicles` фільтром по `driverEmployeeId`),
`pages/employees/employee-detail/employee-detail.component.ts` (рядок «Водій (оператор, машиніст)»: так/ні),
`shared/constants/employee-import.constants.ts` (`{ key: 'isDriver', label: 'Водій (оператор, машиніст)', kind: 'bool' }`
— як у бекенд-імпорті), підписи історії/версій картки, якщо фронт тримає власні підписи полів.

- Tests: форма шле `isDriver`; деталі показують рядок; підпис поля в історії змін.
- Commit `vto: employee driver flag`.

### Task 7: Інтеграційна перевірка й скріншоти

- [ ] Повна перевірка фронтенду й бекенду (Global Constraints) — усе зелене, `format:check` чистий.
- [ ] Запустити бекенд+фронтенд локально на тестовій БД, пройти: реквізити → 2 одиниці транспорту → водій у картці →
  «Відомість ВТО» → .docx → лист → опис/пакет; знімки екранів 1440px кожної сторінки для Андрія.
