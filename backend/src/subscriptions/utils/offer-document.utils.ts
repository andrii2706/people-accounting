import type { PdfBlock, PdfDocumentInput } from '../../shared/interfaces/pdf.interface.js';
import type { OfferDocumentInput } from '../../shared/interfaces/subscription.interface.js';

const KYIV = 'Europe/Kyiv';

/**
 * The document the head of the client signs with KEP, as one PDF: the full text of the offer (the version that is
 * accepted) and then the statement of acceptance with the client's details. Rendered once; the stored bytes are
 * what is signed and verified.
 */
export function buildOfferDocument(input: OfferDocumentInput): PdfDocumentInput {
  const { terms, entity } = input;
  const at = input.createdAt.toLocaleString('uk-UA', {
    timeZone: KYIV,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const p = (text: string): PdfBlock => ({ type: 'paragraph', text });
  const head = `${entity.headPosition} ${entity.headName}`.trim();
  return {
    title: terms.title,
    blocks: [
      p(`Редакція від ${terms.version}`),
      { type: 'gap' },
      p(terms.intro),
      ...terms.sections.flatMap((s): PdfBlock[] => [{ type: 'heading', text: s.title }, ...s.paragraphs.map(p)]),
      { type: 'rule' },
      { type: 'heading', text: 'ЗАЯВА ПРО ПРИЙНЯТТЯ (АКЦЕПТ) ПУБЛІЧНОЇ ОФЕРТИ' },
      { type: 'gap' },
      p(`Замовник: ${entity.fullName}`),
      p(`Код за ЄДРПОУ: ${entity.edrpou}`),
      ...(entity.address ? [p(`Місцезнаходження: ${entity.address}`)] : []),
      p(`В особі керівника: ${head}`),
      { type: 'gap' },
      p(
        `Замовник приймає умови публічної оферти «${terms.title}» у редакції від ${terms.version}, ` +
          'викладені вище, без застережень. Договір вважається укладеним з моменту накладення ' +
          'кваліфікованого електронного підпису керівника на цю заяву.',
      ),
      { type: 'gap' },
      p(`Номер заяви: ${input.id}`),
      p(`Сформовано: ${at} (Київ)`),
      { type: 'signature', party: `Замовник: ${entity.fullName}`, signer: head },
    ],
  };
}
