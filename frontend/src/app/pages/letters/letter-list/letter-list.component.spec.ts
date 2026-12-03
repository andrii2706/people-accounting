import type { Letter } from '../../../shared/interfaces/letter.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { renderPage } from '../../../testing/page.testing';
import { LetterListComponent } from './letter-list.component';

/** Outgoing letters to fictional TCKs. */
const LETTER = (over: Partial<Letter> = {}): Letter =>
  ({
    id: 'l1',
    number: '15',
    date: '2026-11-20',
    type: 'CHANGE_NOTICE',
    subject: 'Про зміну облікових даних',
    tckId: 't1',
    tck: { id: 't1', name: 'Уявний РТЦК та СП (м. Тестове)' },
    status: 'DRAFT',
    external: false,
    sentAt: null,
    ...over,
  }) as unknown as Letter;

const LETTERS = [LETTER(), LETTER({ id: 'l2', number: '16', external: true, tck: null })];

type State = { letterActions: (l: Letter) => MenuAction[] };

function render() {
  const files = { busy: () => null, download: vi.fn(async () => undefined) };
  const page = renderPage<LetterListComponent, State>(LetterListComponent, {
    inputs: { letters: LETTERS },
    providers: [{ provide: FileDownloadService, useValue: files }],
  });
  return { ...page, files };
}

describe('LetterListComponent — журнал вихідних листів', () => {
  it('короткі заголовки з повним текстом у підказці; ТЦК — коротко, місце другим рядком', () => {
    const { el } = render();
    const th = [...el.querySelectorAll('thead th')].find((h) => h.textContent?.trim() === 'Вих. №');
    expect(th?.getAttribute('title')).toBe('Вихідний номер');
    const tck = el.querySelector('tbody span[title="Уявний РТЦК та СП (м. Тестове)"]');
    expect(tck?.textContent?.trim()).toBe('Уявний РТЦК');
    expect(el.textContent).toContain('м. Тестове');
    expect(el.textContent).toContain('внесено вручну');
  });

  it('дії рядка — у меню: .docx через сервіс файлів; внесений вручну лист — без меню', () => {
    const { el, s, files } = render();
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(el.querySelectorAll('tbody ui-button, tbody a[download]')).toHaveLength(0);
    const actions = s.letterActions(LETTERS[0]);
    expect(actions.map((a) => a.label)).toEqual(['Завантажити .docx']);
    actions[0].run?.();
    expect(files.download).toHaveBeenCalledWith('api/letters/l1/docx', 'lyst.docx');
    expect(s.letterActions(LETTERS[1])).toEqual([]);
  });
});
