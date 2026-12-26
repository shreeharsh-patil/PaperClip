import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import '../utility-workbench.css'
import './image-suite.css'
import { useEffect, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { copyText } from '../studio-extras/extras-core'
import { defaultsFor, SPECS, type Control, type Options, type Spec, type Value } from './specs'
import { run, zipFiles, type OutFile, type Output } from './render'
import ImageRedactTool from './ImageRedactTool'
import ImageUpscaleCollageTool from './ImageUpscaleCollageTool'
import PdfImagesTool from './PdfImagesTool'
import GifTool from './GifTool'

type Props = { toolId: string; files?: File[]; onOutput?: (file: File) => void }

function useObjectUrl(blob?: Blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) { setUrl(''); return }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const kib = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MiB` : `${(bytes / 1024).toFixed(1)} KiB`

function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState('')
  useEffect(() => { if (!state) return; const id = setTimeout(() => setState(''), 1800); return () => clearTimeout(id) }, [state])
  return <button type="button" className="button" onClick={() => void copyText(value).then(ok => setState(ok ? 'Copied' : 'Copy failed'))}><Copy size={15} aria-hidden="true" /> <span aria-live="polite">{state || label}</span></button>
}

function Field({ control: c, value, onChange }: { control: Control; value: Value; onChange: (value: Value) => void }) {
  if (c.type === 'check') return <label className="image-suite-check"><input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} /> {c.label}</label>
  if (c.type === 'select') return <label className="field">{c.label}<select value={String(value)} onChange={e => onChange(e.target.value)}>{c.choices!.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
  if (c.type === 'range') return <label className="field">{c.label} ({String(value)}{c.unit})<input type="range" min={c.min} max={c.max} step={c.step} value={Number(value)} onChange={e => onChange(Number(e.target.value))} /></label>
  // Number inputs keep the typed string, so a field can be cleared and retyped.
  if (c.type === 'number') return <label className="field">{c.label}<input type="number" min={c.min} max={c.max} value={String(value)} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} /></label>
  return <label className="field">{c.label}<input type={c.type} value={String(value)} maxLength={c.type === 'text' ? 300 : undefined} placeholder={c.placeholder} onChange={e => onChange(e.target.value)} /></label>
}

function Editor({ toolId, spec, files: incoming, onOutput }: Props & { spec: Spec }) {
  const [files, setFiles] = useState<File[]>(incoming ?? [])
  const [options, setOptions] = useState<Options>(() => defaultsFor(spec))
  const [output, setOutput] = useState<Output | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [turn, setTurn] = useState(0)
  const job = useRef(0), live = useRef(!!spec.generator)
  const previewUrl = useObjectUrl(output?.preview)
  const max = spec.max ?? 1, viewer = toolId === 'image-viewer'
  const inspector = viewer || toolId === 'image-dimensions'

  async function process(source = files, current = options) {
    const id = ++job.current
    setBusy(true); setError('')
    try {
      const next = await run(toolId, source, current)
      if (id !== job.current) return
      live.current = true; setOutput(next)
    } catch (cause) {
      if (id !== job.current) return
      setOutput(null); setError(cause instanceof Error ? cause.message : 'Could not process this image.')
    } finally { if (id === job.current) setBusy(false) }
  }
  function choose(next: File[]) {
    job.current++; live.current = false
    setFiles(next); setOutput(null); setError(''); setBusy(false); setZoom(100); setTurn(0)
    if (inspector && next.length) void process(next)
  }
  useEffect(() => { if (incoming?.length) choose(incoming) }, [incoming])
  // Once there is a result, keep it in step with the controls so a download never reflects old settings.
  useEffect(() => {
    if (!live.current) return
    const id = setTimeout(() => void process(files, options), 180)
    return () => clearTimeout(id)
  }, [options])
  useEffect(() => () => { job.current++ }, [])

  const set = (key: string) => (value: Value) => setOptions(prev => ({ ...prev, [key]: value }))
  const formats: [string, string][] = spec.output === 'any' ? [['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']] : spec.output === 'alpha' ? [['png', 'PNG'], ['webp', 'WebP']] : spec.output === 'lossy' ? [['webp', 'WebP'], ['jpeg', 'JPEG']] : []
  const format = formats.length ? options.format : spec.output
  const controls = (spec.controls ?? []).filter(c => !c.when || c.when(options))
  const outputs = output?.files ?? []
  const shown = outputs.slice(0, 100)

  return <div className="form-stack">
    {!spec.generator && <label className="field">
      {max === 1 ? 'Choose an image' : `Choose images (${spec.min && spec.min > 1 ? `${spec.min} to ${max}` : `up to ${max}`})`}
      <input type="file" accept={spec.accept ?? 'image/*'} multiple={max > 1} onChange={e => { choose(Array.from(e.currentTarget.files ?? [])) }} />
    </label>}
    {!spec.generator && files.length > 0 && <p className="muted image-suite-name">{files.length === 1 ? files[0].name : `${files.length} images selected, in this order: ${files.slice(0, 6).map(f => f.name).join(', ')}${files.length > 6 ? '…' : ''}`}</p>}
    {spec.note && <p className="muted">{spec.note}</p>}

    {(controls.length > 0 || format) && <div className="image-suite-controls">
      {controls.map(c => <Field key={c.key} control={c} value={options[c.key]} onChange={set(c.key)} />)}
      {formats.length > 0 && <Field control={{ key: 'format', label: 'Output format', type: 'select', value: 'png', choices: formats }} value={options.format} onChange={set('format')} />}
      {(format === 'jpeg' || format === 'webp') && <Field control={{ key: 'quality', label: 'Quality', type: 'range', value: 85, min: 10, max: 100, unit: '%' }} value={options.quality} onChange={set('quality')} />}
      {format === 'jpeg' && !spec.generator && <Field control={{ key: 'matte', label: 'Fill for transparent areas', type: 'color', value: '#ffffff' }} value={options.matte} onChange={set('matte')} />}
    </div>}

    {error && <p className="intake-error" role="alert">{error}</p>}
    <div className="button-row">
      {!spec.generator && !inspector && <button type="button" className="button button-primary" disabled={busy} onClick={() => void process()}>{busy ? 'Processing…' : outputs.length || output ? 'Apply again' : 'Apply & preview'}</button>}
      {toolId === 'noise-texture-generator' && <button type="button" className="button" onClick={() => void process()}>New noise</button>}
      {toolId === 'mesh-gradient-generator' && <button type="button" className="button" onClick={() => setOptions(prev => ({ ...prev, seed: Number(prev.seed) % 100 + 1 }))}>Shuffle layout</button>}
    </div>
    {output?.summary && <p className="muted" role="status">{output.summary}</p>}
    {output?.stats && <div className="utility-stats image-suite-stats">{output.stats.map(([k, v], i) => <div key={i}><span>{k}</span><strong>{v}</strong></div>)}</div>}

    {outputs.length > 0 && <ul className="image-suite-files" aria-label="Results">
      {shown.map((file, i) => <ResultRow key={file.name + i} file={file} onOutput={onOutput} primary={i === 0} single={outputs.length === 1} />)}
    </ul>}
    {outputs.length > 1 && !outputs[0].name.endsWith('.zip') && max > 1 && <div className="button-row"><button type="button" className="button button-primary" onClick={() => void zipFiles(outputs, `${toolId}.zip`).then(zip => downloadBlob(zip.blob, zip.name))}><Download size={15} aria-hidden="true" /> Download all as ZIP</button></div>}

    {output?.palette && <div className="image-suite-palette">{output.palette.map(hex => <div key={hex}><i style={{ background: hex }} aria-hidden="true" /><code>{hex}</code><CopyButton value={hex} label={`Copy ${hex}`} /></div>)}</div>}
    {output?.palette && !output.css && <div className="button-row"><CopyButton value={output.palette.join('\n')} label="Copy all colors" /></div>}
    {toolId === 'css-pattern-generator' && output?.css && <div className="image-suite-swatch" role="img" aria-label="Pattern preview" ref={node => { if (node) node.style.cssText = output.css! }} />}
    {output?.css && <><TextField label="CSS" format="css" readOnly rows={5} value={output.css} /><div className="button-row"><CopyButton value={output.css} label="Copy CSS" /></div></>}
    {output?.ascii && <div className="image-suite-text">
      <pre className="intake-preview image-suite-ascii" tabIndex={0} aria-label="ASCII art result">{output.ascii}</pre>
      <div className="button-row"><CopyButton value={output.ascii} label="Copy text" /><TextWorkspaceAction name="ASCII art" value={output.ascii} /></div>
    </div>}
    {output?.text && <div className="form-stack">
      {/* Very long data URIs freeze a textarea, so show the start and copy the whole value. */}
      <TextField label={output.text.value.length > 200_000 ? `${output.text.label} (first 200,000 characters; copy or download for all)` : output.text.label} readOnly rows={5} value={output.text.value.slice(0, 200_000)} />
      <div className="button-row"><CopyButton value={output.text.value} label="Copy Base64" /></div>
    </div>}

    {viewer && previewUrl && <div className="image-suite-controls">
      <label className="field">Zoom ({zoom}%)<input type="range" min={10} max={800} step={10} value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
      <div className="button-row"><button type="button" className="button" onClick={() => setTurn(v => (v + 90) % 360)}>Rotate view</button><button type="button" className="button" onClick={() => { setZoom(100); setTurn(0) }}>Reset view</button></div>
    </div>}
    {previewUrl && <div className={`image-suite-preview${viewer ? ' is-viewer' : ''}`} tabIndex={viewer ? 0 : undefined}>
      <img src={previewUrl} alt={inspector || output?.palette ? 'Selected image' : 'Result preview'} style={viewer ? { width: `${zoom}%`, maxWidth: 'none', maxHeight: 'none', transform: turn ? `rotate(${turn}deg)` : undefined } : undefined} />
    </div>}
    {outputs.length > 1 && !outputs[0].name.endsWith('.zip') && previewUrl && max > 1 && spec.min !== 2 && <p className="muted">Previewing the first of {outputs.length} results.</p>}
  </div>
}

function ResultRow({ file, onOutput, primary, single }: { file: OutFile; onOutput?: Props['onOutput']; primary: boolean; single: boolean }) {
  return <li>
    <button type="button" className={`button${primary ? ' button-primary' : ''}`} aria-label={`Download ${file.name}`} onClick={() => downloadBlob(file.blob, file.name)}><Download size={15} aria-hidden="true" /> {single ? 'Download result' : 'Download'}</button>
    <span className="image-suite-name">{file.name}<small>{[file.detail, kib(file.blob.size)].filter(Boolean).join(' · ')}</small></span>
    {onOutput && !file.name.endsWith('.zip') && <button type="button" className="button" onClick={() => onOutput(new File([file.blob], file.name, { type: file.blob.type }))}>Use in another tool</button>}
  </li>
}

function WebcamTool({ onOutput }: Pick<Props, 'onOutput'>) {
  const [active, setActive] = useState(false), [starting, setStarting] = useState(false)
  const [mirror, setMirror] = useState(true)
  const [photo, setPhoto] = useState<OutFile>()
  const [error, setError] = useState('')
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), mounted = useRef(true)
  const url = useObjectUrl(photo?.blob)
  const stop = () => { stream.current?.getTracks().forEach(track => track.stop()); stream.current = null }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stop() } }, [])

  async function start() {
    setError(''); setStarting(true)
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not offer camera access on this page.')
      const next = await navigator.mediaDevices.getUserMedia({ video: true })
      // The permission prompt can outlive the page; do not leave the camera on.
      if (!mounted.current) { next.getTracks().forEach(track => track.stop()); return }
      stream.current = next
      next.getVideoTracks()[0]?.addEventListener('ended', () => { stop(); setActive(false); setError('The camera was disconnected.') })
      if (video.current) { video.current.srcObject = next; await video.current.play() }
      setActive(true)
    } catch (cause) {
      stop()
      const name = cause instanceof DOMException ? cause.name : ''
      setError(name === 'NotAllowedError' ? 'Camera permission was denied. Allow it in the browser’s site settings and try again.' : name === 'NotFoundError' ? 'No camera was found.' : name === 'NotReadableError' ? 'The camera is in use by another app.' : cause instanceof Error ? cause.message : 'The camera could not start.')
    } finally { if (mounted.current) setStarting(false) }
  }
  function snap() {
    const source = video.current
    if (!source?.videoWidth) { setError('The camera is still starting. Try again in a moment.'); return }
    const canvas = document.createElement('canvas'); canvas.width = source.videoWidth; canvas.height = source.videoHeight
    const ctx = canvas.getContext('2d')!
    if (mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1) }
    ctx.drawImage(source, 0, 0)
    canvas.toBlob(blob => { if (blob) { setError(''); setPhoto({ name: 'webcam-photo.png', blob, detail: `${canvas.width} × ${canvas.height} px` }) } else setError('Could not save the photo.') }, 'image/png')
  }
  return <div className="form-stack">
    {error && <p className="intake-error" role="alert">{error}</p>}
    <label className="image-suite-check"><input type="checkbox" checked={mirror} onChange={e => setMirror(e.target.checked)} /> Mirror the picture</label>
    <video ref={video} playsInline muted aria-label="Camera preview" className="image-suite-video" style={{ display: active ? 'block' : 'none', transform: mirror ? 'scaleX(-1)' : undefined }} />
    <div className="button-row">
      {active ? <><button type="button" className="button button-primary" onClick={snap}>Take photo</button><button type="button" className="button" onClick={() => { stop(); setActive(false) }}>Stop camera</button></>
        : <button type="button" className="button button-primary" disabled={starting} onClick={() => void start()}>{starting ? 'Waiting for the camera…' : 'Start camera'}</button>}
    </div>
    {photo && <ul className="image-suite-files" aria-label="Results"><ResultRow file={photo} onOutput={onOutput} primary single /></ul>}
    {url && <div className="image-suite-preview"><img src={url} alt="Captured photo" /></div>}
  </div>
}

function CompareTool({ files: incoming }: Pick<Props, 'files'>) {
  const [pair, setPair] = useState<(File | undefined)[]>([incoming?.[0], incoming?.[1]])
  const [split, setSplit] = useState(50), [sizes, setSizes] = useState<string[]>(['', '']), [error, setError] = useState('')
  const urls = [useObjectUrl(pair[0]), useObjectUrl(pair[1])]
  useEffect(() => { if (incoming?.length) setPair([incoming[0], incoming[1]]) }, [incoming])
  function pick(index: number, files: File[]) {
    if (!files.length) return
    setError(''); setSizes(['', ''])
    setPair(prev => files.length > 1 ? [files[0], files[1]] : prev.map((f, i) => i === index ? files[0] : f))
  }
  const loaded = (index: number) => (image: HTMLImageElement) => setSizes(prev => prev.map((s, i) => i === index ? `${image.naturalWidth} × ${image.naturalHeight} px` : s))
  const image = (index: number) => ({ src: urls[index], onLoad: (e: React.SyntheticEvent<HTMLImageElement>) => loaded(index)(e.currentTarget), onError: () => setError(`Could not open ${pair[index]?.name}. Choose an image this browser supports.`) })
  return <div className="form-stack">
    <div className="image-suite-controls">
      {['First image', 'Second image'].map((label, i) => <div key={label}><label className="field">{label}<input type="file" accept="image/*" multiple onChange={e => pick(i, Array.from(e.currentTarget.files ?? []))} /></label>{pair[i] && <p className="muted image-suite-name">{pair[i].name}{sizes[i] && ` · ${sizes[i]}`}</p>}</div>)}
    </div>
    {error && <p className="intake-error" role="alert">{error}</p>}
    {urls[0] && urls[1] ? <>
      <label className="field">Divider position ({split}%)<input type="range" min={0} max={100} value={split} onChange={e => setSplit(Number(e.target.value))} /></label>
      <div className="image-suite-compare">
        <img {...image(1)} alt={`Second image: ${pair[1]?.name}`} />
        <img {...image(0)} alt={`First image: ${pair[0]?.name}`} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
        <i style={{ left: `${split}%` }} aria-hidden="true" />
      </div>
      <p className="muted">The first image is on the left of the divider.{sizes[0] && sizes[1] && sizes[0] !== sizes[1] ? ' The images have different dimensions, so the first is fitted inside the second.' : ''}</p>
    </> : <div className="empty-state">Choose two images to compare.</div>}
  </div>
}

export default function ImageSuiteTool({ toolId, files, onOutput }: Props) {
  if (toolId === 'image-upscaler' || toolId === 'image-collage' || toolId === 'screenshot-editor') return <ImageUpscaleCollageTool key={toolId} toolId={toolId} files={files} />
  if (toolId === 'image-redact') return <ImageRedactTool files={files} />
  if (toolId === 'pdf-images') return <PdfImagesTool files={files} />
  if (toolId === 'gif-maker' || toolId === 'gif-frames') return <GifTool key={toolId} mode={toolId} incoming={files} />
  if (toolId === 'webcam-photo') return <WebcamTool onOutput={onOutput} />
  if (toolId === 'image-compare') return <CompareTool files={files} />
  const spec = SPECS[toolId]
  return spec ? <Editor key={toolId} toolId={toolId} spec={spec} files={files} onOutput={onOutput} /> : <p>This image tool is not available.</p>
}
