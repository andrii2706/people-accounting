/** Texts of the military transport duty statement (Annex 1 to the Regulation, CMU resolution No. 1921) and its letter. */
import type { VtoContactRole } from '../shared/interfaces/vto.interface.js';

/** An empty cell of the statement. */
export const VTO_DASH = '—';

/** Rows of section 5 printed with dashes when the enterprise has no vehicles. */
export const VTO_EMPTY_VEHICLE_ROWS = 3;

export const VTO_STATEMENT_SUBJECT =
  'про наявність і технічний стан транспортних засобів і техніки, а також про громадян, які працюють на ' +
  'підприємстві, в установі та організації на таких транспортних засобах і техніці';

/** The rows of the contacts table, in the order of the form. */
export const VTO_CONTACT_ROLES: { role: VtoContactRole; label: string }[] = [
  { role: 'HEAD', label: 'Директор (начальник)' },
  { role: 'DEPUTY', label: 'Заступник (головний інженер)' },
  { role: 'HR', label: 'Начальник (працівник) кадрової служби' },
];

export const VTO_CONTACT_HEADERS = [
  'Найменування посади',
  'Прізвище, ім’я та по батькові',
  'Номер службового телефону',
  'Місце проживання чи реєстрації',
  'Номер контактного телефону',
];

export const VTO_ALERT_PHONE_HINT =
  '(номер телефону для оповіщення керівників підприємства, установи, організації у разі проведення заходів з мобілізації)';

export const VTO_VEHICLE_HEADERS = [
  'Порядковий номер',
  'Тип',
  'Марка',
  'Державний номер',
  'Технічний стан',
  'Рік випуску',
  'Залишкова (балансова) вартість, тис. гривень',
];
export const VTO_PERSON_GROUP_HEADER = 'Інформація про громадянина';
export const VTO_PERSON_HEADERS = [
  'прізвище, ім’я та по батькові',
  'рік народження',
  'номер військово-облікової спеціальності',
  'військове звання',
  'місце проживання',
];

export const VTO_CONTAINER_HEADERS = {
  sign: 'Ознака',
  barrels: 'Бочки металеві місткістю, літрів',
  barrelSizes: ['100-150', '200-250', '300-350', '400-500', 'усього'],
  canisters: 'Каністри',
  pumps: 'Ручні паливні насоси',
  available: 'Наявність',
  assigned: 'Призначено',
};

export const VTO_REPAIR_HEADERS = {
  specialization: 'Спеціалізація',
  capacity: 'Ремонтні можливості на рік, одиниць',
  vehicles: 'транспортні засоби',
  capital: 'капітальний ремонт',
  medium: 'середній ремонт',
  engines: 'двигуни',
  units: 'агрегати',
  tires: 'автошини',
  places: 'Кількість машиномісць для ремонту на підприємстві',
};

export const VTO_SECTIONS = {
  name: '1. Найменування підприємства, установи, організації',
  ownership: '2. Форма власності та галузева належність підприємства, установи, організації',
  location: '3. Місцезнаходження підприємства, установи, організації',
  garage: '4. Фактичне місцезнаходження гаража (місце зберігання транспортних засобів і техніки)',
  vehicles:
    '5. Список транспортних засобів і техніки, у тому числі автомобільних (тракторних) причепів, та закріплених за ' +
    'ними громадян:',
  containers: '6. Наявність металевої тари та заправного інвентаря:',
  repairs: '7. Ремонтні можливості підприємства, установи, організації',
  drivers: 'Наявність водіїв (операторів, машиністів), які працюють на підприємстві, в установі, організації:',
};

/** Section 4 when there is no garage. */
export const VTO_NO_GARAGE = 'відсутній';
/** The drivers total when there are none. */
export const VTO_NO_DRIVERS = 'відсутні';

export const VTO_SIGN_HINTS = {
  position: '(найменування посади керівника)',
  signature: '(підпис)',
  name: '(прізвище, ініціали)',
};

export const VTO_LETTER_SUBJECT = `Щодо подання відомості ${VTO_STATEMENT_SUBJECT}`;

export const VTO_LETTER_BODY =
  'У відповідності до п. 15 Положення про військово-транспортний обов’язок, затвердженого Постановою Кабінету ' +
  'Міністрів України від 28 грудня 2000 року № 1921, надсилаємо інформацію про наявність транспортних засобів і ' +
  'техніки, їх технічний стан, а також про громадян, які працюють на підприємствах, в установах та організаціях на ' +
  'таких транспортних засобах і техніці, за формою згідно з додатком 1 до ПКМУ від 28 грудня 2000 року № 1921 ' +
  '(Відомість додається).';

/** The parts of the «Додатково повідомляємо…» sentence. */
export const VTO_NOTE_PARTS = {
  noVehicles: 'не володіє транспортними засобами',
  noRepairBase: 'не володіє матеріально-технічною базою для обслуговування транспортних засобів',
  noLiableDrivers: (genitive: string) =>
    `в штаті ${genitive} відсутні військовозобов’язані водії (оператори, машиністи)`,
};

/** The short form of the enterprise by the organisational and legal form in its full name (first match wins). */
export const VTO_ORG_FORMS: { match: RegExp; nominative: string; genitive: string }[] = [
  { match: /товариств/u, nominative: 'Товариство', genitive: 'Товариства' },
  { match: /кооператив/u, nominative: 'Кооператив', genitive: 'Кооперативу' },
  { match: /підприємство/u, nominative: 'Підприємство', genitive: 'Підприємства' },
  { match: /установа/u, nominative: 'Установа', genitive: 'Установи' },
  { match: /організація/u, nominative: 'Організація', genitive: 'Організації' },
  { match: /заклад/u, nominative: 'Заклад', genitive: 'Закладу' },
];
export const VTO_ORG_FORM_FALLBACK = { nominative: 'підприємство', genitive: 'підприємства' };
