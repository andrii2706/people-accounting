import type { LetterDetails } from '../../../shared/interfaces/letter.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { LettersService } from '../../../shared/services/letters.service';
import { renderPage } from '../../../testing/page.testing';
import { LetterDeliveryComponent } from './letter-delivery.component';

/** A letter to the TCK about a fictional person. */
const LETTER = (over: Partial<LetterDetails> = {}) =>
  ({
    id: 'l1',
    number: '15',
    date: '2026-11-20',
    status: 'DRAFT',
    external: false,
    sentAt: null,
    sentMethod: null,
    sentTrack: '',
    receivedNumber: '',
    receivedDate: null,
    proofs: [],
    notices: [],
    changes: [],
    ...over,
  }) as unknown as LetterDetails;

const PROOF = {
  id: 'p1',
  fileName: 'скан зі штампом.pdf',
  mime: 'application/pdf',
  size: 120_000,
  uploadedByName: 'Тестова Олена',
  createdAt: '2026-11-25T09:00:00Z',
};

type State = {
  form: () => { method: string; track: string; sentDate: string };
  methodError: () => string;
  editing: { set: (v: boolean) => void; (): boolean };
  setMethod: (v: string) => void;
  patch: (k: string, v: string) => void;
  markSent: () => Promise<void>;
  saveDelivery: () => Promise<void>;
  cancelEdit: () => void;
  upload: (e: Event) => Promise<void>;
  download: (p: typeof PROOF) => void;
  removeProof: (p: typeof PROOF) => Promise<void>;
};

function render(letter: Partial<LetterDetails> = {}, confirm = true) {
  const letters = {
    markSent: vi.fn(async () => ({})),
    updateDelivery: vi.fn(async () => ({})),
    addProof: vi.fn(async () => PROOF),
    removeProof: vi.fn(async () => undefined),
    proofUrl: (id: string, p: string) => `api/letters/${id}/proofs/${p}`,
  };
  const files = { download: vi.fn(async () => undefined), busy: () => null };
  const page = renderPage<LetterDeliveryComponent, State>(LetterDeliveryComponent, {
    inputs: { letter: LETTER(letter) },
    confirm,
    providers: [
      { provide: LettersService, useValue: letters },
      { provide: FileDownloadService, useValue: files },
    ],
  });
  const changed = vi.fn();
  page.fixture.componentInstance.changed.subscribe(changed);
  return { ...page, letters, files, changed };
}

const fileEvent = (...list: File[]) =>
  ({ target: { files: list, value: 'x' } }) as unknown as Event;

describe('LetterDeliveryComponent — передача в ТЦК', () => {
  it('без способу не позначає; Укрпошта з трек-номером — позначає після підтвердження', async () => {
    const { s, letters, changed, toast, el, update } = render();
    await s.markSent();
    expect(s.methodError()).toContain('Оберіть');
    expect(letters.markSent).not.toHaveBeenCalled();
    s.setMethod('POST');
    s.patch('track', ' RR123456789UA ');
    update();
    expect(el.textContent).toContain('Трек-номер');
    await s.markSent();
    expect(letters.markSent).toHaveBeenCalledWith('l1', { method: 'POST', track: 'RR123456789UA' });
    expect(toast.success).toHaveBeenCalledWith('Позначено як переданий у ТЦК');
    expect(changed).toHaveBeenCalled();
  });

  it('нарочно — без трек-номера; «Залишити» нічого не робить', async () => {
    const { s, letters, update, el } = render({}, false);
    s.setMethod('HAND');
    update();
    expect(el.textContent).not.toContain('Трек-номер');
    await s.markSent();
    expect(letters.markSent).not.toHaveBeenCalled();
  });

  it('переданий лист: спосіб, трек із посиланням, «ще не підтверджено», вхідний № ТЦК', async () => {
    const { s, letters, el, update, changed } = render({
      status: 'SENT',
      sentAt: '2026-11-21T10:00:00Z',
      sentMethod: 'POST',
      sentTrack: 'RR123456789UA',
    });
    expect(el.textContent).toContain('Укрпошта');
    expect(el.querySelector('a[target=_blank]')?.getAttribute('href')).toContain('RR123456789UA');
    expect(el.textContent).toContain('ще не підтверджено');
    expect(el.textContent).toContain('Файлів ще немає');
    s.editing.set(true);
    update();
    s.patch('receivedNumber', '4512');
    s.patch('receivedDate', '2026-11-25');
    await s.saveDelivery();
    expect(letters.updateDelivery).toHaveBeenCalledWith('l1', {
      receivedNumber: '4512',
      receivedDate: '2026-11-25',
    });
    expect(changed).toHaveBeenCalled();
  });

  it('нічого не змінено — форма просто закривається; скасування повертає збережене', async () => {
    const { s, letters } = render({ status: 'SENT', sentMethod: 'HAND', receivedNumber: '7' });
    s.editing.set(true);
    await s.saveDelivery();
    expect(letters.updateDelivery).not.toHaveBeenCalled();
    expect(s.editing()).toBe(false);
    s.editing.set(true);
    s.patch('receivedNumber', '8');
    s.cancelEdit();
    expect(s.editing()).toBe(false);
  });

  it('підтвердження: завантаження, перевірка розміру, скачування, прибрати', async () => {
    const { s, letters, files, toast, changed, el } = render({
      status: 'SENT',
      sentMethod: 'HAND',
      receivedNumber: '7',
      proofs: [PROOF] as never,
    });
    expect(el.textContent).toContain('скан зі штампом.pdf');
    expect(el.textContent).toContain('вх. № 7');
    const pdf = new File(['%PDF-1'], 'скан.pdf', { type: 'application/pdf' });
    await s.upload(fileEvent(pdf));
    expect(letters.addProof).toHaveBeenCalledWith('l1', pdf);
    expect(toast.success).toHaveBeenCalledWith('Підтвердження додано');
    expect(changed).toHaveBeenCalledTimes(1);

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'великий.jpg');
    await s.upload(fileEvent(big));
    expect(toast.error).toHaveBeenCalledWith('«великий.jpg» більший за 5 МБ');
    expect(letters.addProof).toHaveBeenCalledTimes(1);

    letters.addProof.mockRejectedValueOnce(new Error('Цей файл вже додано до листа'));
    await s.upload(fileEvent(pdf));
    expect(toast.error).toHaveBeenCalledTimes(2);

    s.download(PROOF);
    expect(files.download).toHaveBeenCalledWith('api/letters/l1/proofs/p1', PROOF.fileName);
    await s.removeProof(PROOF);
    expect(letters.removeProof).toHaveBeenCalledWith('l1', 'p1');
  });

  it('без права редагування — лише перегляд', () => {
    const { el } = renderPage<LetterDeliveryComponent>(LetterDeliveryComponent, {
      inputs: { letter: LETTER({ status: 'SENT', proofs: [PROOF] as never }) },
      auth: { canEdit: () => false },
      providers: [
        { provide: LettersService, useValue: { proofUrl: () => '' } },
        { provide: FileDownloadService, useValue: { download: vi.fn(), busy: () => null } },
      ],
    });
    expect(el.textContent).toContain('скан зі штампом.pdf');
    expect(el.querySelector('input[type=file]')).toBeNull();
    expect(el.querySelector('ui-icon-button')).toBeNull();
  });
});
