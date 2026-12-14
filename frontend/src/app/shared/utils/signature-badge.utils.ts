import { KEP_CHECK_BADGES, SIGNATURE_VERIFICATION_BADGES } from '../constants/badges.constants';
import type {
  LetterSignatureCheck,
  SignatureVerification,
} from '../interfaces/signature.interface';
import type { BadgeStyle } from '../interfaces/ui.interface';

/**
 * The badge of a letter signature: the full KEP check when the server could run it, otherwise the structure check
 * (which never reads «Підпис дійсний» — that means the chain and OCSP, as in the sign-up and the offer).
 */
export function signatureBadge(
  check: LetterSignatureCheck | null,
  verification: SignatureVerification,
): BadgeStyle {
  if (!check || check.status === 'NOT_CHECKED') return SIGNATURE_VERIFICATION_BADGES[verification];
  return KEP_CHECK_BADGES[check.status];
}
