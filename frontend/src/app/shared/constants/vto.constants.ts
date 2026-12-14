import type {
  VtoContactRole,
  VtoContainerCounts,
  VtoDisposalBasis,
  VtoRepairRow,
} from '../interfaces/vto.interface';

/** Page titles of «Транспорт (ВТО)» — the menu, the headers and the command palette use the same words. */
export const VTO_NAV_TITLES = {
  group: 'Транспорт (ВТО)',
  vehicles: 'Транспорт і техніка',
  requisites: 'Реквізити відомості',
  equipment: 'Тара та ремонт',
  report: 'Відомість ВТО',
} as const;

/** Types of vehicles and machinery offered in the form (any other text is accepted by the API). */
export const VTO_VEHICLE_TYPES: string[] = [
  'Легковий автомобіль',
  'Вантажний автомобіль',
  'Автобус',
  'Спеціальний автомобіль',
  'Мотоцикл',
  'Причіп',
  'Напівпричіп',
  'Трактор',
  'Тракторний причіп',
  'Інша техніка',
];

/** Technical conditions, from the best to the worst. */
export const VTO_CONDITIONS: string[] = [
  'справний',
  'потребує поточного ремонту',
  'потребує середнього ремонту',
  'потребує капітального ремонту',
  'непридатний',
];

/** Forms of ownership of point 2: the statement prints «<форма> власність, <галузь>». */
export const VTO_OWNERSHIP_FORMS: { value: string; label: string }[] = [
  { value: 'приватна', label: 'Приватна власність' },
  { value: 'державна', label: 'Державна власність' },
  { value: 'комунальна', label: 'Комунальна власність' },
  { value: 'колективна', label: 'Колективна власність' },
];

/** The longest branch of point 2: with «колективна власність, » in front it stays within the 300 the API accepts. */
export const VTO_INDUSTRY_MAX_LENGTH = 270;

/** The heads of section 4 in the order of the form: its label and the position offered by default. */
export const VTO_CONTACT_ROLES: { role: VtoContactRole; label: string; position: string }[] = [
  { role: 'HEAD', label: 'Директор', position: 'Директор' },
  { role: 'DEPUTY', label: 'Заступник (головний інженер)', position: 'Головний інженер' },
  { role: 'HR', label: 'Кадровик', position: 'Начальник відділу кадрів' },
];

/** The most rows of section 7 the API accepts. */
export const VTO_MAX_REPAIR_ROWS = 20;

/** The largest count the API accepts in sections 6 and 7. */
export const VTO_MAX_COUNT = 100_000;

/** The columns of the containers table in the order of the form (keys of VtoContainerCounts). */
export const VTO_CONTAINER_COLUMNS: { key: keyof VtoContainerCounts; label: string }[] = [
  { key: 'barrels100to150', label: '100–150' },
  { key: 'barrels200to250', label: '200–250' },
  { key: 'barrels300to350', label: '300–350' },
  { key: 'barrels400to500', label: '400–500' },
];

/** The columns of the repair table after the specialization (keys of VtoRepairRow). */
export const VTO_REPAIR_COLUMNS: {
  key: Exclude<keyof VtoRepairRow, 'specialization'>;
  label: string;
}[] = [
  { key: 'vehiclesCapital', label: 'капітальний' },
  { key: 'vehiclesMedium', label: 'середній' },
  { key: 'engines', label: 'двигуни' },
  { key: 'units', label: 'агрегати' },
  { key: 'tires', label: 'автошини' },
  { key: 'repairPlaces', label: 'Машиномісць для ремонту' },
];

/** p. 15 of the Regulation: the TCK is notified within this many days of a vehicle leaving the enterprise. */
export const VTO_DISPOSAL_NOTICE_DAYS = 7;

/** How a vehicle left the enterprise — the choice of «Зняти з обліку» and the notice to the TCK. */
export const VTO_DISPOSAL_BASIS_OPTIONS: { value: VtoDisposalBasis; label: string }[] = [
  { value: 'SOLD', label: 'Продано' },
  { value: 'WRITTEN_OFF', label: 'Списано' },
  { value: 'TRANSFERRED', label: 'Передано' },
];
