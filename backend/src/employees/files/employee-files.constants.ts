/** Copies of the military registration documents (п. 37, 38): PDF / JPEG / PNG up to 5 MB, at most 10 per employee. */
export const EMPLOYEE_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const EMPLOYEE_FILES_MAX = 10;
export const EMPLOYEE_FILE_MIME = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png' } as const;

export const EMPLOYEE_FILE_KINDS = ['VOD_COPY'] as const;

export const EMPLOYEE_FILE_NOT_FOUND = 'Файл не знайдено';
export const EMPLOYEE_FILE_PICK = 'Оберіть файл: скан PDF або фото JPG / PNG військово-облікового документа';
export const EMPLOYEE_FILE_TOO_BIG = 'Файл більший за 5 МБ';
export const EMPLOYEE_FILE_TOO_MANY = `До картки можна додати не більше ${EMPLOYEE_FILES_MAX} файлів`;
export const EMPLOYEE_FILE_DUPLICATE = 'Цей файл уже додано до картки';
export const EMPLOYEE_FILE_BROKEN = 'Цілісність файлу порушено — зверніться до адміністратора';
export const EMPLOYEE_FILE_DEFAULT_NAME = 'копія ВОД';

/** The journal: the files of a card are recorded under this entity — ids only, never the name of a file. */
export const EMPLOYEE_FILE_AUDIT_ENTITY = 'employee-file';

/** «Опис справи»: the case of the copies kept with the lists and the case of the removed (п. 37, 38). */
export const CASE_INVENTORY_TITLE = 'ОПИС';
export const CASE_INVENTORY_LISTS_SUBJECT =
  'копій військово-облікових документів, що зберігаються у справі разом зі списками персонального військового обліку (п. 37 Порядку організації та ведення військового обліку призовників, військовозобов’язаних та резервістів)';
export const CASE_INVENTORY_REMOVED_SUBJECT =
  'копій військово-облікових документів призовників, військовозобов’язаних та резервістів, знятих з військового обліку (п. 38 Порядку організації та ведення військового обліку призовників, військовозобов’язаних та резервістів)';
export const CASE_INVENTORY_HEADERS = [
  '№ з/п',
  'Прізвище, власне ім’я та по батькові (за наявності)',
  'Найменування документа',
  'Кількість копій',
  'Примітка',
] as const;
export const CASE_INVENTORY_NO_GROUP = 'Група списку не визначена (вкажіть звання в картці)';
export const CASE_INVENTORY_EMPTY = 'Копій немає';
export const CASE_INVENTORY_ONE_ENTITY = 'Опис справи формується для однієї юридичної особи — оберіть її у фільтрі';
