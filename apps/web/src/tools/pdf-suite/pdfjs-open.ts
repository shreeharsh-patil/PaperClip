import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

class LocalAssetFactory {
  async fetch({ filename }: { kind: string; filename: string }) {
    return (await import('./pdfjs-assets')).fetchPdfAsset(filename)
  }
}

/**
 * Lets pdf.js reach its bundled CMaps, standard fonts and image decoders.
 * Without them CJK text, JPEG 2000 and JBIG2 scans come out blank.
 * The three URLs only switch the features on; the factory resolves each file.
 */
export const pdfAssets = {
  BinaryDataFactory: LocalAssetFactory, useWorkerFetch: false,
  cMapUrl: 'cmaps/', cMapPacked: true, standardFontDataUrl: 'fonts/', wasmUrl: 'wasm/',
} as const

export function openPdf(data: Uint8Array | ArrayBuffer) {
  return getDocument({ ...pdfAssets, data, enableXfa: false })
}
