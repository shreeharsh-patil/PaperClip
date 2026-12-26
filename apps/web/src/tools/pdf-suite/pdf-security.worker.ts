/// <reference lib="webworker" />
import { createPdfToolkit, PdfPasswordError } from 'pdfstudio'
import wasmUrl from 'pdfstudio/qpdf.wasm?url'
import { processPdfSecurity, type PdfSecurityOptions } from './pdf-security-core'

let toolkit: ReturnType<typeof createPdfToolkit> | undefined

self.onmessage = async (event: MessageEvent<{ bytes: ArrayBuffer; options: PdfSecurityOptions }>) => {
  try {
    toolkit ??= createPdfToolkit({ wasmUrl })
    const bytes = await processPdfSecurity(await toolkit, new Uint8Array(event.data.bytes), event.data.options)
    const result = new Uint8Array(bytes).buffer
    self.postMessage({ bytes: result }, { transfer: [result] })
  } catch (cause) {
    const error = cause instanceof PdfPasswordError
      ? 'The PDF password is incorrect or required.'
      : cause instanceof Error ? cause.message : 'Could not process the PDF.'
    self.postMessage({ error })
  }
}
