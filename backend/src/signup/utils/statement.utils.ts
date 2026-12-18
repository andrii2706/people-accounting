import type { PdfDocumentInput } from '../../shared/interfaces/pdf.interface.js';
import type { SignupStatementInput } from '../../shared/interfaces/signup.interface.js';

const KYIV = 'Europe/Kyiv';

/**
 * The statement the head of a company signs. It names the code, the e-mail and a unique number, so a signature
 * of one statement cannot be used for another sign-up. Rendered once as PDF; the stored bytes are what is signed.
 */
export function buildStatement(s: SignupStatementInput): PdfDocumentInput {
  const at = s.createdAt.toLocaleString('uk-UA', {
    timeZone: KYIV,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const p = (text: string) => ({ type: 'paragraph' as const, text });
  return {
    title: 'ЗАЯВА',
    blocks: [
      p('про реєстрацію юридичної особи в застосунку «Військовий облік»'),
      { type: 'gap' },
      p(`Код за ЄДРПОУ: ${s.edrpou}`),
      p(`Робоча електронна пошта керівника: ${s.email}`),
      { type: 'gap' },
      p(
        'Прошу зареєструвати юридичну особу з указаним кодом і надіслати тимчасовий пароль на вказану пошту. ' +
          'Підписуючи цю заяву кваліфікованим електронним підписом, підтверджую, що я є керівником цієї ' +
          'юридичної особи за даними Єдиного державного реєстру, і даю згоду на обробку моїх персональних ' +
          'даних для реєстрації та роботи в застосунку.',
      ),
      { type: 'gap' },
      p(`Номер заяви: ${s.id}`),
      p(`Сформовано: ${at} (Київ)`),
      {
        type: 'signature',
        party: `Заявник: юридична особа, код за ЄДРПОУ ${s.edrpou}`,
        signer: 'Керівник (за кваліфікованим сертифікатом)',
      },
    ],
  };
}
