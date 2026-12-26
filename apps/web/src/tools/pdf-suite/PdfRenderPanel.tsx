import { useEffect, useRef, useState } from 'react'
import { Download, Maximize } from 'lucide-react'
import { zipSync } from 'fflate'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { openPdf } from './pdfjs-open'
import { pdfErrorMessage } from './pdf-errors'
import { createPptx, type DeckSlide } from './pptx-write'
import { createDocxFromPages, textPagesToHtml } from './pdf-suite-core'
import { pageRows, pageText } from './pdf-text'
import { baseName, bytesOf, count, DOCX, downloadBytes, FilePicker, Notice, PPTX, useFiles } from './pdf-ui'

type ImageFormat = 'png' | 'jpg' | 'webp'
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' } as const
const TEXT_TOOLS = new Set(['pdf-to-html', 'pdf-to-word', 'pdf-to-excel', 'pdf-ocr'])
const NOTES: Record<string, string> = {
  'pdf-to-html': 'Exports the embedded text of each page. Pictures and exact layout are not included.',
  'pdf-to-word': 'Creates an editable Word document from the embedded text, one section per page. Pictures and exact layout are not included.',
  'pdf-to-excel': 'Rebuilds rows and columns from the position of the text and saves a CSV that opens in Excel. Check the result: complex tables may need tidying.',
  'pdf-to-powerpoint': 'Each page becomes a full-slide picture, so the slides look exact but their text is not editable.',
  'pdf-ocr': 'Extracts text that is already embedded in the PDF. It does not recognise words in scanned pictures, and tells you which pages have none.',
}

async function draw(page: PDFPageProxy, scale: number, max = 4096) {
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: Math.min(scale, max / Math.max(base.width, base.height)) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height))
  await page.render({ canvas, viewport }).promise
  return canvas
}
async function encode(canvas: HTMLCanvasElement, mime: string) {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, .92))
  if (!blob || blob.type !== mime) throw new Error('This browser cannot save that image format. Choose PNG or JPG.')
  return new Uint8Array(await blob.arrayBuffer())
}

function Presentation({ file, onError }: { file: File; onError: (message: string) => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [number, setNumber] = useState(1)
  const stage = useRef<HTMLDivElement>(null), screen = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let live = true, task: ReturnType<typeof openPdf> | undefined
    void bytesOf(file).then(bytes => { if (live) { task = openPdf(bytes); return task.promise } }).then(opened => { if (live && opened) { setDoc(opened); setNumber(1) } }, cause => { if (live) onError(pdfErrorMessage(cause)) })
    return () => { live = false; setDoc(undefined); void task?.destroy() }
  }, [file])
  useEffect(() => {
    if (!doc) return
    let live = true
    void doc.getPage(number).then(page => draw(page, 3, 2200)).then(canvas => {
      if (live && screen.current) { screen.current.width = canvas.width; screen.current.height = canvas.height; screen.current.getContext('2d')!.drawImage(canvas, 0, 0) }
      canvas.width = canvas.height = 0
    }).catch(cause => { if (live) onError(pdfErrorMessage(cause)) })
    return () => { live = false }
  }, [doc, number])
  if (!doc) return <p className="muted" role="status">Opening your slides…</p>
  const go = (to: number) => setNumber(Math.max(1, Math.min(doc.numPages, to)))
  return <div ref={stage} className="form-stack" tabIndex={0} role="group" aria-label="Slides. Use the arrow keys to move." onKeyDown={event => {
    const step = ({ ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 } as Record<string, number>)[event.key]
    if (event.target instanceof HTMLButtonElement && event.key === ' ') return
    if (step) { event.preventDefault(); go(number + step) } else if (event.key === 'Home') go(1); else if (event.key === 'End') go(doc.numPages)
  }} style={{ background: 'var(--surface)', padding: '.75rem', borderRadius: 'var(--r)', gridTemplateRows: 'minmax(0, 1fr) auto' }}>
    <canvas ref={screen} role="img" aria-label={`Slide ${number} of ${doc.numPages}`} onClick={() => go(number + 1)} style={{ display: 'block', maxWidth: '100%', maxHeight: '82vh', margin: 'auto', background: '#fff', cursor: 'pointer' }} />
    <div className="button-row" style={{ justifyContent: 'center' }}>
      <button type="button" className="button" disabled={number === 1} onClick={() => go(number - 1)}>Previous slide</button>
      <span aria-live="polite">{number} / {doc.numPages}</span>
      <button type="button" className="button" disabled={number === doc.numPages} onClick={() => go(number + 1)}>Next slide</button>
      <button type="button" className="button button-primary" onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen()
        else stage.current?.requestFullscreen().then(() => stage.current?.focus(), () => onError('Full screen was blocked by the browser. The arrow keys still work here.'))
      }}><Maximize size={14} aria-hidden /> Full screen</button>
    </div>
  </div>
}

export default function PdfRenderPanel({ toolId, files: incoming }: { toolId: string; files?: File[] }) {
  const [scale, setScale] = useState(2)
  const [pageNumber, setPageNumber] = useState('1')
  const [preview, setPreview] = useState<{ url: string; label: string }>()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const reset = () => { setStatus(''); setError(''); setPreview(undefined); setText('') }
  const [files, setFiles] = useFiles(incoming, reset)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  const run = async () => {
    if (busy) return
    reset()
    if (!files.length) { setError('Choose a PDF file first.'); return }
    setStatus('Reading your PDF…'); setBusy(true)
    let task: ReturnType<typeof openPdf> | undefined
    const progress = (message: string) => { if (!live.current) throw new Error('Cancelled'); setStatus(message) }
    try {
      task = openPdf(await bytesOf(files[0]))
      const doc = await task.promise, stem = baseName(files[0].name)
      if (doc.numPages > 200) throw new Error('This converter supports up to 200 pages per PDF.')
      const pages = count(doc.numPages, 'page')
      if (TEXT_TOOLS.has(toolId)) {
        const items: unknown[][] = []
        for (let n = 1; n <= doc.numPages; n++) { progress(`Reading page ${n} of ${doc.numPages}…`); items.push((await (await doc.getPage(n)).getTextContent()).items) }
        const texts = items.map(pageText), empty = texts.flatMap((page, i) => page ? [] : [i + 1])
        if (empty.length === texts.length) throw new Error('No embedded text was found. This looks like a scan, and this tool does not perform OCR, so nothing was exported.')
        const gap = empty.length ? ` No embedded text on ${empty.length === 1 ? 'page' : 'pages'} ${empty.join(', ')}.` : ''
        const encoder = new TextEncoder()
        if (toolId === 'pdf-ocr') {
          const out = texts.map((page, i) => `--- Page ${i + 1} ---\n${page || '(No embedded text on this page)'}`).join('\n\n')
          setText(out); downloadBytes(encoder.encode(out), `${stem}-text.txt`, 'text/plain;charset=utf-8')
          setStatus(`Saved the embedded text of ${pages} to ${stem}-text.txt.${gap}`)
        } else if (toolId === 'pdf-to-word') {
          downloadBytes(createDocxFromPages(texts), `${stem}.docx`, DOCX); setStatus(`Saved ${pages} to ${stem}.docx.${gap}`)
        } else if (toolId === 'pdf-to-excel') {
          const quote = (cell: string) => /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
          const rows = items.flatMap((page, i) => pageRows(page).map(row => [String(i + 1), ...row]))
          const width = Math.max(...rows.map(row => row.length))
          const head = ['Page', ...Array.from({ length: width - 1 }, (_, i) => `Column ${i + 1}`)]
          downloadBytes(encoder.encode(`\ufeff${[head, ...rows].map(row => Array.from({ length: width }, (_, c) => quote(row[c] ?? '')).join(',')).join('\r\n')}`), `${stem}.csv`, 'text/csv;charset=utf-8')
          setStatus(`Saved ${count(rows.length, 'row')} from ${pages} to ${stem}.csv.${gap}`)
        } else {
          downloadBytes(encoder.encode(textPagesToHtml(texts, stem)), `${stem}.html`, 'text/html;charset=utf-8'); setStatus(`Saved the text of ${pages} to ${stem}.html.${gap}`)
        }
      } else if (toolId === 'pdf-to-powerpoint') {
        const slides: DeckSlide[] = []
        for (let n = 1; n <= doc.numPages; n++) {
          progress(`Rendering slide ${n} of ${doc.numPages}…`)
          const page = await doc.getPage(n), canvas = await draw(page, 2, 1920)
          if (n === 1) setPreview({ url: canvas.toDataURL('image/png'), label: 'First slide preview' })
          slides.push({ image: { png: await encode(canvas, 'image/png'), width: canvas.width, height: canvas.height } })
          canvas.width = canvas.height = 0; page.cleanup()
        }
        downloadBytes(createPptx(slides), `${stem}.pptx`, PPTX); setStatus(`Saved ${count(slides.length, 'slide')} to ${stem}.pptx.`)
      } else {
        const ext: ImageFormat = toolId === 'pdf-to-jpg' ? 'jpg' : toolId === 'pdf-to-webp' ? 'webp' : 'png'
        const mime = MIME[ext], entries: Record<string, Uint8Array> = {}
        const add = async (name: string, canvas: HTMLCanvasElement) => {
          if (ext === 'jpg') { const context = canvas.getContext('2d')!; context.globalCompositeOperation = 'destination-over'; context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height) }
          if (!Object.keys(entries).length) setPreview({ url: canvas.toDataURL('image/png'), label: `Preview of ${name}` })
          entries[`${name}.${ext}`] = await encode(canvas, mime); canvas.width = canvas.height = 0
        }
        const only = toolId === 'pdf-screenshot' ? Number(pageNumber) : 0
        if (toolId === 'pdf-screenshot' && (!Number.isInteger(only) || only < 1 || only > doc.numPages)) throw new Error(`Choose a page between 1 and ${doc.numPages}.`)
        for (const n of only ? [only] : Array.from({ length: doc.numPages }, (_, i) => i + 1)) {
          progress(`Rendering page ${n} of ${doc.numPages}…`)
          const page = await doc.getPage(n)
          await add(`${stem}-page-${n}`, await draw(page, scale)); page.cleanup()
        }
        const names = Object.keys(entries)
        if (names.length === 1) downloadBytes(entries[names[0]], names[0], mime)
        else downloadBytes(zipSync(entries, { level: 0 }), `${stem}-${ext}.zip`, 'application/zip')
        setStatus(names.length === 1 ? `Saved ${names[0]}.` : `Saved ${names.length} images in ${stem}-${ext}.zip.`)
      }
    } catch (cause) { if (live.current) { setError(pdfErrorMessage(cause, 'Could not render PDF.')); setStatus('') } }
    finally { await task?.destroy(); if (live.current) setBusy(false) }
  }
  const pick = <FilePicker label="Choose a PDF file" files={files} onPick={setFiles} />
  if (toolId === 'pdf-presentation') return <div className="form-stack">{pick}{files[0] && !error && <Presentation file={files[0]} onError={setError} />}<Notice error={error} status="" /></div>
  const rendersPages = ['pdf-to-jpg', 'pdf-to-png', 'pdf-to-webp', 'pdf-screenshot'].includes(toolId)
  return <div className="form-stack">
    {pick}
    {toolId === 'pdf-screenshot' && <label className="field">Page<input type="number" min={1} step={1} value={pageNumber} onChange={event => { setPageNumber(event.target.value); reset() }} /></label>}
    {rendersPages && <label className="field">Resolution<select value={scale} onChange={event => { setScale(Number(event.target.value)); reset() }}><option value={1}>72 dpi (small)</option><option value={2}>144 dpi (screen)</option><option value={3}>216 dpi (sharp)</option><option value={4}>288 dpi (print)</option></select></label>}
    {NOTES[toolId] && <p className="muted">{NOTES[toolId]}</p>}
    <div className="button-row"><button type="button" className="button button-primary" disabled={busy} onClick={() => void run()}><Download size={15} aria-hidden /> {busy ? 'Working…' : 'Convert & download'}</button></div>
    <Notice error={error} status={status} />
    {preview && <img src={preview.url} alt={preview.label} style={{ border: '1px solid var(--line-mid)', borderRadius: 8, maxWidth: '100%', maxHeight: 480, justifySelf: 'start' }} />}
    {text && <label className="field">Extracted text<textarea readOnly rows={10} value={text} /></label>}
  </div>
}
