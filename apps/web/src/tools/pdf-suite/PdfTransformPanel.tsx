import { useRef, useState, type PointerEvent } from 'react'
import { Download, Eraser } from 'lucide-react'
import { localDate, transformPdfPages, type TransformOptions } from './pdf-suite-core'
import { pdfErrorMessage } from './pdf-errors'
import { baseName, bytesOf, downloadBytes, FilePicker, kib, Notice, useFiles } from './pdf-ui'

const TEXT_LABEL: Record<string, string> = { 'pdf-watermark': 'Watermark text', 'pdf-add-date': 'Date text', 'pdf-bates': 'Prefix', 'pdf-header-footer': 'Header text' }
const NOTES: Record<string, string> = {
  'pdf-crop': 'Cropping hides the trimmed edges in every viewer but the content stays in the file. Use Redact PDF to remove something for good.',
  'pdf-remove-metadata': 'Removes PDF document information and XMP metadata. Metadata inside embedded images may remain.',
  'pdf-n-up': 'Pages keep their proportions. Links and comments are not carried onto the sheets.',
  'pdf-booklet': 'Two pages per sheet side, in folding order. Print double-sided, flipped on the short edge, then fold the stack in half.',
  'pdf-flatten': 'Turns form fields into ordinary page content so their values can no longer be edited.',
  'pdf-sign': 'Adds a picture of your signature. It is not a certificate-based digital signature.',
  'pdf-header-footer': 'Use {page} and {total} for page numbers. Leave a box empty to skip it.',
  'pdf-resize': 'Pages are scaled to fit and centred. Landscape pages stay landscape.',
}

function SignaturePad({ canvas, onChange }: { canvas: React.RefObject<HTMLCanvasElement | null>; onChange: (drawn: boolean) => void }) {
  const last = useRef<{ x: number; y: number } | null>(null)
  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - box.left) * event.currentTarget.width / box.width, y: (event.clientY - box.top) * event.currentTarget.height / box.height }
  }
  const stroke = (event: PointerEvent<HTMLCanvasElement>, to: { x: number; y: number }) => {
    const context = event.currentTarget.getContext('2d')
    if (!context || !last.current) return
    context.lineWidth = 5; context.lineCap = context.lineJoin = 'round'; context.strokeStyle = '#111'
    context.beginPath(); context.moveTo(last.current.x, last.current.y); context.lineTo(to.x, to.y); context.stroke()
    last.current = to; onChange(true)
  }
  return <div className="field">
    <span style={{ fontWeight: 700, fontSize: '.84rem' }}>Draw your signature below</span>
    <canvas ref={canvas} width={720} height={240} role="img" aria-label="Signature drawing area"
      style={{ width: 360, aspectRatio: '3 / 1', border: '2px solid var(--line-mid)', borderRadius: 6, background: '#fff', touchAction: 'none', maxWidth: '100%', cursor: 'crosshair' }}
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); last.current = point(event); stroke(event, last.current) }}
      onPointerMove={event => stroke(event, point(event))}
      onPointerUp={() => { last.current = null }} onPointerCancel={() => { last.current = null }} />
  </div>
}

/** Cuts the drawing down to its ink so it lands at a sensible size. */
async function signaturePng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  let left = width, right = -1, top = height, bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = y }
  if (right < 0) throw new Error('Draw your signature first.')
  const cut = document.createElement('canvas')
  cut.width = right - left + 1; cut.height = bottom - top + 1
  cut.getContext('2d')!.drawImage(canvas, -left, -top)
  const blob = await new Promise<Blob | null>(resolve => cut.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not read the signature drawing.')
  return new Uint8Array(await blob.arrayBuffer())
}

export default function PdfTransformPanel({ toolId, files: incoming }: { toolId: string; files?: File[] }) {
  const [range, setRange] = useState('1')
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
  const [signed, setSigned] = useState(false)
  const [sigPage, setSigPage] = useState('')
  const [sigPosition, setSigPosition] = useState<'left' | 'center' | 'right'>('right')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const reset = () => { setStatus(''); setError('') }
  const [files, setFiles] = useFiles(incoming, reset)
  const canvas = useRef<HTMLCanvasElement>(null)
  const interleave = toolId === 'pdf-interleave'
  const number = (value: string) => value.trim() ? Number(value) : NaN

  const run = async () => {
    if (busy) return
    if (!files[0]) { setStatus(''); setError(interleave ? 'Choose both PDF files first.' : 'Choose a PDF file first.'); return }
    setError(''); setStatus('Processing your PDF…'); setBusy(true)
    try {
      const options: TransformOptions = {
        range, text, footer, start: number(start), digits: number(digits), margin: number(margin), oddEven, targetSize, perSheet, reverseSecond, sigPosition,
        inset: { top: number(inset.top || '0'), right: number(inset.right || '0'), bottom: number(inset.bottom || '0'), left: number(inset.left || '0') },
        secondBytes: interleave && files[1] ? await bytesOf(files[1]) : undefined,
        sigPage: sigPage.trim() ? Number(sigPage) : undefined,
        sigPng: toolId === 'pdf-sign' && signed && canvas.current ? await signaturePng(canvas.current) : undefined,
      }
      const out = await transformPdfPages(await bytesOf(files[0]), toolId, options)
      const name = `${baseName(files[0].name)}-${toolId.slice(4)}.pdf`
      downloadBytes(out, name)
      setStatus(`Saved ${name} (${kib(out.length)}).`)
    } catch (cause) { setError(pdfErrorMessage(cause)); setStatus('') }
    finally { setBusy(false) }
  }
  const edit = <T,>(set: (value: T) => void) => (value: T) => { set(value); reset() }
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '.75rem' }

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
    {toolId === 'pdf-sign' && <>
      <SignaturePad canvas={canvas} onChange={setSigned} />
      <div className="button-row"><button type="button" className="button" disabled={!signed} onClick={() => { canvas.current?.getContext('2d')?.clearRect(0, 0, canvas.current.width, canvas.current.height); setSigned(false); reset() }}><Eraser size={14} aria-hidden /> Clear drawing</button></div>
      <div style={grid}>
        <label className="field">Page<input type="number" min={1} step={1} value={sigPage} placeholder="Last page" onChange={event => edit(setSigPage)(event.target.value)} /></label>
        <label className="field">Position<select value={sigPosition} onChange={event => edit(setSigPosition)(event.target.value as 'left' | 'center' | 'right')}><option value="left">Bottom left</option><option value="center">Bottom center</option><option value="right">Bottom right</option></select></label>
      </div>
    </>}
    {NOTES[toolId] && <p className="muted">{NOTES[toolId]}</p>}
    <div className="button-row"><button type="button" className="button button-primary" disabled={busy} onClick={() => void run()}><Download size={15} aria-hidden /> {busy ? 'Processing…' : 'Process & download PDF'}</button></div>
    <Notice error={error} status={status} />
  </div>
}
