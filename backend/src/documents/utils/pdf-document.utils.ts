import PDFDocument from 'pdfkit';
import type { PdfBlock, PdfDocumentInput, PdfMeta } from '../../shared/interfaces/pdf.interface.js';
import {
  PDF_BODY_PT,
  PDF_FONT_BOLD,
  PDF_FONT_REGULAR,
  PDF_FOOTER_PT,
  PDF_HEADING_PT,
  PDF_LINE_GAP,
  PDF_MARGIN_PT,
  PDF_TITLE_PT,
  SIGNED_WITH_KEP,
  TEXT_RULE,
} from '../pdf-document.constants.js';

type Pdf = PDFKit.PDFDocument;

/**
 * A document to be signed with KEP, as PDF: A4, Noto Serif embedded, the footer «Документ № … · сторінка N з M».
 * The bytes depend only on the input: the dates are `meta.createdAt` and the trailer ID is derived from the info
 * (which names the document id) — rendering the same input twice gives the same file. Still, a document is rendered
 * once and its stored bytes are what is signed and verified: never re-render to check a signature.
 */
export function renderPdf(doc: PdfDocumentInput, meta: PdfMeta): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      margin: PDF_MARGIN_PT,
      bufferPages: true,
      info: {
        Title: doc.title,
        Subject: documentLabel(meta.id),
        CreationDate: meta.createdAt,
        ModDate: meta.createdAt,
      },
    });
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    try {
      pdf.registerFont('body', PDF_FONT_REGULAR);
      pdf.registerFont('bold', PDF_FONT_BOLD);
      pdf.font('bold').fontSize(PDF_TITLE_PT).text(doc.title, { align: 'center', lineGap: PDF_LINE_GAP });
      pdf.moveDown(0.5);
      for (const block of doc.blocks) drawBlock(pdf, block);
      drawFooters(pdf, meta.id);
      pdf.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/** The plain text of a document — for the `document` column (search and audit), never for signing. */
export function documentText(doc: PdfDocumentInput): string {
  const lines = [doc.title, '', ...doc.blocks.flatMap(blockLines), ''];
  return lines.filter((line, i) => line !== '' || lines[i - 1] !== '').join('\n');
}

function blockLines(block: PdfBlock): string[] {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return [block.text];
    case 'gap':
      return [''];
    case 'rule':
      return [TEXT_RULE];
    case 'signature':
      return ['', block.party, block.signer, SIGNED_WITH_KEP];
  }
}

function drawBlock(pdf: Pdf, block: PdfBlock) {
  const body = { lineGap: PDF_LINE_GAP };
  switch (block.type) {
    case 'heading':
      pdf.moveDown(0.5).font('bold').fontSize(PDF_HEADING_PT).text(block.text, body);
      pdf.moveDown(0.2);
      return;
    case 'paragraph':
      pdf.font('body').fontSize(PDF_BODY_PT).text(block.text, body);
      return;
    case 'gap':
      pdf.font('body').fontSize(PDF_BODY_PT).moveDown(1);
      return;
    case 'rule': {
      pdf.moveDown(0.5);
      const left = pdf.page.margins.left;
      const right = pdf.page.width - pdf.page.margins.right;
      pdf.moveTo(left, pdf.y).lineTo(right, pdf.y).lineWidth(0.5).stroke();
      pdf.moveDown(0.5);
      return;
    }
    case 'signature':
      pdf.moveDown(1.5).font('body').fontSize(PDF_BODY_PT);
      pdf.text(block.party, body).text(block.signer, body);
      pdf.font('bold').text(SIGNED_WITH_KEP, body);
      return;
  }
}

/** «Документ № {id} · сторінка N з M» at the bottom of every page (written after the content: M is known). */
function drawFooters(pdf: Pdf, id: string) {
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    const bottom = pdf.page.margins.bottom;
    // the footer sits inside the bottom margin: without this pdfkit would start a new page for it
    pdf.page.margins.bottom = 0;
    pdf
      .font('body')
      .fontSize(PDF_FOOTER_PT)
      .text(
        `${documentLabel(id)} · сторінка ${i - range.start + 1} з ${range.count}`,
        pdf.page.margins.left,
        pdf.page.height - bottom / 2,
        { width: pdf.page.width - pdf.page.margins.left - pdf.page.margins.right, align: 'center', lineBreak: false },
      );
    pdf.page.margins.bottom = bottom;
  }
}

function documentLabel(id: string) {
  return `Документ № ${id}`;
}
