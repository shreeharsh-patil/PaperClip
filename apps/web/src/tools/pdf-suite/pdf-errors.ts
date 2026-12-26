import { PDFDocument } from 'pdf-lib'

export const LOCKED_MESSAGE = 'This PDF is encrypted. Use Unlock PDF to make an unprotected copy, then open that copy here.'
export const INVALID_MESSAGE = 'This file is not a readable PDF. It may be damaged or a different file type.'

/** Turns pdf.js and pdf-lib failures into something a person can act on. */
export function pdfErrorMessage(cause: unknown, fallback = 'Could not process this PDF.'): string {
  if (!(cause instanceof Error)) return fallback
  if (cause.name === 'PasswordException' || /is encrypted|No password given|Incorrect Password/i.test(cause.message)) return LOCKED_MESSAGE
  if (cause.name === 'InvalidPDFException' || /Failed to parse|Invalid PDF|No PDF header|PDFDict|PDFRef|PDFCatalog|PDFPageTree|Expected instance|undefined|null/.test(cause.message)) return INVALID_MESSAGE
  return cause.message || fallback
}

export async function loadPdf(bytes: Uint8Array | ArrayBuffer): Promise<PDFDocument> {
  let document: PDFDocument
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false })
    document.getPageCount()
  } catch (cause) { throw new Error(pdfErrorMessage(cause, INVALID_MESSAGE)) }
  if (!document.getPageCount()) throw new Error('This PDF has no pages.')
  return document
}
