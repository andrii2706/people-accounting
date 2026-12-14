import type { ListItemLabels } from '../../shared/interfaces/common.interface.js';

export const ORGANIZATION_LABELS: Record<string, string> = {
  fullName: 'Повна назва',
  nameLocative: 'Назва в місцевому відмінку',
  shortName: 'Скорочена назва',
  edrpou: 'Код ЄДРПОУ',
  address: 'Адреса',
  postalCode: 'Поштовий індекс',
  phone: 'Телефон',
  email: 'Email',
  headPosition: 'Посада керівника',
  headName: 'ПІБ керівника',
  letterNumberPrefix: 'Префікс номера листа',
  alertDays: 'Попереджати за, днів',
  notifyDeadlineDays: 'Строк повідомлення ТЦК, днів',
  reservationQuota: 'Квота бронювання',
  reservationQuotaBasis: 'Підстава квоти',
  mobilizationUntil: 'Мобілізація до',
  mobilizationDecree: 'Указ про мобілізацію',
  notifyEmails: 'Додаткові email для нагадувань',
};

export const LEGAL_ENTITY_LABELS: Record<string, string> = {
  fullName: 'Повна назва',
  nameLocative: 'Назва в місцевому відмінку',
  shortName: 'Скорочена назва',
  edrpou: 'Код ЄДРПОУ',
  address: 'Адреса',
  postalCode: 'Поштовий індекс',
  phone: 'Телефон',
  email: 'Email',
  letterNumberPrefix: 'Префікс номера листа',
  headPosition: 'Посада керівника',
  headName: 'Керівник (ПІБ)',
  responsibleName: 'Відповідальний за військовий облік',
  responsiblePosition: 'Посада відповідального',
  responsiblePhone: 'Телефон відповідального',
  responsibleUserId: 'Користувач системи',
  reservationQuotaPercent: 'Квота бронювання, %',
  reservationQuotaDocName: 'Документ про критичність',
  reservationQuotaAuthority: 'Орган, що видав документ',
  reservationQuotaDocDate: 'Дата документа',
  reservationQuotaDocNumber: 'Номер документа',
  reservationQuotaValidUntil: 'Критичність до (включно)',
  notifyEmails: 'Додаткові email для нагадувань',
};

export const LETTERHEAD_SETTINGS_LABELS: Record<string, string> = {
  enabled: 'Бланк у листах',
  font: 'Шрифт',
  titleSize: 'Розмір назви',
  textSize: 'Розмір реквізитів',
  titleBold: 'Назва жирним',
  titleAlign: 'Вирівнювання назви',
  title: 'Назва на бланку',
  customTitle: 'Своя назва',
  showAddress: 'Адреса',
  showCode: 'Код ЄДР',
  showPhone: 'Телефон',
  showEmail: 'Email',
  extraLine: 'Додатковий рядок',
  rule: 'Лінія під бланком',
};

export const LABEL_SETTINGS_LABELS: Record<string, string> = {
  mode: 'Що друкуємо',
  font: 'Шрифт',
  titleSize: 'Розмір «Відправник/Отримувач»',
  nameSize: 'Розмір назви',
  addressSize: 'Розмір адреси',
  postalSize: 'Розмір індексу',
  phoneSize: 'Розмір телефону',
  nameBold: 'Назва жирним',
  postalBold: 'Індекс жирним',
  align: 'Вирівнювання',
  showTitles: 'Підписи блоків',
  titleStyle: 'Підписи: Укрпошта чи класичні',
  postalStyle: 'Індекс',
  lineOrder: 'Порядок рядків',
  partyOrder: 'Порядок блоків',
  showPhone: 'Телефон',
  postalPrefix: 'Слово «Індекс:»',
  layout: 'Компонування наклейки',
  columns: 'Наклейок у рядку',
  labelWidthMm: 'Ширина наклейки, мм',
  labelHeightMm: 'Висота наклейки, мм',
  gapMm: 'Проміжок між наклейками, мм',
  marginTopMm: 'Відступ згори, мм',
  marginLeftMm: 'Відступ зліва, мм',
  paddingMm: 'Поле всередині наклейки, мм',
  cutBorder: 'Рамка для розрізання',
  envelope: 'Формат конверта',
  senderXMm: 'Відправник: зліва, мм',
  senderYMm: 'Відправник: згори, мм',
  senderWidthMm: 'Відправник: ширина, мм',
  recipientXMm: 'Отримувач: зліва, мм',
  recipientYMm: 'Отримувач: згори, мм',
  recipientWidthMm: 'Отримувач: ширина, мм',
  declaredValue: 'Опис вкладення: оголошена цінність рядка, грн',
};

export const PERSON_ACCESS_LABELS: Record<string, string> = {
  fullName: 'Ім’я та ПРІЗВИЩЕ',
  position: 'Посада',
  phone: 'Телефон',
  email: 'Email (логін)',
  role: 'Роль',
  revokePrevious: 'Скасувати доступ попереднього',
};

export const EXTERNAL_NOTICE_LABELS: Record<string, string> = {
  employeeId: 'Працівник',
  number: 'Вихідний номер',
  date: 'Дата листа',
  changeType: 'Тип повідомлення',
  effectiveDate: 'Дата зміни',
  tckId: 'ТЦК та СП',
  description: 'Зміст',
  changeIds: 'Зміни в черзі',
};

export const USER_LABELS: Record<string, string> = {
  email: 'Email',
  fullName: 'ПІБ',
  role: 'Роль',
  password: 'Пароль',
  isActive: 'Активний',
  notify: 'Нагадування на email',
};

export const AUTH_LABELS: Record<string, string> = {
  email: 'Email',
  password: 'Пароль',
  currentPassword: 'Поточний пароль',
  newPassword: 'Новий пароль',
  /** Raised by the service (a unique code), not by a request class. */
  edrpou: 'Код ЄДРПОУ',
};

export const TCK_LABELS: Record<string, string> = {
  name: 'Назва ТЦК',
  nameGenitive: 'Назва в родовому відмінку',
  address: 'Адреса',
  postalCode: 'Поштовий індекс',
  phone: 'Телефон',
  email: 'Email',
  items: 'Записи',
};

/** Fields of the lists inside the employee card (`militaryDocuments.0.number` → «Документ 1 — Номер»). */
export const LIST_ITEM_LABELS: Record<string, ListItemLabels> = {
  militaryDocuments: {
    title: 'Військово-обліковий документ',
    fields: {
      type: 'Тип',
      series: 'Серія',
      number: 'Номер',
      issuedBy: 'Ким виданий',
      issuedAt: 'Дата видачі',
      generatedDate: 'Дата формування',
      generatedTime: 'Час формування',
    },
  },
  familyMembers: {
    title: 'Член сім’ї',
    fields: {
      relation: 'Ступінь спорідненості',
      lastName: 'Прізвище',
      firstName: 'Ім’я',
      middleName: 'По батькові',
      birthDate: 'Дата народження',
    },
  },
  positions: {
    title: 'Посада',
    fields: {
      position: 'Посада',
      department: 'Підрозділ',
      since: 'З дати',
      orderDocName: 'Документ',
      orderNumber: 'Номер',
      orderDate: 'Дата документа',
    },
  },
  educations: {
    title: 'Освіта',
    fields: {
      level: 'Рівень',
      institution: 'Навчальний заклад',
      specialty: 'Спеціальність',
      document: 'Документ',
      documentDate: 'Дата документа',
    },
  },
  changeMeta: { title: 'Зміни', fields: { effectiveDate: 'Діють з', basis: 'Підстава' } },
  contacts: {
    title: 'Керівник для оповіщення',
    fields: {
      role: 'Хто',
      position: 'Посада',
      fullName: 'Прізвище, ім’я, по батькові',
      officePhone: 'Службовий телефон',
      address: 'Місце проживання',
      mobilePhone: 'Контактний телефон',
    },
  },
  containers: {
    title: 'Тара та заправний інвентар',
    fields: {
      available: 'Наявність',
      assigned: 'Призначено',
      barrels100to150: 'Бочки 100–150 л',
      barrels200to250: 'Бочки 200–250 л',
      barrels300to350: 'Бочки 300–350 л',
      barrels400to500: 'Бочки 400–500 л',
      canisters: 'Каністри',
      handPumps: 'Ручні насоси',
    },
  },
  repairs: {
    title: 'Ремонтні можливості, рядок',
    fields: {
      specialization: 'Спеціалізація',
      vehiclesCapital: 'Автомобілі — капітальний ремонт',
      vehiclesMedium: 'Автомобілі — середній ремонт',
      engines: 'Двигуни',
      units: 'Агрегати',
      tires: 'Шини',
      repairPlaces: 'Ремонтні місця',
    },
  },
  seller: {
    title: 'Постачальник',
    fields: {
      name: 'Назва',
      code: 'Код ЄДРПОУ',
      ipn: 'ІПН',
      address: 'Адреса',
      iban: 'IBAN',
      bank: 'Банк',
      phone: 'Телефон',
      email: 'Email',
      taxNote: 'Податковий статус',
      vatPayer: 'Платник ПДВ',
      signerName: 'Ім’я підписанта',
      signerPosition: 'Посада підписанта',
    },
  },
};

export const BILLING_LABELS: Record<string, string> = {
  hasDebt: 'Заборгованість',
  amount: 'Сума боргу',
  debtSince: 'Борг з дати',
  paymentContact: 'Контакт для оплати',
};

export const SIGNUP_LABELS: Record<string, string> = {
  edrpou: 'Код ЄДРПОУ',
  email: 'Робочий email',
  consent: 'Згода',
  website: 'Сайт',
  signature: 'Файл підпису',
};

export const SUBSCRIPTION_LABELS: Record<string, string> = {
  plan: 'Тариф',
  note: 'Побажання',
  monthlyPrice: 'Місячний тариф',
  yearlyPrice: 'Річний тариф',
  enterpriseText: 'Опис Enterprise',
  serviceName: 'Назва послуги',
  invoicePrefix: 'Префікс номера',
  dueDays: 'Строк оплати',
  trialDays: 'Пробний період',
  until: 'Пробний період до',
  months: 'Місяців',
  total: 'Сума',
  description: 'Рядок рахунку',
  paidAt: 'Дата оплати',
};

export const ENTITY_DATABASE_LABELS: Record<string, string> = {
  host: 'Адреса сервера',
  port: 'Порт',
  database: 'Назва бази',
  username: 'Користувач',
  password: 'Пароль',
  sslMode: 'Шифрування',
};

export const LIST_SETTINGS_LABELS: Record<string, string> = {
  date: 'Станом на',
  legalEntityId: 'Юридична особа',
  columns: 'Колонки',
  sort: 'Порядок',
  groupBy: 'Групування',
  title: 'Заголовок',
  subtitle: 'Підзаголовок',
  showOutgoing: 'Вихідний номер і дата',
  signers: 'Підписанти',
  position: 'Посада',
  name: 'Ім’я та прізвище',
};

/** «Транспорт (ВТО)»: a vehicle, the settings of the statement, its letter. */
export const VTO_VEHICLE_LABELS: Record<string, string> = {
  type: 'Тип',
  brand: 'Марка',
  plateNumber: 'Номерний знак',
  technicalCondition: 'Технічний стан',
  manufactureYear: 'Рік випуску',
  residualValue: 'Залишкова вартість, тис. грн',
  acquiredAt: 'Є з дати',
  disposedAt: 'Знято з обліку',
  driverEmployeeId: 'Закріплений працівник',
  notes: 'Примітки',
};

export const VTO_SETTINGS_LABELS: Record<string, string> = {
  tckId: 'ТЦК, якому подається відомість',
  ownershipForm: 'Форма власності й галузь',
  garageLocation: 'Гараж (місце зберігання)',
  contacts: 'Керівники для оповіщення',
  alertPhone: 'Телефон для оповіщення',
  containers: 'Тара та заправний інвентар',
  repairs: 'Ремонтні можливості',
};

export const VTO_LETTER_LABELS: Record<string, string> = {
  legalEntityId: 'Юридична особа',
  reportDate: 'Станом на',
  date: 'Дата листа',
  number: 'Вихідний номер',
  tckId: 'ТЦК, якому подається відомість',
};

export const LABELS_BY_REQUEST: Record<string, Record<string, string>> = {
  CreateVtoVehicleDto: VTO_VEHICLE_LABELS,
  UpdateVtoVehicleDto: VTO_VEHICLE_LABELS,
  VtoSettingsDto: VTO_SETTINGS_LABELS,
  CreateVtoLetterDto: VTO_LETTER_LABELS,
  CreateListSnapshotDto: LIST_SETTINGS_LABELS,
  ListSectionSettingsDto: LIST_SETTINGS_LABELS,
  SignupStatementDto: SIGNUP_LABELS,
  SignupSignDto: SIGNUP_LABELS,
  OfferSignDto: SIGNUP_LABELS,
  ChoosePlanDto: SUBSCRIPTION_LABELS,
  BillingSettingsDto: SUBSCRIPTION_LABELS,
  ExtendTrialDto: SUBSCRIPTION_LABELS,
  VendorInvoiceDto: SUBSCRIPTION_LABELS,
  MarkPaidDto: SUBSCRIPTION_LABELS,
  EntityDatabaseDto: ENTITY_DATABASE_LABELS,
  UpdateOrganizationDto: ORGANIZATION_LABELS,
  CreateLegalEntityDto: LEGAL_ENTITY_LABELS,
  UpdateLegalEntityDto: LEGAL_ENTITY_LABELS,
  RegistryLookupDto: LEGAL_ENTITY_LABELS,
  CreateExternalNoticeDto: EXTERNAL_NOTICE_LABELS,
  GrantAccessDto: PERSON_ACCESS_LABELS,
  ChangePersonDto: PERSON_ACCESS_LABELS,
  CreateUserDto: USER_LABELS,
  UpdateUserDto: USER_LABELS,
  LoginDto: AUTH_LABELS,
  ChangePasswordDto: AUTH_LABELS,
  CreateTckDto: TCK_LABELS,
  UpdateTckDto: TCK_LABELS,
  ImportTckDto: TCK_LABELS,
  UpdateBillingDto: BILLING_LABELS,
  LabelSettingsDto: LABEL_SETTINGS_LABELS,
  LetterheadSettingsDto: LETTERHEAD_SETTINGS_LABELS,
};
