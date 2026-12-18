import { fileURLToPath } from 'node:url';

/**
 * Noto Serif (SIL OFL 1.1, `backend/assets/fonts/OFL.txt`): full Cyrillic, embedded as a subset into every PDF.
 * Resolved from this module (src/documents or dist/documents → backend/assets), not from the working directory.
 */
const FONTS = new URL('../../assets/fonts/', import.meta.url);
export const PDF_FONT_REGULAR = fileURLToPath(new URL('NotoSerif-Regular.ttf', FONTS));
export const PDF_FONT_BOLD = fileURLToPath(new URL('NotoSerif-Bold.ttf', FONTS));

/** 20 mm in points. */
export const PDF_MARGIN_PT = 56.69;

export const PDF_BODY_PT = 11;
export const PDF_TITLE_PT = 14;
export const PDF_HEADING_PT = 12;
export const PDF_FOOTER_PT = 8;

/** Extra space between lines: 11 pt × 0.3 — line spacing ≈ 1.3. */
export const PDF_LINE_GAP = 3.3;

/** The plain-text form of a `rule` block (the `document` column). */
export const TEXT_RULE = '────────────────────────────────────────';

export const SIGNED_WITH_KEP = 'Підписано КЕП';
