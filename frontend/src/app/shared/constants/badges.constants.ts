import type { DutyCategory } from '../interfaces/dictionary.interface';
import type { InboxKind } from '../interfaces/inbox.interface';
import type { LetterStatus } from '../interfaces/letter.interface';
import type {
  KepOcspStatus,
  KepStatus,
  SignatureVerification,
} from '../interfaces/signature.interface';
import type { BadgeStyle } from '../interfaces/ui.interface';

/** Badge of the registration category (військовозобов’язаний, резервіст, призовник). */
export const DUTY_CATEGORY_BADGES: Record<DutyCategory, BadgeStyle> = {
  LIABLE: { label: 'Військовозобов’язаний', cls: 'bg-brand-100 text-brand-700' },
  RESERVIST: { label: 'Резервіст', cls: 'bg-info/10 text-info' },
  CONSCRIPT: { label: 'Призовник', cls: 'bg-warning/10 text-warning' },
};

/** Badge of a letter status. */
export const LETTER_STATUS_BADGES: Record<LetterStatus, BadgeStyle> = {
  DRAFT: { label: 'Чернетка', cls: 'bg-sunken text-muted' },
  SENT: { label: 'Надіслано', cls: 'bg-ok/10 text-ok' },
};

/** Section titles of the notification list. */
export const INBOX_KIND_LABELS: Record<InboxKind, string> = {
  QUOTA: 'Квота бронювання',
  APPROVAL: 'Потрібне рішення',
  DEADLINE: 'Строки',
  TCK: 'Повідомлення ТЦК',
  CARD: 'Дані картки',
  DUTY: 'Обов’язки роботодавця',
};

/**
 * Badge of the full KEP check of a letter signature — the same meaning as in the sign-up and the offer.
 * NOT_CHECKED has no badge of its own: the structure check below is shown.
 */
export const KEP_CHECK_BADGES: Record<Exclude<KepStatus, 'NOT_CHECKED'>, BadgeStyle> = {
  VALID: {
    label: 'Підпис дійсний',
    cls: 'bg-ok/10 text-ok',
    hint: 'Підпис зроблено саме під цей документ, сертифікат видав кваліфікований надавач, і надавач підтвердив його чинність (OCSP).',
  },
  UNKNOWN: {
    label: 'Не вдалося перевірити статус',
    cls: 'bg-warning/10 text-warning',
    hint: 'Підпис зроблено під цей документ, але чинність сертифіката зараз не підтверджено — перевірте ще раз пізніше.',
  },
  INVALID: {
    label: 'Підпис недійсний',
    cls: 'bg-danger/10 text-danger',
    hint: 'Ланцюжок до кваліфікованого надавача або статус сертифіката не пройшли перевірку.',
  },
};

/** What the provider said about the certificate (OCSP). */
export const KEP_OCSP_LABELS: Record<KepOcspStatus, string> = {
  GOOD: 'чинний',
  REVOKED: 'відкликано',
  UNAVAILABLE: 'надавач не відповів',
};

/** Badge of the structure check — shown only when the full KEP check is not possible (never «Підпис дійсний»). */
export const SIGNATURE_VERIFICATION_BADGES: Record<SignatureVerification, BadgeStyle> = {
  VALID: {
    label: 'Документ збігається',
    cls: 'bg-info/10 text-info',
    hint: 'Підпис зроблено саме під цей документ і перевірено криптографічно. Ланцюжок до кваліфікованого надавача і статус сертифіката перевіряйте на сервісі ЦЗО.',
  },
  DIGEST_MATCH: {
    label: 'Документ збігається',
    cls: 'bg-info/10 text-info',
    hint: 'Підпис зроблено саме під цей документ. Підпис ДСТУ 4145 і статус сертифіката остаточно перевіряє сервіс ЦЗО.',
  },
  UNVERIFIED: {
    label: 'Не перевірено',
    cls: 'bg-warning/10 text-warning',
    hint: 'Алгоритм не підтримується сервером — перевірте підпис на сервісі ЦЗО.',
  },
};
