/** One piece of a generated PDF document, top to bottom. */
export type PdfBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'gap' }
  | { type: 'rule' }
  /** The signature block at the end: who signs, the signer, «Підписано КЕП». */
  | { type: 'signature'; party: string; signer: string };

/** What a signed document says: the title and its blocks (the content builders produce it). */
export interface PdfDocumentInput {
  title: string;
  blocks: PdfBlock[];
}

/** What makes the bytes of one document: its id (footer, trailer ID) and its creation time (the PDF dates). */
export interface PdfMeta {
  createdAt: Date;
  id: string;
}
