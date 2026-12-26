import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { sharpen as sharpenPixels } from './image-suite-core'
import { wrap } from '../social-batch/engine'
import { stem } from '../media/engine'

type Props = { toolId: string; files?: File[] }

function loadBitmap(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not decode ${file.name}.`)) }
    img.src = url
  })
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
}

export default function ImageUpscaleCollageTool({ toolId, files: incoming }: Props) {
  const [files, setFiles] = useState<File[]>(incoming ?? [])
  const [scale, setScale] = useState(2)
  const [sharpen, setSharpen] = useState(true)
  const [cols, setCols] = useState(2)
  const [gap, setGap] = useState(16)
  const [bgColor, setBgColor] = useState('#eff6ff')
  const [pad, setPad] = useState(36)
  const [caption, setCaption] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => { if (incoming?.length) setFiles(incoming) }, [incoming])
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  const process = async () => {
    if (busy) return
    setError(''); setStatus('')
    if (!files.length) { setError('Choose at least one image first.'); return }
    setBusy(true)
    try {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('Canvas 2D context is unavailable.')

      if (toolId === 'image-upscaler') {
        const img = await loadBitmap(files[0]!)
        const w = img.naturalWidth * scale, h = img.naturalHeight * scale
        if (w > 16384 || h > 16384 || w * h > 50_000_000) throw new Error(`${scale}× would be ${w} × ${h} px. The limit is 50 megapixels and 16,384 px per side. Choose a smaller scale or image.`)
        canvas.width = w; canvas.height = h
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, w, h)
        if (sharpen) {
          const image = ctx.getImageData(0, 0, w, h)
          sharpenPixels(image.data, w, h, 100)
          ctx.putImageData(image, 0, 0)
        }
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
        if (!blob) throw new Error('Could not encode upscaled PNG.')
        setPreviewUrl(URL.createObjectURL(blob))
        downloadBlob(blob, `${stem(files[0]!.name)}-${scale}x.png`)
        setStatus(`Upscaled to ${w}×${h} px locally.`)
        return
      }

      if (toolId === 'image-collage') {
        if (files.length > 12) throw new Error('Choose at most 12 images for one collage.')
        const imgs = await Promise.all(files.map(loadBitmap))
        const cCols = Math.max(1, Math.min(4, cols, imgs.length))
        const cRows = Math.ceil(imgs.length / cCols)
        const cellW = 480
        const cellH = 360
        canvas.width = gap + cCols * (cellW + gap)
        canvas.height = gap + cRows * (cellH + gap)
        ctx.fillStyle = bgColor
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        imgs.forEach((im, idx) => {
          const col = idx % cCols
          const row = Math.floor(idx / cCols)
          const x = gap + col * (cellW + gap)
          const y = gap + row * (cellH + gap)
          const fit = Math.max(cellW / im.width, cellH / im.height)
          const dw = im.width * fit, dh = im.height * fit
          ctx.save()
          ctx.beginPath()
          ctx.roundRect(x, y, cellW, cellH, 6)
          ctx.clip()
          ctx.drawImage(im, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh)
          ctx.restore()
        })
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
        if (!blob) throw new Error('Could not encode collage PNG.')
        setPreviewUrl(URL.createObjectURL(blob))
        downloadBlob(blob, 'collage.png')
        setStatus(`Created ${cCols}×${cRows} collage (${canvas.width}×${canvas.height} px) locally.`)
        return
      }

      // screenshot-editor
      const img = await loadBitmap(files[0]!)
      const type = Math.max(14, Math.min(48, Math.round(img.width * 0.03))), leading = Math.round(type * 1.35), side = Math.max(pad, 12)
      const captionFont = `600 ${type}px system-ui, sans-serif`
      ctx.font = captionFont
      let lines: string[] = []
      if (caption.trim()) {
        try { lines = wrap(caption, img.width + pad * 2 - side * 2, s => ctx.measureText(s).width, 6) } catch { throw new Error('The caption is too long for this screenshot. Shorten it.') }
      }
      const extraBottom = lines.length ? lines.length * leading + side : 0
      if (img.width + pad * 2 > 16384 || img.height + pad * 2 + extraBottom > 16384) throw new Error('This screenshot is too large to frame. The limit is 16,384 px per side.')
      canvas.width = img.width + pad * 2
      canvas.height = img.height + pad * 2 + extraBottom
      ctx.fillStyle = bgColor
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#ffffff'
      ctx.strokeStyle = '#cbd5e1'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.roundRect(pad, pad, img.width, img.height, 8)
      ctx.fill()
      ctx.stroke()
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(pad, pad, img.width, img.height, 8)
      ctx.clip()
      ctx.drawImage(img, pad, pad)
      ctx.restore()
      if (lines.length) {
        // Pick whichever ink reads best on the chosen background.
        const [r, g, b] = [1, 3, 5].map(i => parseInt(bgColor.slice(i, i + 2), 16))
        ctx.fillStyle = 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#0f172a' : '#f8fafc'
        ctx.font = captionFont
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        const top = pad * 2 + img.height + (pad < side ? side - pad : 0) / 2
        lines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, top + (i + 0.5) * leading))
      }
      const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
      if (!blob) throw new Error('Could not encode screenshot PNG.')
      setPreviewUrl(URL.createObjectURL(blob))
      downloadBlob(blob, 'screenshot-edited.png')
      setStatus(`Exported ${canvas.width}×${canvas.height} px framed screenshot locally.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not process image.')
    } finally { setBusy(false) }
  }

  return (
    <div className="form-stack">
      <label className="field">
        {toolId === 'image-collage' ? 'Choose images (up to 12)' : 'Choose an image'}
        <input type="file" accept="image/*" multiple={toolId === 'image-collage'} onChange={e => { setFiles(Array.from(e.target.files ?? [])); setError(''); setStatus(''); setPreviewUrl('') }} />
      </label>
      {files.length > 0 && <p className="muted" style={{ overflowWrap: 'anywhere' }}>{files.map(file => file.name).join(', ')}</p>}
      {toolId === 'image-upscaler' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Scale factor
            <select value={scale} onChange={e => setScale(Number(e.target.value))}>
              <option value={2}>2× upscale</option>
              <option value={3}>3× upscale</option>
              <option value={4}>4× upscale</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}>
            <input type="checkbox" checked={sharpen} onChange={e => setSharpen(e.target.checked)} /> Apply crispness sharpen pass
          </label>
        </div>
      )}
      {toolId === 'image-upscaler' && <p className="muted">Enlarges by smooth interpolation with optional edge sharpening. It cannot add detail that is missing from the original.</p>}
      {toolId === 'image-collage' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.75rem' }}>
          <label className="field">Columns<input type="number" min={1} max={4} value={cols} onChange={e => setCols(Number(e.target.value) || 2)} /></label>
          <label className="field">Gap (px)<input type="number" min={0} max={64} value={gap} onChange={e => setGap(Math.max(0, Math.min(64, Number(e.target.value) || 0)))} /></label>
          <label className="field">Background<input type="color" value={bgColor} onChange={e => setBgColor(e.target.value)} /></label>
        </div>
      )}
      {toolId === 'screenshot-editor' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.75rem' }}>
          <label className="field">Frame padding (px)<input type="number" min={0} max={120} value={pad} onChange={e => setPad(Math.max(0, Math.min(120, Number(e.target.value) || 0)))} /></label>
          <label className="field">Background<input type="color" value={bgColor} onChange={e => setBgColor(e.target.value)} /></label>
          <label className="field">Optional caption<input value={caption} placeholder="e.g. Paperclip release" onChange={e => setCaption(e.target.value)} /></label>
        </div>
      )}
      {error && <p className="intake-error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void process()}><Download size={15} aria-hidden="true" /> {busy ? 'Processing…' : 'Process & download PNG'}</button>
      </div>
      {status && <p className="muted" role="status">{status}</p>}
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      {previewUrl && <img src={previewUrl} alt="Processed result preview" style={{ maxWidth: '100%', maxHeight: 380, border: '1px solid var(--line-mid)', borderRadius: 8 }} />}
    </div>
  )
}
