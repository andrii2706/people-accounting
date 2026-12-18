import { renderPage } from '../../../testing/page.testing';
import { AccountService } from '../../../shared/services/account.service';
import type { OfferPageData } from '../../../shared/interfaces/subscription.interface';
import { TermsComponent } from './terms.component';

const OPEN = {
  id: 'd0000000-0000-4000-8000-000000000001',
  fileName: 'oferta-40000011-2026-11-12.pdf',
  content: btoa('%PDF-'),
};

function data(status: Partial<OfferPageData['status']> = {}): OfferPageData {
  return {
    terms: {
      version: '2026-11-12',
      title: 'Оферта',
      intro: '',
      sections: [],
      seller: { name: 'Постачальник' },
    },
    status: {
      version: '2026-11-12',
      required: true,
      signed: false,
      signedAt: null,
      signerName: '',
      headName: 'Директор Тестенко Тест Тестович',
      entityName: 'ТОВ «Вигадана»',
      canSign: true,
      openDocument: false,
      widget: { enabled: false, scriptUrl: '', frameUrl: '' },
      ...status,
    },
  } as unknown as OfferPageData;
}

function render(d: OfferPageData) {
  const account = { offerDocument: vi.fn(async () => OPEN), signOffer: vi.fn(), forget: vi.fn() };
  const page = renderPage<TermsComponent>(TermsComponent, {
    inputs: { data: d },
    providers: [{ provide: AccountService, useValue: account }],
  });
  return { ...page, account };
}

describe('TermsComponent — the open document survives a reload', () => {
  it('an open document: the page shows it again without forming a new one by a click', async () => {
    const { account, fixture, el } = render(data({ openDocument: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(account.offerDocument).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('oferta-40000011-2026-11-12.pdf');
  });

  it('no open document: nothing is formed until «Підписати оферту КЕП»', async () => {
    const { account, fixture } = render(data());
    await fixture.whenStable();
    expect(account.offerDocument).not.toHaveBeenCalled();
  });

  it('a user who cannot sign never forms it', async () => {
    const { account, fixture } = render(data({ openDocument: true, canSign: false }));
    await fixture.whenStable();
    expect(account.offerDocument).not.toHaveBeenCalled();
  });
});
