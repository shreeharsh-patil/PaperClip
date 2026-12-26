import { useEffect, useRef, useState } from 'react'
import { zipSync } from 'fflate'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { stem } from '../media/engine'
import './image-suite.css'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type PdfImage = { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8Array | Uint8ClampedArray; kind?: number }
const MAX_IMAGES = 500, MAX_BYTES = 75 * 1024 * 1024

function toRgba(image: PdfImage): ImageData {
  const { width, height, data, kind } = image, out = new ImageData(width, height)
  if (!data) throw new Error('unreadable')
  if (kind === pdfjs.ImageKind.RGBA_32BPP) out.data.set(data.subarray(0, out.data.length))
  else if (kind === pdfjs.ImageKind.RGB_24BPP) {
    for (let i = 0, j = 0; j < out.data.length; i += 3, j += 4) { out.data[j] = data[i]; out.data[j + 1] = data[i + 1]; out.data[j + 2] = data[i + 2]; out.data[j + 3] = 255 }
  } else {
    const row = (width + 7) >> 3
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.data.fill(data[y * row + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0, (y * width + x) * 4, (y * width + x) * 4 + 3)
    for (let j = 3; j < out.data.length; j += 4) out.data[j] = 255
  }
  return out
}
async function encode(image: PdfImage, mime: string): Promise<Uint8Array> {
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas rendering is unavailable.')
  if (image.bitmap) ctx.drawImage(image.bitmap, 0, 0); else ctx.putImageData(toRgba(image), 0, 0)
  if (mime === 'image/jpeg') { ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height) }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.92))
  canvas.width = 0; canvas.height = 0
  if (blob?.type !== mime) throw new Error('This browser cannot save that image format. Choose PNG.')
  return new Uint8Array(await blob.arrayBuffer())
}

export default function PdfImagesTool({ files: incoming }: { files?: File[] }) {
  const [file, setFile] = useState<File | undefined>(incoming?.[0])
  const [format, setFormat] = useState<'png' | 'jpg' | 'webp'>('png')
  const [minimum, setMinimum] = useState(16)
  const [status, setStatus] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ url: string; name: string }>()
  const job = useRef(0)
  useEffect(() => { if (incoming?.length) { setFile(incoming[0]); reset() } }, [incoming])
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])
  useEffect(() => () => { job.current++ }, [])
  function reset() { job.current++; setBusy(false); setError(''); setStatus(''); setResult(undefined) }

  async function extract() {
    reset()
    if (!file) { setError('Choose a PDF file first.'); return }
    if (file.size > MAX_BYTES) { setError('Choose a PDF up to 75 MiB.'); return }
    const id = job.current
    setBusy(true); setStatus('Opening the PDF…')
    let task: ReturnType<typeof pdfjs.getDocument> | undefined
    try {
      task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
      const doc = await task.promise
      const entries: Record<string, Uint8Array> = {}, seen = new Set<string>(), mime = format === 'jpg' ? 'image/jpeg' : `image/${format}`
      let found = 0, small = 0, unreadable = 0
      const save = async (image: PdfImage | null, page: number) => {
        if (!image?.width || !(image.bitmap || image.data)) { unreadable++; return }
        if (image.width < minimum || image.height < minimum) { small++; return }
        if (++found > MAX_IMAGES) throw new Error(`This PDF has more than ${MAX_IMAGES} images. Raise the minimum size or split the PDF first.`)
        entries[`page-${page}-image-${found}-${image.width}x${image.height}.${format}`] = await encode(image, mime)
      }
      for (let number = 1; number <= doc.numPages; number++) {
        if (id !== job.current) return
        setStatus(`Reading page ${number} of ${doc.numPages}…`)
        const page = await doc.getPage(number), list = await page.getOperatorList()
        for (const [i, fn] of list.fnArray.entries()) {
          const args = list.argsArray[i]
          if (fn === pdfjs.OPS.paintInlineImageXObject) await save(args[0] as PdfImage, number)
          else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintImageXObjectRepeat) {
            // Document-wide images have a g_ prefix; page images are only unique within their page.
            const name = String(args[0]), shared = name.startsWith('g_'), key = shared ? name : `${number}/${name}`
            if (seen.has(key)) continue
            seen.add(key)
            const image = await new Promise<PdfImage | null>(resolve => (shared ? page.commonObjs : page.objs).get(name, resolve as never))
            await save(image, number)
          }
        }
        page.cleanup()
      }
      if (id !== job.current) return
      const names = Object.keys(entries), extra = [small && `${small} smaller than ${minimum} px skipped`, unreadable && `${unreadable} could not be read`].filter(Boolean).join('; ')
      if (!names.length) { setStatus(''); setError(`No embedded images found${extra ? ` (${extra})` : ''}. Vector drawings and text are not images; use PDF to PNG to save whole pages.`); return }
      const single = names.length === 1
      const blob = new Blob([new Uint8Array(single ? entries[names[0]] : zipSync(entries, { level: 0 })).buffer], { type: single ? mime : 'application/zip' })
      setResult({ url: URL.createObjectURL(blob), name: single ? names[0] : `${stem(file.name)}-images.zip` })
      setStatus(`Extracted ${names.length} ${single ? 'image' : 'images'} from ${doc.numPages} ${doc.numPages === 1 ? 'page' : 'pages'}${extra ? ` (${extra})` : ''}.`)
    } catch (cause) {
      if (id !== job.current) return
      const name = cause instanceof Error ? cause.name : ''
      setStatus(''); setError(name === 'PasswordException' ? 'This PDF is password protected. Unlock it first.' : name === 'InvalidPDFException' ? 'This file is not a valid PDF.' : cause instanceof Error ? cause.message : 'Could not read this PDF.')
    } finally { if (id === job.current) setBusy(false); void task?.destroy() }
  }

  return <div className="form-stack">
    <label className="field">Choose a PDF file<input type="file" accept=".pdf,application/pdf" onChange={e => { setFile(e.currentTarget.files?.[0]); reset() }} /></label>
    {file && <p className="muted image-suite-name">{file.name}</p>}
    <div className="image-suite-controls">
      <label className="field">Image format<select value={format} onChange={e => { setFormat(e.target.value as typeof format); reset() }}><option value="png">PNG</option><option value="jpg">JPEG</option><option value="webp">WebP</option></select></label>
      <label className="field">Skip images smaller than (px)<input type="number" min={1} max={5000} value={minimum || ''} onChange={e => { setMinimum(Number(e.target.value)); reset() }} /></label>
    </div>
    <p className="muted">Saves the pictures embedded in the PDF at their stored resolution. Images are re-encoded in the format you choose.</p>
    {error && <p className="intake-error" role="alert">{error}</p>}
    <div className="button-row">
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void extract()}>{busy ? 'Extracting…' : 'Extract images'}</button>
      {result && <a className="button" href={result.url} download={result.name}>Download {result.name}</a>}
    </div>
    {status && <p className="muted" role="status">{status}</p>}
  </div>
}
