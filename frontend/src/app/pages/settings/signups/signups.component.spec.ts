import type { SignupRequestView } from '../../../shared/interfaces/auth.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { renderPage } from '../../../testing/page.testing';
import { SignupsComponent } from './signups.component';

/** Fictional sign-ups: one confirmed (with its legal entity), one refused. */
const row = (over: Partial<SignupRequestView>): SignupRequestView => ({
  id: 's1',
  edrpou: '12345678',
  email: 'head@example.com',
  status: 'APPROVED',
  reason: null,
  reasonText: '',
  signerName: 'Вигаданий Керівник',
  signerDrfoMasked: '12******90',
  signerEdrpou: '12345678',
  signerIssuer: 'Тестовий КНЕДП',
  registryHeadName: 'Вигаданий Керівник',
  kepLevel: 'QUALIFIED',
  ip: '127.0.0.1',
  createdAt: '2026-11-20T10:00:00Z',
  completedAt: '2026-11-20T10:05:00Z',
  legalEntityId: 'le1',
  ...over,
});
const ROWS = [row({}), row({ id: 's2', status: 'REJECTED', legalEntityId: null })];

type State = { signupActions: (r: SignupRequestView) => MenuAction[] };

describe('SignupsComponent — реєстрації компаній', () => {
  it('короткі заголовки з повним текстом у підказці; юрособа — в меню рядка', () => {
    const { el, s } = renderPage<SignupsComponent, State>(SignupsComponent, {
      inputs: { rows: ROWS },
    });
    const head = [...el.querySelectorAll('thead th')].find(
      (th) => th.textContent?.trim() === 'Керівник',
    );
    expect(head?.getAttribute('title')).toBe('Керівник за ЄДР');
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(el.querySelectorAll('tbody a, tbody ui-button')).toHaveLength(0);
    const [open] = s.signupActions(ROWS[0]);
    expect(open).toMatchObject({
      label: 'Відкрити юрособу',
      link: ['/settings/legal-entities', 'le1'],
    });
    expect(s.signupActions(ROWS[1])).toEqual([]);
  });
});
