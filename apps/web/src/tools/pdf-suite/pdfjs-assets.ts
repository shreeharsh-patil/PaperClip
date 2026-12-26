// Every decoder pdf.js may need, as same-origin asset URLs. Loaded on demand.
const cmaps = import.meta.glob<string>('../../../../../node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url&no-inline', import: 'default', eager: true })
const fonts = import.meta.glob<string>('../../../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', { query: '?url&no-inline', import: 'default', eager: true })
const wasm = import.meta.glob<string>('../../../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm', { query: '?url&no-inline', import: 'default', eager: true })

const urls = new Map(Object.entries({ ...cmaps, ...fonts, ...wasm }).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]))

export async function fetchPdfAsset(filename: string): Promise<Uint8Array> {
  const url = urls.get(filename)
  if (!url) throw new Error(`Missing PDF support file: ${filename}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load PDF support file: ${filename}`)
  return new Uint8Array(await response.arrayBuffer())
}
