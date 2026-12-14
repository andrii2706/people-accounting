import { TestBed } from '@angular/core/testing';
import type {
  LetterSignature,
  LetterSignatureCheck,
  SigningConfig,
  SigningState,
} from '../../../shared/interfaces/signature.interface';
import { IitSignWidgetService } from '../../../shared/services/iit-sign-widget.service';
import { SignaturesService } from '../../../shared/services/signatures.service';
import { renderPage } from '../../../testing/page.testing';
import { LetterSigningComponent } from './letter-signing.component';

const STATE: SigningState = {
  frozen: true,
  documentSha256: 'a'.repeat(64),
  documentFilename: 'лист.docx',
  documentFrozenAt: '2026-11-20T10:00:00Z',
  signatures: [],
};
const CONFIG = (enabled = true): SigningConfig => ({
  widget: {
    enabled,
    scriptUrl: 'https://widget.example.com/eusign.js',
    frameUrl: 'https://widget.example.com/',
  },
  verifyUrl: 'https://czo.gov.ua/verify',
});

type State = {
  mode: () => string;
  setMode: (m: 'widget' | 'upload') => void;
  shortHash: () => string;
  hasSignatures: () => boolean;
  widgetStage: () => string;
  freeze: () => Promise<void>;
  unfreeze: () => Promise<void>;
  readKey: () => Promise<void>;
  signWithWidget: () => Promise<void>;
  upload: (e: Event) => Promise<void>;
  recheck: (id: string) => Promise<void>;
  rechecking: () => string | null;
};

function render(
  opts: { enabled?: boolean; confirm?: boolean; state?: Partial<SigningState> } = {},
) {
  const signatures = {
    freeze: vi.fn(async () => undefined),
    unfreeze: vi.fn(async () => undefined),
    signingFile: vi.fn(async () => new ArrayBuffer(4)),
    add: vi.fn(async () => undefined),
    recheck: vi.fn(async () => check('VALID')),
    downloadUrl: () => '',
    packageUrl: () => '',
    signingFileUrl: () => '',
    signatureFileUrl: () => '',
  };
  const widget = {
    close: vi.fn(),
    readKey: vi.fn(async () => undefined),
    signDetached: vi.fn(async () => 'MIIB'),
  };
  const page = renderPage<LetterSigningComponent, State>(LetterSigningComponent, {
    inputs: {
      letterId: 'l1',
      letterStatus: 'DRAFT',
      state: { ...STATE, ...opts.state },
      config: CONFIG(opts.enabled ?? true),
    },
    providers: [
      { provide: SignaturesService, useValue: signatures },
      { provide: IitSignWidgetService, useValue: widget },
    ],
    confirm: opts.confirm,
  });
  const changed = vi.fn();
  page.fixture.componentInstance.changed.subscribe(changed);
  return { ...page, signatures, widget, changed };
}

const p7s = (size = 10) =>
  ({
    target: { files: [new File(['x'.repeat(size)], 'підпис.p7s')], value: 'x' },
  }) as unknown as Event;

describe('LetterSigningComponent — КЕП-підпис листа', () => {
  it('віджет за замовчуванням; коротка хеш-сума; зміна способу закриває віджет', () => {
    const { s, widget } = render();
    expect(s.mode()).toBe('widget');
    expect(s.shortHash()).toBe('aaaaaaaa…aaaaaaaa');
    expect(s.hasSignatures()).toBe(false);
    s.setMode('upload');
    expect(s.mode()).toBe('upload');
    expect(widget.close).toHaveBeenCalled();
  });

  it('без віджета — завантаження .p7s; не зафіксовано — без хеша', () => {
    const { s } = render({ enabled: false, state: { frozen: false, documentSha256: null } });
    expect(s.mode()).toBe('upload');
    expect(s.shortHash()).toBe('');
  });

  it('зафіксувати / скасувати фіксацію з підтвердженням', async () => {
    const { s, signatures, toast, changed } = render();
    await s.freeze();
    expect(signatures.freeze).toHaveBeenCalledWith('l1');
    expect(toast.success).toHaveBeenCalledWith('Документ зафіксовано для підпису');
    await s.unfreeze();
    expect(signatures.unfreeze).toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(2);
    signatures.freeze.mockRejectedValueOnce(new Error('x'));
    await s.freeze();
    expect(toast.error).toHaveBeenCalled();
  });

  it('скасувати фіксацію — «Залишити»', async () => {
    const { s, signatures } = render({ confirm: false });
    await s.unfreeze();
    expect(signatures.unfreeze).not.toHaveBeenCalled();
  });

  it('віджет: зчитати ключ і підписати; помилки — повідомлення', async () => {
    const { s, widget, signatures, toast, changed } = render();
    await s.readKey();
    expect(s.widgetStage()).toBe('ready');
    await s.signWithWidget();
    expect(widget.signDetached).toHaveBeenCalledWith(expect.any(Uint8Array));
    expect(signatures.add).toHaveBeenCalledWith('l1', 'MIIB', 'WIDGET');
    expect(toast.success).toHaveBeenCalledWith('Документ підписано');
    expect(changed).toHaveBeenCalled();
    expect(s.widgetStage()).toBe('idle');
    widget.readKey.mockRejectedValueOnce(new Error('Невірний пароль ключа'));
    await s.readKey();
    expect(toast.error).toHaveBeenCalledWith('Невірний пароль ключа');
    widget.readKey.mockRejectedValueOnce('?');
    await s.readKey();
    expect(toast.error).toHaveBeenCalledWith('Не вдалося зчитати ключ');
    widget.signDetached.mockRejectedValueOnce(new Error('Ключ не придатний для підпису'));
    await s.signWithWidget();
    expect(toast.error).toHaveBeenCalledWith('Ключ не придатний для підпису');
    expect(s.widgetStage()).toBe('ready');
  });

  it('завантажити .p7s: завеликий — відмова; інакше — додано', async () => {
    const { s, signatures, toast } = render({ enabled: false });
    await s.upload({ target: { files: [], value: '' } } as unknown as Event);
    await s.upload(p7s(2 * 1024 * 1024));
    expect(toast.error).toHaveBeenCalledTimes(1);
    await s.upload(p7s());
    expect(signatures.add).toHaveBeenCalledWith('l1', expect.any(String), 'UPLOAD');
    expect(toast.success).toHaveBeenCalledWith('Підпис додано');
  });

  it('закриття панелі — закриває віджет', () => {
    const { fixture, widget } = render();
    fixture.destroy();
    expect(widget.close).toHaveBeenCalled();
  });
});

const check = (
  status: LetterSignatureCheck['status'],
  over: Partial<LetterSignatureCheck> = {},
): LetterSignatureCheck => ({
  status,
  level: 'QUALIFIED',
  reason: null,
  note: null,
  signerName: 'Вигаданий Тест',
  provider: 'Тестовий надавач',
  certificateSerial: 'AB12',
  chainOk: true,
  ocspStatus: 'GOOD',
  ocspAt: '2026-12-14T09:00:00Z',
  checkedAt: '2026-12-14T10:00:00Z',
  ...over,
});

const signature = (sigCheck: LetterSignatureCheck | null): LetterSignature => ({
  id: 's1',
  letterId: 'l1',
  documentSha256: 'a'.repeat(64),
  fileSha256: 'b'.repeat(64),
  fileSize: 100,
  method: 'UPLOAD',
  verification: 'VALID',
  uploadedByName: 'Вигаданий Адмін',
  createdAt: '2026-12-14T10:00:00Z',
  check: sigCheck,
  signers: [
    {
      name: 'Вигаданий Тест',
      title: '',
      organization: '',
      edrpou: '',
      drfoMasked: '',
      issuer: 'Тестовий надавач',
      certificateSerial: 'AB12',
      certificateValidFrom: '2026-01-01T00:00:00Z',
      certificateValidTo: '2027-01-01T00:00:00Z',
      signingTime: '2026-12-14T09:00:00Z',
      hasTimestamp: true,
      digestAlgorithm: 'SHA-256',
      signatureAlgorithm: 'ECDSA',
      verification: 'VALID',
      notes: [],
    },
  ],
});

describe('LetterSigningComponent — повна перевірка КЕП підпису', () => {
  /** The rendered panel with one signature (several renders in one test — a fresh TestBed each). */
  const text = (sigCheck: LetterSignatureCheck | null) => {
    TestBed.resetTestingModule();
    const { fixture } = render({ state: { signatures: [signature(sigCheck)] } });
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  };

  it('«Підпис дійсний» — лише коли ланцюжок і OCSP пройдено', () => {
    const valid = text(check('VALID'));
    expect(valid).toContain('Підпис дійсний');
    expect(valid).toContain('Ланцюжок до кваліфікованого надавача: перевірено');
    expect(valid).toContain('Статус сертифіката (OCSP): чинний');
    // ECDSA перевірено криптографічно, але без ланцюжка — не «дійсний»
    expect(text(null)).not.toContain('Підпис дійсний');
    expect(text(check('NOT_CHECKED', { chainOk: null, ocspStatus: null }))).toContain(
      'Документ збігається',
    );
  });

  it('OCSP не відповів — «Не вдалося перевірити статус» з поясненням, а не «недійсний»', () => {
    const unknown = text(
      check('UNKNOWN', {
        ocspStatus: 'UNAVAILABLE',
        ocspAt: null,
        note: 'Надавач не відповів на запит про статус сертифіката (OCSP) — перевірте ще раз пізніше',
      }),
    );
    expect(unknown).toContain('Не вдалося перевірити статус');
    expect(unknown).toContain('Надавач не відповів');
    expect(unknown).not.toContain('Підпис недійсний');
    expect(text(check('INVALID', { ocspStatus: 'REVOKED' }))).toContain('Підпис недійсний');
  });

  it('«Перевірити ще раз»: результат у повідомленні, сторінка оновлюється; помилка — повідомлення', async () => {
    const { s, signatures, toast, changed } = render({
      state: { signatures: [signature(check('UNKNOWN'))] },
    });
    await s.recheck('s1');
    expect(signatures.recheck).toHaveBeenCalledWith('l1', 's1');
    expect(toast.success).toHaveBeenCalledWith('Перевірено: Підпис дійсний');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(s.rechecking()).toBeNull();
    signatures.recheck.mockResolvedValueOnce(check('UNKNOWN', { note: 'OCSP мовчить' }));
    await s.recheck('s1');
    expect(toast.warning).toHaveBeenCalledWith('Не вдалося перевірити статус. OCSP мовчить');
    signatures.recheck.mockResolvedValueOnce(check('INVALID'));
    await s.recheck('s1');
    expect(toast.error).toHaveBeenCalledWith('Підпис недійсний');
    signatures.recheck.mockRejectedValueOnce(new Error('x'));
    await s.recheck('s1');
    expect(toast.error).toHaveBeenCalledTimes(2);
  });
});
