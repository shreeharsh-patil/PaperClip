import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Download, FileUp, Minus, Plus, Trash2 } from 'lucide-react'
import { PDFDocument } from 'pdf-lib'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pdfErrorMessage } from './pdf-errors'
import { openPdf } from './pdfjs-open'
import '../utility-workbench.css'
import { boxesAfterKey, KEYBOARD_HELP } from '../keyboard-box'
import './redact.css'

type PdfDocument = PDFDocumentProxy
type Redaction = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }
const MAX_FILE_BYTES = 40 * 1024 * 1024
const MAX_PAGES = 100
const MAX_TOTAL_PIXELS = 40_000_000

function pointIn(element: HTMLElement, event: PointerEvent): Point {
  const bounds = element.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
  }
}

function boxBetween(a: Point, b: Point): Redaction {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => canvas.toBlob(async blob => {
    if (!blob) { reject(new Error('Could not encode a page image.')); return }
    try { resolve(new Uint8Array(await blob.arrayBuffer())) }
    catch { reject(new Error('Could not read the page image.')) }
  }, 'image/png'))
}

function downloadPdf(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes)
  const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'application/pdf' }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function PdfRedactTool({ files: incoming }: { files?: File[] }) {
  const [file, setFile] = useState<File | null>(null)
  const [document, setDocument] = useState<PdfDocument | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [boxes, setBoxes] = useState<Record<number, Redaction[]>>({})
  const [previewSize, setPreviewSize] = useState<{ width: number; height: number } | null>(null)
  const [draft, setDraft] = useState<Redaction | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const loadingTask = useRef<ReturnType<typeof openPdf> | null>(null)
  const dragStart = useRef<Point | null>(null)
  const pageBoxes = boxes[pageNumber] ?? []
  const totalBoxes = Object.values(boxes).reduce((sum, list) => sum + list.length, 0)

  async function openFile(next: File) {
    loadingTask.current?.destroy()
    setFile(next); setDocument(null); setBoxes({}); setPageNumber(1); setPreviewSize(null); setError(''); setProgress('')
    if (next.size > MAX_FILE_BYTES) { setError('Choose a PDF no larger than 40 MiB.'); return }
    try {
      const bytes = new Uint8Array(await next.arrayBuffer())
      const task = openPdf(bytes)
      loadingTask.current = task
      const loaded = await task.promise
      if (loaded.numPages > MAX_PAGES) {
        await task.destroy()
        loadingTask.current = null
        setError(`This tool supports up to ${MAX_PAGES} pages per PDF.`)
        return
      }
      setDocument(loaded)
    } catch (cause) {
      setError(pdfErrorMessage(cause, 'Could not open this PDF.'))
    }
  }

  useEffect(() => { if (incoming?.[0]) void openFile(incoming[0]) }, [incoming])
  useEffect(() => () => { void loadingTask.current?.destroy() }, [])

  useEffect(() => {
    if (!document || !canvas.current) return
    let cancelled = false
    let renderTask: { cancel: () => void } | undefined
    void (async () => {
      try {
        const page = await document.getPage(pageNumber)
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(1, 760 / base.width, 980 / base.height) })
        const element = canvas.current
        if (!element || cancelled) return
        element.width = Math.ceil(viewport.width); element.height = Math.ceil(viewport.height)
        setPreviewSize({ width: viewport.width, height: viewport.height })
        const context = element.getContext('2d')
        if (!context) throw new Error('This browser could not create a PDF preview.')
        const task = page.render({ canvasContext: context, viewport, canvas: element })
        renderTask = task
        await task.promise
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not render this page.')
      }
    })()
    return () => { cancelled = true; renderTask?.cancel() }
  }, [document, pageNumber])

  function addBox(next: Redaction) {
    if (next.w < .008 || next.h < .008) return
    setBoxes(previous => ({ ...previous, [pageNumber]: [...(previous[pageNumber] ?? []), next] }))
  }

  async function exportRedacted() {
    if (!file || !document) return
    if (!totalBoxes) { setError('Mark at least one area before exporting.'); return }
    setBusy(true); setError(''); setProgress('Preparing a flattened copy…')
    let source: PdfDocument | null = null
    let sourceTask: ReturnType<typeof openPdf> | null = null
    let checkTask: ReturnType<typeof openPdf> | null = null
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      sourceTask = openPdf(bytes)
      source = await sourceTask.promise
      if (source.numPages !== document.numPages || source.numPages > MAX_PAGES) throw new Error('The source PDF changed while it was open. Load it again and retry.')
      const output = await PDFDocument.create()
      let pixelsRemaining = MAX_TOTAL_PIXELS
      for (let index = 1; index <= source.numPages; index++) {
        setProgress(`Flattening page ${index} of ${source.numPages}…`)
        const page = await source.getPage(index)
        const base = page.getViewport({ scale: 1 })
        const pagesLeft = source.numPages - index + 1
        const maxSideScale = 2800 / Math.max(base.width, base.height)
        const budgetScale = Math.sqrt(pixelsRemaining / (pagesLeft * base.width * base.height))
        const scale = Math.min(2, maxSideScale, budgetScale)
        if (!Number.isFinite(scale) || scale <= 0) throw new Error('This PDF page is too large to rasterize safely.')
        const viewport = page.getViewport({ scale })
        const renderCanvas = window.document.createElement('canvas')
        renderCanvas.width = Math.ceil(viewport.width); renderCanvas.height = Math.ceil(viewport.height)
        const context = renderCanvas.getContext('2d', { alpha: false })
        if (!context) throw new Error('This browser could not prepare a redacted page.')
        context.fillStyle = '#fff'; context.fillRect(0, 0, renderCanvas.width, renderCanvas.height)
        await page.render({ canvasContext: context, viewport, canvas: renderCanvas }).promise
        pixelsRemaining -= renderCanvas.width * renderCanvas.height
        for (const box of boxes[index] ?? []) {
          const left = Math.max(0, Math.floor(box.x * renderCanvas.width) - 1)
          const top = Math.max(0, Math.floor(box.y * renderCanvas.height) - 1)
          const right = Math.min(renderCanvas.width, Math.ceil((box.x + box.w) * renderCanvas.width) + 1)
          const bottom = Math.min(renderCanvas.height, Math.ceil((box.y + box.h) * renderCanvas.height) + 1)
          context.fillStyle = '#000'; context.fillRect(left, top, right - left, bottom - top)
        }
        const image = await output.embedPng(await canvasPng(renderCanvas))
        const outputPage = output.addPage([base.width, base.height])
        outputPage.drawImage(image, { x: 0, y: 0, width: base.width, height: base.height })
        renderCanvas.width = 0; renderCanvas.height = 0
      }
      output.setTitle('Redacted document')
      const saved = await output.save()
      setProgress('Checking that the exported pages contain no selectable text…')
      checkTask = openPdf(saved.slice())
      const check = await checkTask.promise
      if (check.numPages !== source.numPages) throw new Error('The flattened PDF did not pass its page-count check.')
      for (let index = 1; index <= check.numPages; index++) {
        const content = await (await check.getPage(index)).getTextContent()
        if (content.items.some(item => 'str' in item && item.str.length > 0)) throw new Error('The exported PDF still contains selectable text. No file was downloaded.')
      }
      downloadPdf(saved, `${file.name.replace(/\.pdf$/i, '') || 'document'}-redacted.pdf`)
      setProgress(`Exported ${source.numPages} flattened pages with ${totalBoxes} black redaction ${totalBoxes === 1 ? 'area' : 'areas'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export the redacted PDF.')
      setProgress('')
    } finally {
      await sourceTask?.destroy()
      await checkTask?.destroy()
      setBusy(false)
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!previewSize || busy) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStart.current = pointIn(event.currentTarget, event)
    setDraft({ ...dragStart.current, w: 0, h: 0 })
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return
    setDraft(boxBetween(dragStart.current, pointIn(event.currentTarget, event)))
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return
    addBox(boxBetween(dragStart.current, pointIn(event.currentTarget, event)))
    dragStart.current = null; setDraft(null)
  }

  return <div className="form-stack pdf-redact">
    <section className="tool-panel" aria-label="PDF input">
      <div className="button-row">
        <input ref={input} aria-label="PDF to redact" type="file" accept=".pdf,application/pdf" hidden onChange={event => {
          const selected = event.currentTarget.files?.[0]
          if (selected) void openFile(selected)
          event.currentTarget.value = ''
        }} />
        <button className="button" type="button" onClick={() => input.current?.click()}><FileUp size={15} aria-hidden /> Choose PDF</button>
        {file && <span className="muted">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MiB</span>}
      </div>
      <p className="pdf-redact-note">Drag over every area to permanently cover it. The export rebuilds each page as an image and removes the source text, metadata, links, forms and attachments. It is not searchable.</p>
      {error && <p className="intake-error" role="alert">{error}</p>}
      {document && <>
        <div className="pdf-redact-nav" aria-label="Page navigation">
          <button type="button" className="button" disabled={pageNumber <= 1 || busy} onClick={() => { setDraft(null); setPageNumber(page => page - 1) }}><Minus size={14} aria-hidden /> Previous page</button>
          <span>Page {pageNumber} of {document.numPages}</span>
          <button type="button" className="button" disabled={pageNumber >= document.numPages || busy} onClick={() => { setDraft(null); setPageNumber(page => page + 1) }}>Next page <Plus size={14} aria-hidden /></button>
        </div>
        <div className="pdf-redact-preview" style={previewSize ? { width: `min(100%, ${previewSize.width}px)` } : undefined}>
          <canvas ref={canvas} aria-label={`PDF page ${pageNumber} preview`} />
          <div className="pdf-redact-overlay" role="group" aria-label="Page to redact" aria-describedby="pdf-redact-keys" tabIndex={0}
            onKeyDown={event => {
              const next = busy ? undefined : boxesAfterKey(pageBoxes, event)
              if (next) { event.preventDefault(); setBoxes(previous => ({ ...previous, [pageNumber]: next })) }
            }}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { dragStart.current = null; setDraft(null) }}>
            {pageBoxes.map((box, index) => <span key={index} className="pdf-redact-box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />)}
            {draft && <span className="pdf-redact-box pdf-redact-draft" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />}
          </div>
        </div>
        <p className="muted" id="pdf-redact-keys">{KEYBOARD_HELP}</p>
        <p className="muted" role="status">{pageBoxes.length} redaction {pageBoxes.length === 1 ? 'area' : 'areas'} on this page. Areas are solid black.</p>
        {pageBoxes.length > 0 && <div className="pdf-redact-area-list" aria-label="Redaction areas">
          {pageBoxes.map((_box, index) => <button className="button" type="button" key={index} onClick={() => setBoxes(previous => ({ ...previous, [pageNumber]: (previous[pageNumber] ?? []).filter((_, i) => i !== index) }))}>
            <Trash2 size={14} aria-hidden /> Remove area {index + 1}
          </button>)}
        </div>}
        {totalBoxes > 0 && <div className="button-row">
          <button className="button" type="button" disabled={busy} onClick={() => setBoxes({})}>Clear all areas</button>
          <button className="button button-primary" type="button" disabled={busy} onClick={() => void exportRedacted()}><Download size={15} aria-hidden /> Export flattened PDF</button>
        </div>}
        {progress && <p className="muted" role="status">{progress}</p>}
      </>}
      {!document && !error && <div className="empty-state">Choose a PDF to mark areas for redaction.</div>}
    </section>
  </div>
}
