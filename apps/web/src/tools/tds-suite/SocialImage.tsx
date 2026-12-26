import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { errorText, Grid, Problem, saveBlob } from './shared'
import { SOCIAL_PRESETS } from './tds-core'

type Box = { width: number; height: number }
/** Wrap to the box, shrinking the type until every line fits. */
export function fitText(text: string, box: Box, start: number, measure: (line: string, size: number) => number) {
  const paragraphs = text.trim().split(/\r?\n/)
  for (let size = Math.round(start); ; size = Math.floor(size * .92)) {
    const lines: string[] = []
    for (const paragraph of paragraphs) {
      let line = ''
      for (const word of paragraph.trim().split(/\s+/)) {
        const next = line ? line + ' ' + word : word
        if (line && measure(next, size) > box.width) { lines.push(line); line = word } else line = next
      }
      lines.push(line)
    }
    if (size <= 10 || (lines.length * size * 1.15 <= box.height && lines.every(line => measure(line, size) <= box.width))) return { lines, size }
  }
}

export default function SocialImage({ toolId, files }: { toolId: string; files?: File[] }) {
  const resizer = toolId === 'social-image-resizer'
  const choosable = resizer || toolId === 'social-image-maker'
  const canvas = useRef<HTMLCanvasElement>(null)
  const [target, setTarget] = useState(toolId)
  const [custom, setCustom] = useState({ w: '1080', h: '1350' })
  const [title, setTitle] = useState(resizer ? '' : 'Built with Paperclip')
  const [fill, setFill] = useState('#fadd7c')
  const [ink, setInk] = useState('#111111')
  const [fit, setFit] = useState<'cover' | 'contain'>('cover')
  const [shade, setShade] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [format, setFormat] = useState<'png' | 'jpeg'>('png')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const incoming = files?.[0]
  useEffect(() => { if (incoming) setFile(incoming) }, [incoming])
  useEffect(() => {
    setImage(null); setError('')
    if (!file) return
    let active = true
    const url = URL.createObjectURL(file)
    const picture = new Image()
    picture.onload = () => {
      if (!active) return
      if (picture.naturalWidth) setImage(picture); else setError('This image has no pixel size. Export it as PNG or JPEG first.')
    }
    picture.onerror = () => { if (active) setError('This browser could not open that image. Try PNG, JPEG or WebP.') }
    picture.src = url
    return () => { active = false; URL.revokeObjectURL(url) }
  }, [file])

  const size = target === 'custom' ? { w: Number(custom.w), h: Number(custom.h) } : SOCIAL_PRESETS[target] ?? SOCIAL_PRESETS[toolId]
  const valid = [size.w, size.h].every(value => Number.isInteger(value) && value >= 16 && value <= 8000)
  const { w, h } = size
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !valid) return
    ctx.canvas.width = w; ctx.canvas.height = h
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, w, h)
    if (image) {
      const scale = (fit === 'cover' ? Math.max : Math.min)(w / image.naturalWidth, h / image.naturalHeight)
      const dw = image.naturalWidth * scale, dh = image.naturalHeight * scale
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh)
      if (shade) { ctx.fillStyle = `rgb(0 0 0 / ${shade}%)`; ctx.fillRect(0, 0, w, h) }
    } else if (!resizer) {
      const inset = Math.round(Math.min(w, h) * .02)
      ctx.strokeStyle = ink
      ctx.lineWidth = Math.max(4, Math.round(Math.min(w, h) * .01))
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
    }
    if (!title.trim()) return
    // YouTube only guarantees the middle 1546 × 423 px of a banner on every device.
    const box = target === 'youtube-banner-image' ? { width: 1500, height: 400 } : { width: w * .84, height: h * .8 }
    const font = (px: number) => `900 ${px}px system-ui, "Segoe UI", Roboto, sans-serif`
    const { lines, size: type } = fitText(title, box, Math.min(w, h) * .13, (line, px) => { ctx.font = font(px); return ctx.measureText(line).width })
    ctx.font = font(type)
    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    lines.forEach((line, i) => ctx.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * type * 1.15))
  }, [valid, w, h, image, fill, ink, fit, shade, title, resizer, target])

  const download = () => {
    canvas.current?.toBlob(blob => {
      if (!blob) { setError('This browser could not create the image. Try a smaller size.'); return }
      try { saveBlob(blob, `${target === 'custom' ? 'social-image' : target}-${w}x${h}.${format === 'png' ? 'png' : 'jpg'}`); setStatus(`Saved ${w} × ${h} ${format.toUpperCase()}, ${(blob.size / 1024).toFixed(0)} KiB.`) }
      catch (reason) { setError(errorText(reason, 'The download could not start.')) }
    }, `image/${format}`, .92)
  }
  return <div className="form-stack">
    <Grid>
      <label className="field">{resizer ? 'Image to resize' : 'Background image (optional)'}<input type="file" accept="image/*" onChange={e => { setFile(e.target.files?.[0] ?? null); setStatus('') }} /></label>
      {choosable && <label className="field">Size<select value={target} onChange={e => { setTarget(e.target.value); setStatus('') }}>
        {Object.entries(SOCIAL_PRESETS).filter(([id]) => id === toolId || !id.startsWith('social-')).map(([id, preset]) => <option key={id} value={id}>{id === toolId ? 'Link preview card' : preset.label} ({preset.w} × {preset.h})</option>)}
        <option value="custom">Custom size</option>
      </select></label>}
      {target === 'custom' && <>
        <label className="field">Width (px)<input type="number" min={16} max={8000} value={custom.w} onChange={e => setCustom({ ...custom, w: e.target.value })} /></label>
        <label className="field">Height (px)<input type="number" min={16} max={8000} value={custom.h} onChange={e => setCustom({ ...custom, h: e.target.value })} /></label>
      </>}
      {image && <label className="field">Image fit<select value={fit} onChange={e => setFit(e.target.value as typeof fit)}><option value="cover">Fill the frame (crops edges)</option><option value="contain">Show the whole image</option></select></label>}
      <label className="field">Background color<input type="color" value={fill} onChange={e => setFill(e.target.value)} /></label>
    </Grid>
    <label className="field">Headline text{resizer ? ' (optional)' : ''}<textarea rows={2} style={{ minHeight: '4.5rem' }} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <Grid>
      <label className="field">Text color<input type="color" value={ink} onChange={e => setInk(e.target.value)} /></label>
      {image && <label className="field">Darken image ({shade}%)<input type="range" min={0} max={80} step={5} value={shade} onChange={e => setShade(Number(e.target.value))} /></label>}
      <label className="field">File format<select value={format} onChange={e => setFormat(e.target.value as typeof format)}><option value="png">PNG (sharp text)</option><option value="jpeg">JPEG (smaller photos)</option></select></label>
    </Grid>
    <Problem>{!valid ? 'Enter whole sizes from 16 to 8,000 px.' : error}</Problem>
    {target === 'youtube-banner-image' && <p className="muted">Text stays inside the central 1546 × 423 px area that YouTube shows on every device.</p>}
    <canvas ref={canvas} role="img" aria-label={title.trim() ? `Preview: ${title}` : 'Image preview'} hidden={!valid} style={{ maxWidth: '100%', maxHeight: 420, justifySelf: 'start', border: '1px solid var(--line-mid)', borderRadius: 'var(--r)' }} />
    <div className="button-row"><button type="button" className="button button-primary" disabled={!valid || (resizer && !image)} onClick={download}><Download size={15} aria-hidden /> Download{valid ? ` ${w}×${h}` : ''} {format === 'png' ? 'PNG' : 'JPEG'}</button></div>
    <p className="muted" role="status">{resizer && !image && !error ? 'Choose an image to resize.' : status}</p>
  </div>
}
