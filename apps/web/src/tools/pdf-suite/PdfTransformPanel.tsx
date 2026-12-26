import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { AnnotationMode, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
import { localDate, transformPdfPages, type StampPosition, type TransformOptions } from './pdf-suite-core'
import { pdfErrorMessage } from './pdf-errors'
import { openPdf } from './pdfjs-open'
import { baseName, bytesOf, downloadBytes, FilePicker, kib, Notice, useFiles } from './pdf-ui'

const TEXT_LABEL: Record<string, string> = { 'pdf-watermark': 'Watermark text', 'pdf-add-date': 'Date text', 'pdf-bates': 'Prefix', 'pdf-header-footer': 'Header text' }
const NOTES: Record<string, string> = {
  'pdf-crop': 'Cropping hides the trimmed edges in every viewer but the content stays in the file. Use Redact PDF to remove something for good.',
  'pdf-remove-metadata': 'Removes PDF document information and XMP metadata. Metadata inside embedded images may remain.',
  'pdf-n-up': 'Pages keep their proportions. Links and comments are not carried onto the sheets.',
  'pdf-booklet': 'Two pages per sheet side, in folding order. Print double-sided, flipped on the short edge, then fold the stack in half.',
  'pdf-flatten': 'Turns form fields into ordinary page content so their values can no longer be edited.',
  'pdf-header-footer': 'Use {page} and {total} for page numbers. Leave a box empty to skip it.',
  'pdf-resize': 'Pages are scaled to fit and centred. Landscape pages stay landscape.',
}
const STAMP_TOOLS = new Set(['pdf-watermark', 'pdf-header-footer', 'pdf-add-date', 'pdf-bates'])
const POSITIONS: ReadonlyArray<{ value: StampPosition; label: string }> = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-center', label: 'Top center' },
  { value: 'top-right', label: 'Top right' },
  { value: 'center-left', label: 'Center left' },
  { value: 'center', label: 'Center' },
  { value: 'center-right', label: 'Center right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-center', label: 'Bottom center' },
  { value: 'bottom-right', label: 'Bottom right' },
]

function StampPreview({
  file, toolId, text, footer, start, digits, pages, position, color, opacity, fontSize, rotation,
}: {
  file: File
  toolId: string
  text: string
  footer: string
  start: number
  digits: number
  pages: string
  position: StampPosition
  color: string
  opacity: number
  fontSize?: number
  rotation?: number
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [pageNum, setPageNum] = useState(1)
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderTask = useRef<RenderTask | null>(null)

  useEffect(() => {
    let live = true
    let task: ReturnType<typeof openPdf> | undefined
    setDoc(null); setPageNum(1); setError('')
    void bytesOf(file).then(bytes => {
      if (!live) return
      task = openPdf(bytes)
      return task.promise
    }).then(opened => {
      if (live && opened) setDoc(opened)
    }).catch(cause => {
      if (live) setError(pdfErrorMessage(cause, 'Could not preview PDF.'))
    })
    return () => { live = false; renderTask.current?.cancel(); void task?.destroy() }
  }, [file])

  useEffect(() => {
    if (!doc || !canvasRef.current) return
    let live = true
    renderTask.current?.cancel()
    void doc.getPage(pageNum).then(page => {
      if (!live || !canvasRef.current) return
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(1, 520 / Math.max(1, base.width), 580 / Math.max(1, base.height))
      const viewport = page.getViewport({ scale })
      const canvas = canvasRef.current
      canvas.width = Math.max(1, Math.ceil(viewport.width))
      canvas.height = Math.max(1, Math.ceil(viewport.height))
      const task = page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE })
      renderTask.current = task
      return task.promise
    }).catch(() => { /* cancelled */ })
    return () => { live = false; renderTask.current?.cancel() }
  }, [doc, pageNum])

  if (error) return <p className="intake-error" role="alert">{error}</p>
  if (!doc) return <p className="muted" role="status">Loading preview…</p>

  const fill = (value: string) => value.replace(/\{page\}/gi, String(pageNum)).replace(/\{total\}/gi, String(doc.numPages))
  const inRange = (() => {
    const clean = pages.trim().toLowerCase()
    if (!clean || clean === 'all') return true
    if (clean === 'odd') return pageNum % 2 === 1
    if (clean === 'even') return pageNum % 2 === 0
    if (clean === 'first') return pageNum === 1
    if (clean === 'last') return pageNum === doc.numPages
    return clean.split(',').some(part => {
      const m = part.trim().match(/^(\d+)(?:-(\d+))?$/)
      if (!m) return false
      const a = Number(m[1]), b = m[2] ? Number(m[2]) : a
      return pageNum >= Math.min(a, b) && pageNum <= Math.max(a, b)
    })
  })()

  const posStyle = (where: StampPosition): React.CSSProperties => ({
    position: 'absolute',
    pointerEvents: 'none',
    color,
    opacity,
    fontWeight: 700,
    whiteSpace: 'nowrap',
    maxWidth: '88%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontSize: toolId === 'pdf-watermark' ? `${Math.max(14, Math.min(48, (fontSize ?? 36) * 0.65))}px` : `${Math.max(8, Math.min(18, (fontSize ?? 11) * 0.85))}px`,
    left: where.endsWith('left') ? '7%' : where.endsWith('right') ? undefined : '50%',
    right: where.endsWith('right') ? '7%' : undefined,
    top: where.startsWith('top') ? '5%' : where.startsWith('bottom') ? undefined : '50%',
    bottom: where.startsWith('bottom') ? '4%' : undefined,
    transform: toolId === 'pdf-watermark'
      ? `translate(${where.endsWith('left') ? '0%' : where.endsWith('right') ? '0%' : '-50%'}, ${where.startsWith('top') ? '0%' : where.startsWith('bottom') ? '0%' : '-50%'}) rotate(${-(rotation ?? 35)}deg)`
      : `translate(${where.endsWith('left') || where.endsWith('right') ? '0%' : '-50%'}, ${where.startsWith('top') || where.startsWith('bottom') ? '0%' : '-50%'})`,
  })

  const previewText = toolId === 'pdf-bates'
    ? `${text}${String((Number.isFinite(start) ? start : 1) + pageNum - 1).padStart(Number.isFinite(digits) ? Math.max(1, Math.min(12, digits)) : 4, '0')}`
    : fill(text)

  return (
    <div style={{ display: 'grid', gap: '.5rem', justifyItems: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
        <button type="button" className="button" aria-label="Previous preview page" disabled={pageNum <= 1} onClick={() => setPageNum(p => p - 1)}><ChevronLeft size={14} /></button>
        <span className="muted" style={{ fontSize: '.82rem' }}>Preview page {pageNum} of {doc.numPages}{!inRange ? ' (skipped)' : ''}</span>
        <button type="button" className="button" aria-label="Next preview page" disabled={pageNum >= doc.numPages} onClick={() => setPageNum(p => p + 1)}><ChevronRight size={14} /></button>
      </div>
      <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', overflow: 'hidden', border: '1px solid var(--line-mid)', borderRadius: 6, background: '#fff' }}>
        <canvas ref={canvasRef} aria-label={`Preview of PDF page ${pageNum}`} style={{ display: 'block', maxWidth: '100%', height: 'auto' }} />
        {inRange && toolId === 'pdf-header-footer' && (
          <>
            {text.trim() && <span style={posStyle('top-left')}>{fill(text)}</span>}
            {footer.trim() && <span style={posStyle('bottom-right')}>{fill(footer)}</span>}
          </>
        )}
        {inRange && toolId !== 'pdf-header-footer' && previewText.trim() && (
          <span style={posStyle(position)}>{previewText}</span>
        )}
      </div>
    </div>
  )
}

export default function PdfTransformPanel({ toolId, files: incoming, onOutput }: { toolId: string; files?: File[]; onOutput?: (file: File) => void }) {
  const [range, setRange] = useState('1')
  const [pages, setPages] = useState('')
  const [text, setText] = useState(toolId === 'pdf-add-date' ? localDate() : toolId === 'pdf-bates' ? 'CASE-' : toolId === 'pdf-watermark' ? 'CONFIDENTIAL' : '')
  const [footer, setFooter] = useState('Page {page} of {total}')
  const [start, setStart] = useState('1')
  const [digits, setDigits] = useState('4')
  const [margin, setMargin] = useState('36')
  const [inset, setInset] = useState({ top: '36', right: '36', bottom: '36', left: '36' })
  const [oddEven, setOddEven] = useState<'odd' | 'even'>('odd')
  const [targetSize, setTargetSize] = useState<'a4' | 'letter'>('a4')
  const [perSheet, setPerSheet] = useState<2 | 4>(2)
  const [reverseSecond, setReverseSecond] = useState(false)
  const [position, setPosition] = useState<StampPosition>(
    toolId === 'pdf-watermark' ? 'center' : toolId === 'pdf-bates' ? 'bottom-right' : 'bottom-left',
  )
  const [color, setColor] = useState(toolId === 'pdf-watermark' ? '#707580' : '#262930')
  const [opacity, setOpacity] = useState(toolId === 'pdf-watermark' ? 0.32 : 1)
  const [fontSize, setFontSize] = useState(toolId === 'pdf-watermark' ? '' : '11')
  const [rotation, setRotation] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const reset = () => { setStatus(''); setError('') }
  const [files, setFiles] = useFiles(incoming, reset)
  const interleave = toolId === 'pdf-interleave'
  const isStamp = STAMP_TOOLS.has(toolId)
  const number = (value: string) => value.trim() ? Number(value) : NaN
  const optionalNumber = (value: string) => value.trim() ? Number(value) : undefined

  const run = async () => {
    if (busy) return
    if (!files[0]) { setStatus(''); setError(interleave ? 'Choose both PDF files first.' : 'Choose a PDF file first.'); return }
    setError(''); setStatus('Processing your PDF…'); setBusy(true)
    try {
      const options: TransformOptions = {
        range,
        pages: isStamp ? pages : undefined,
        text,
        footer,
        start: number(start),
        digits: number(digits),
        margin: number(margin),
        oddEven,
        targetSize,
        perSheet,
        reverseSecond,
        position: isStamp ? position : undefined,
        color: isStamp ? color : undefined,
        opacity: isStamp ? opacity : undefined,
        fontSize: isStamp ? optionalNumber(fontSize) : undefined,
        rotation: toolId === 'pdf-watermark' ? optionalNumber(rotation) : undefined,
        inset: { top: number(inset.top || '0'), right: number(inset.right || '0'), bottom: number(inset.bottom || '0'), left: number(inset.left || '0') },
        secondBytes: interleave && files[1] ? await bytesOf(files[1]) : undefined,
      }
      const out = await transformPdfPages(await bytesOf(files[0]), toolId, options)
      const name = `${baseName(files[0].name)}-${toolId.slice(4)}.pdf`
      downloadBytes(out, name)
      onOutput?.(new File([new Uint8Array(out).buffer as ArrayBuffer], name, { type: 'application/pdf' }))
      setStatus(`Saved ${name} (${kib(out.length)}).`)
    } catch (cause) { setError(pdfErrorMessage(cause)); setStatus('') }
    finally { setBusy(false) }
  }
  const edit = <T,>(set: (value: T) => void) => (value: T) => { set(value); reset() }
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '.75rem' }

  return <div className="form-stack">
    {interleave ? <>
      <FilePicker label="Front pages PDF" files={files.slice(0, 1)} onPick={([file]) => setFiles([file, ...files.slice(1, 2)])} />
      <FilePicker label="Back pages PDF" files={files.slice(1, 2)} onPick={([file]) => { if (files[0]) setFiles([files[0], file]); else { setError('Choose the front pages first.') } }} />
      <label><input type="checkbox" checked={reverseSecond} onChange={event => edit(setReverseSecond)(event.target.checked)} /> Back pages were scanned last to first</label>
    </> : <FilePicker label="Choose a PDF file" files={files} onPick={setFiles} />}
    {(toolId === 'pdf-delete-pages' || toolId === 'pdf-delete-blank' || toolId === 'pdf-duplicate') && <label className="field">Page range (e.g. 1, 3-5)<input value={range} onChange={event => edit(setRange)(event.target.value)} /></label>}
    {toolId === 'pdf-extract-odd-even' && <label className="field">Keep pages<select value={oddEven} onChange={event => edit(setOddEven)(event.target.value as 'odd' | 'even')}><option value="odd">Odd pages (1, 3, 5…)</option><option value="even">Even pages (2, 4, 6…)</option></select></label>}
    {toolId === 'pdf-margins' && <label className="field">Added margin (pt, 72 = 1 inch)<input type="number" min={1} max={720} value={margin} onChange={event => edit(setMargin)(event.target.value)} /></label>}
    {toolId === 'pdf-crop' && <div style={grid}>{(['top', 'right', 'bottom', 'left'] as const).map(side => <label className="field" key={side}>{`Trim ${side} (pt)`}<input type="number" min={0} value={inset[side]} onChange={event => edit(setInset)({ ...inset, [side]: event.target.value })} /></label>)}</div>}
    {toolId === 'pdf-n-up' && <label className="field">Pages per sheet<select value={perSheet} onChange={event => edit(setPerSheet)(Number(event.target.value) as 2 | 4)}><option value={2}>2 pages</option><option value={4}>4 pages</option></select></label>}
    {(toolId === 'pdf-resize' || toolId === 'pdf-n-up' || toolId === 'pdf-booklet') && <label className="field">{toolId === 'pdf-resize' ? 'Target page size' : 'Paper size'}<select value={targetSize} onChange={event => edit(setTargetSize)(event.target.value as 'a4' | 'letter')}><option value="a4">A4 (595 × 842 pt)</option><option value="letter">US Letter (612 × 792 pt)</option></select></label>}
    {TEXT_LABEL[toolId] && <label className="field">{TEXT_LABEL[toolId]}<input value={text} maxLength={200} onChange={event => edit(setText)(event.target.value)} /></label>}
    {toolId === 'pdf-header-footer' && <label className="field">Footer text<input value={footer} maxLength={200} onChange={event => edit(setFooter)(event.target.value)} /></label>}
    {toolId === 'pdf-bates' && <div style={grid}>
      <label className="field">First number<input type="number" min={0} step={1} value={start} onChange={event => edit(setStart)(event.target.value)} /></label>
      <label className="field">Digits<input type="number" min={1} max={12} step={1} value={digits} onChange={event => edit(setDigits)(event.target.value)} /></label>
    </div>}
    {isStamp && (
      <div style={grid}>
        <label className="field">Pages (blank = all)<input value={pages} placeholder="all, odd, even, 1-3" onChange={event => edit(setPages)(event.target.value)} /></label>
        {toolId !== 'pdf-header-footer' && (
          <label className="field">Position<select value={position} onChange={event => edit(setPosition)(event.target.value as StampPosition)}>{POSITIONS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
        )}
        <label className="field">Font size (pt)<input type="number" min={6} max={120} placeholder="Auto" value={fontSize} onChange={event => edit(setFontSize)(event.target.value)} /></label>
        <label className="field">Color<input type="color" value={color} onChange={event => edit(setColor)(event.target.value)} /></label>
        <label className="field">{`Opacity (${Math.round(opacity * 100)}%)`}<input type="range" min={0.1} max={1} step={0.05} value={opacity} onChange={event => edit(setOpacity)(Number(event.target.value))} /></label>
        {toolId === 'pdf-watermark' && (
          <label className="field">Angle (°)<input type="number" min={-180} max={180} placeholder="Diagonal" value={rotation} onChange={event => edit(setRotation)(event.target.value)} /></label>
        )}
      </div>
    )}
    {isStamp && files[0] && (
      <StampPreview
        file={files[0]}
        toolId={toolId}
        text={text}
        footer={footer}
        start={number(start)}
        digits={number(digits)}
        pages={pages}
        position={position}
        color={color}
        opacity={opacity}
        fontSize={optionalNumber(fontSize)}
        rotation={optionalNumber(rotation)}
      />
    )}
    {NOTES[toolId] && <p className="muted">{NOTES[toolId]}</p>}
    <div className="button-row"><button type="button" className="button button-primary" disabled={busy} onClick={() => void run()}><Download size={15} aria-hidden /> {busy ? 'Processing…' : 'Process & download PDF'}</button></div>
    <Notice error={error} status={status} />
  </div>
}
