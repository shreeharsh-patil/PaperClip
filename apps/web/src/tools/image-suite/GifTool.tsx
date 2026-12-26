import { useEffect, useState } from 'react'
import { zipSync } from 'fflate'
import { decodeGifFrames, encodeGifFrames, type GifFrame } from './gif-core'

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1200)
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}.`)) }
    image.src = url
  })
}

export default function GifTool({ mode, incoming = [] }: { mode: 'gif-maker' | 'gif-frames'; incoming?: File[] }) {
  const [files, setFiles] = useState<File[]>(incoming)
  const [delay, setDelay] = useState(200)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')
  useEffect(() => { if (incoming.length) setFiles(incoming) }, [incoming])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function run() {
    if (!files.length) { setError(mode === 'gif-maker' ? 'Choose one or more images.' : 'Choose an animated GIF.'); return }
    if (busy) return
    setBusy(true); setError(''); setStatus('Processing locally…')
    try {
      if (mode === 'gif-maker') {
        if (files.length > 100) throw new Error('Choose at most 100 frames.')
        if (!(delay >= 20 && delay <= 60_000)) throw new Error('Enter a frame delay between 20 and 60,000 milliseconds.')
        const images = await Promise.all(files.map(loadImage))
        const width = images[0].naturalWidth, height = images[0].naturalHeight
        if (!width || !height || width * height * images.length > 20_000_000) throw new Error('The animation is too large. Use fewer or smaller images.')
        const canvas = document.createElement('canvas')
        canvas.width = width; canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Could not create the animation canvas.')
        const frames: GifFrame[] = []
        for (const image of images) {
          context.clearRect(0, 0, width, height)
          const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight)
          const w = image.naturalWidth * scale, h = image.naturalHeight * scale
          context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
          frames.push({ rgba: context.getImageData(0, 0, width, height).data, delay })
        }
        const bytes = encodeGifFrames(width, height, frames)
        const blob = new Blob([new Uint8Array(bytes).buffer], { type: 'image/gif' })
        setPreview(URL.createObjectURL(blob))
        download(blob, 'animation.gif')
        setStatus(`Created an animated GIF with ${frames.length} ${frames.length === 1 ? 'frame' : 'frames'}.`)
      } else {
        if (files[0].size > 30 * 1024 * 1024) throw new Error('Choose a GIF smaller than 30 MiB.')
        const decoded = decodeGifFrames(await files[0].arrayBuffer())
        const canvas = document.createElement('canvas')
        canvas.width = decoded.width; canvas.height = decoded.height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Could not create the frame canvas.')
        const entries: Record<string, Uint8Array> = {}
        for (let index = 0; index < decoded.frames.length; index++) {
          const imageData = context.createImageData(decoded.width, decoded.height)
          imageData.data.set(decoded.frames[index].rgba)
          context.putImageData(imageData, 0, 0)
          const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
          if (!png) throw new Error(`Could not encode frame ${index + 1}.`)
          entries[`frame-${String(index + 1).padStart(3, '0')}.png`] = new Uint8Array(await png.arrayBuffer())
        }
        const zip = zipSync(entries, { level: 0 })
        download(new Blob([new Uint8Array(zip).buffer], { type: 'application/zip' }), `${files[0].name.replace(/\.gif$/i, '') || 'animation'}-frames.zip`)
        setStatus(`Exported ${decoded.frames.length} ${decoded.frames.length === 1 ? 'frame' : 'frames'} as PNG images.`)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not process this animation.'); setStatus('') }
    finally { setBusy(false) }
  }

  return <section className="form-stack" aria-label={mode === 'gif-maker' ? 'GIF maker' : 'GIF frame extractor'}>
    <label className="field">{mode === 'gif-maker' ? 'Choose image frames' : 'Choose a GIF file'}<input type="file" accept={mode === 'gif-maker' ? 'image/png,image/jpeg,image/webp' : 'image/gif,.gif'} multiple={mode === 'gif-maker'} onChange={event => { setFiles(Array.from(event.currentTarget.files ?? [])); setStatus(''); setError(''); setPreview('') }} /></label>
    {files.length > 0 && <p className="muted">{files.length === 1 ? files[0].name : `${files.length} images selected`}</p>}
    {mode === 'gif-maker' && <><label className="field">Frame delay (milliseconds)<input type="number" min={20} max={60000} step={10} value={delay || ''} onChange={event => setDelay(Number(event.target.value))} /></label><p className="muted">Frames follow the order selected, and the animation loops forever. GIF timing is rounded to hundredths of a second. Images are fitted inside the first image’s dimensions.</p></>}
    {error && <p role="alert" className="intake-error">{error}</p>}
    <button type="button" className="button button-primary" disabled={busy} onClick={() => void run()}>{busy ? 'Processing…' : mode === 'gif-maker' ? 'Create GIF' : 'Extract frames'}</button>
    {status && <p role="status" className="muted">{status}</p>}
    {preview && <img src={preview} alt="Animated GIF preview" style={{ maxWidth: '100%', maxHeight: 420 }} />}
  </section>
}
