import type { SecurityEventsPage } from '../../../shared/interfaces/security.interface';
import { SecurityService } from '../../../shared/services/security.service';
import { renderPage } from '../../../testing/page.testing';
import { SecurityComponent } from './security.component';

/** One fictional event of the journal. */
const PAGE: SecurityEventsPage = {
  total: 1,
  items: [
    {
      id: 'e1',
      kind: 'NEW_DEVICE',
      level: 'WARN',
      title: '',
      userId: 'u1',
      userName: 'Кадровик Вигаданий',
      legalEntityId: 'le1',
      ip: '127.0.0.1',
      device: 'Firefox · Linux',
      details: {},
      notified: true,
      createdAt: '2026-11-28T10:00:00Z',
    },
  ],
};

describe('SecurityComponent — журнал безпеки', () => {
  it('короткі заголовки журналу — повний текст у підказці; дій у рядках немає', async () => {
    const api = { events: vi.fn(async () => PAGE), trace: vi.fn() };
    const { el, fixture, update } = renderPage(SecurityComponent, {
      providers: [{ provide: SecurityService, useValue: api }],
    });
    await fixture.whenStable();
    update();
    const titles = Object.fromEntries(
      [...el.querySelectorAll('thead th')].map((th) => [
        th.textContent?.trim(),
        th.getAttribute('title'),
      ]),
    );
    expect(titles).toMatchObject({
      Хто: 'Обліковий запис',
      Звідки: 'IP-адреса і пристрій',
      Лист: 'Лист керівникам про подію',
    });
    expect(el.querySelector('tbody')?.textContent).toContain('Кадровик Вигаданий');
    expect(el.querySelectorAll('tbody ui-button, tbody button')).toHaveLength(0);
  });
});
