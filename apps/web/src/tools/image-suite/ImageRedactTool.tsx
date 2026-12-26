import { useEffect, useRef, useState, type PointerEvent, type SyntheticEvent } from 'react'
import { Download, FileUp, Trash2 } from 'lucide-react'
import '../utility-workbench.css'
import { boxesAfterKey, KEYBOARD_HELP } from '../keyboard-box'
import './redact.css'
import { pixelate } from './image-suite-core'
import { gaussianBlur } from '../image-batch/engine'

type Region = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }
const MAX_BYTES = 25 * 1024 * 1024
const MAX_PIXELS = 30_000_000

function getPoint(element: HTMLElement, event: PointerEvent): Point {
  const rect = element.getBoundingClientRect()
  return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) }
}

function regionBetween(a: Point, b: Point): Region {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ImageRedactTool({ files: incoming }: { files?: File[] }) {
  const [file, setFile] = useState<File | null>(incoming?.[0] ?? null)
  const [url, setUrl] = useState('')
  const [regions, setRegions] = useState<Region[]>([])
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [draft, setDraft] = useState<Region | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [style, setStyle] = useState<'solid' | 'pixelate' | 'blur'>('solid')
  const [isDrawing, setIsDrawing] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const start = useRef<Point | null>(null)

  useEffect(() => {
    if (incoming?.[0]) selectFile(incoming[0])
  }, [incoming])
  useEffect(() => {
    if (!file) { setUrl(''); return }
    if (file.size > MAX_BYTES) { setUrl(''); setError('Choose an image no larger than 25 MiB.'); return }
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  function selectFile(next: File) {
    const supported = ['image/png', 'image/jpeg', 'image/webp'].includes(next.type) || (!next.type && /\.(png|jpe?g|webp)$/i.test(next.name))
    if (!supported) { setFile(null); setUrl(''); setError('Use a PNG, JPEG or WebP image.'); return }
    setFile(next); setRegions([]); setDimensions(null); setError(''); setStatus('')
  }

  function onLoad(event: SyntheticEvent<HTMLImageElement>) {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    if (!width || !height || width * height > MAX_PIXELS) {
      setDimensions(null); setError('This image is too large to edit safely. Maximum decoded size is 30 megapixels.'); return
    }
    setDimensions({ width, height }); setError('')
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (!dimensions || busy) return
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = getPoint(event.currentTarget, event)
    setDraft({ ...start.current, w: 0, h: 0 }); setIsDrawing(true)
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (start.current) setDraft(regionBetween(start.current, getPoint(event.currentTarget, event)))
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    if (!start.current) return
    const next = regionBetween(start.current, getPoint(event.currentTarget, event))
    if (next.w >= .008 && next.h >= .008) setRegions(previous => [...previous, next])
    start.current = null; setDraft(null); setIsDrawing(false)
  }

  async function exportImage() {
    if (!file || !url || !dimensions) return
    if (!regions.length) { setError('Mark at least one area before exporting.'); return }
    setBusy(true); setError(''); setStatus('Creating a flattened PNG…')
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = window.document.createElement('canvas')
      canvas.width = dimensions.width; canvas.height = dimensions.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser could not create the output image.')
      context.drawImage(image, 0, 0)
      context.fillStyle = '#000'
      for (const region of regions) {
        const left = Math.max(0, Math.floor(region.x * canvas.width) - 1)
        const top = Math.max(0, Math.floor(region.y * canvas.height) - 1)
        const right = Math.min(canvas.width, Math.ceil((region.x + region.w) * canvas.width) + 1)
        const bottom = Math.min(canvas.height, Math.ceil((region.y + region.h) * canvas.height) + 1)
        const width = right - left, height = bottom - top
        if (style === 'solid') { context.fillRect(left, top, width, height); continue }
        const patch = context.getImageData(left, top, width, height), short = Math.min(width, height)
        if (style === 'pixelate') pixelate(patch.data, width, height, Math.max(8, Math.round(short / 4)))
        else patch.data.set(gaussianBlur(patch.data, width, height, Math.max(6, Math.min(100, short / 4))))
        context.putImageData(patch, left, top)
      }
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Could not encode the flattened PNG.')
      download(blob, `${file.name.replace(/\.[^.]+$/, '') || 'image'}-redacted.png`)
      setStatus(`Downloaded a flattened PNG with ${regions.length} ${style === 'solid' ? 'solid black' : style === 'blur' ? 'blurred' : 'pixelated'} ${regions.length === 1 ? 'area' : 'areas'}. Source metadata was not copied.`)
      canvas.width = 0; canvas.height = 0
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export the redacted image.')
      setStatus('')
    } finally { setBusy(false) }
  }

  return <div className="form-stack image-redact">
    <section className="tool-panel" aria-label="Image redaction">
      <div className="button-row">
        <input ref={input} type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden onChange={event => {
          const selected = event.currentTarget.files?.[0]
          if (selected) selectFile(selected)
          event.currentTarget.value = ''
        }} />
        <button type="button" className="button" onClick={() => input.current?.click()}><FileUp size={15} aria-hidden /> Choose image</button>
        {file && <span className="muted">{file.name}</span>}
      </div>
      <p className="muted">Drag over the parts to cover. Export creates a new flattened PNG and does not copy the source metadata.</p>
      <label className="field">Cover with<select value={style} onChange={event => setStyle(event.target.value as typeof style)}><option value="solid">Solid black (safest)</option><option value="pixelate">Pixelation</option><option value="blur">Blur</option></select></label>
      {style !== 'solid' && <p className="muted">Blurred or pixelated text can sometimes be reconstructed. Use solid black for passwords, account numbers and other secrets.</p>}
      {error && <p className="intake-error" role="alert">{error}</p>}
      {url && <div className="image-redact-preview" style={dimensions ? { width: `min(100%, ${dimensions.width}px)` } : undefined}>
        <img src={url} alt="Image to redact" onLoad={onLoad} onError={() => setError('Could not decode this image. Use PNG, JPEG or WebP.')} draggable={false} />
        <div className={`image-redact-overlay${isDrawing ? ' is-drawing' : ''}`} role="group" aria-label="Image to redact" aria-describedby="image-redact-keys" tabIndex={0}
          onKeyDown={event => {
            const next = busy || !dimensions ? undefined : boxesAfterKey(regions, event)
            if (next) { event.preventDefault(); setRegions(next) }
          }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {regions.map((region, index) => <span key={index} className="image-redact-box" style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` }} />)}
          {draft && <span className="image-redact-box image-redact-draft" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />}
        </div>
      </div>}
      {dimensions && <p className="muted" id="image-redact-keys">{KEYBOARD_HELP}</p>}
      {dimensions && <p className="muted" role="status">{dimensions.width} × {dimensions.height} px · {regions.length} redaction {regions.length === 1 ? 'area' : 'areas'}</p>}
      {regions.length > 0 && <div className="image-redact-list" aria-label="Redaction areas">
        {regions.map((_region, index) => <button type="button" className="button" key={index} onClick={() => setRegions(previous => previous.filter((_, i) => i !== index))}><Trash2 size={14} aria-hidden /> Remove area {index + 1}</button>)}
      </div>}
      {regions.length > 0 && <div className="button-row">
        <button type="button" className="button" disabled={busy} onClick={() => setRegions([])}>Clear all areas</button>
        <button type="button" className="button button-primary" disabled={busy || !dimensions} onClick={() => void exportImage()}><Download size={15} aria-hidden /> Export redacted PNG</button>
      </div>}
      {status && <p className="muted" role="status">{status}</p>}
      {!file && <div className="empty-state">Choose a PNG, JPEG or WebP image to get started.</div>}
    </section>
  </div>
}
