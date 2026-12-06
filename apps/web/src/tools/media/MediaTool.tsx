import './workbench.css'
import { useEffect, useId, useState, useRef } from 'react'
import type { FormEvent } from 'react'
import { PDF_IDS, IMAGE_IDS, MB, formatLabel, runImage, getImageFileSize } from './engine'
import type { Format, PdfId, ImageId, Result } from './engine'
import { startPdf } from './pdf-runner'

export type MediaProps = { toolId: string; files?: File[]; onOutput?: (file:File)=>void }
const copy: Record<PdfId | ImageId, [string, string]> = {
  'merge-pdf': ['Merge PDFs', 'Combine documents in the order shown below.'],
  'split-pdf': ['Split PDF', 'Create separate PDFs from page groups, or one PDF per page.'],
  'crop-pdf': ['Crop PDF', 'Trim the visible margins of one document without rasterizing its pages.'],
  'rotate-pdf': ['Rotate pages', 'Turn all pages, or select specific ones.'],
  'extract-pdf-pages': ['Extract pages', 'Save only the pages you choose, in the order listed.'],
  'reorder-pdf': ['Reorder pages', 'Keep every page but change the order.'],
  'resize-image': ['Resize image', 'Set a target width, height, or both.'],
  'crop-image': ['Crop image', 'Choose a rectangular area in the original image.'],
  'compress-image': ['Compress image', 'Re-encode an image at a lower JPEG or WebP quality.'],
  'convert-image': ['Convert image', 'Save an image as PNG, JPEG or WebP.'],
}
const isPdf = (id: string): id is PdfId => (PDF_IDS as readonly string[]).includes(id)
const isImage = (id: string): id is ImageId => (IMAGE_IDS as readonly string[]).includes(id)
const size = (n: number) => n >= MB ? (n / MB).toFixed(1) + ' MiB' : Math.max(1, Math.round(n / 1024)) + ' KiB'
const number = (v: string) => v.trim() === '' ? undefined : Number(v)
const field = 'rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground'
const action = 'rounded-md border border-border bg-secondary px-2 py-1 text-sm disabled:opacity-60'
const note = 'pc-media-note'
const panel = 'pc-media-fields'
const labelStyle = 'flex flex-col gap-1 text-sm font-medium'

function Download({ result,onOutput }: { result: Result; onOutput?: MediaProps["onOutput"] }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(result.blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [result])
  return <li className="pc-media-action-row">{url ? <a className="pc-media-download" href={url} download={result.name}>Download {result.name}</a> : result.name} <small className="pc-media-file-name">{size(result.blob.size)}</small>{onOutput&&<button className={action+" ml-2"} type="button" onClick={()=>onOutput(new File([result.blob],result.name,{type:result.blob.type}))}>Use in another tool</button>}</li>
}

function Form({ id, given,onOutput }: { id: PdfId | ImageId; given?: File[]; onOutput?: MediaProps["onOutput"] }) {
  const [title, detail] = copy[id]
  const pdf = isPdf(id), multi = id === 'merge-pdf', split = id === 'split-pdf'
  const [files, setFiles] = useState<File[]>(given ?? [])
  const [selection, setSelection] = useState('')
  const [margins, setMargins] = useState({ top: '0', right: '0', bottom: '0', left: '0' })
  const [angle, setAngle] = useState<90 | 180 | 270>(90)
  const [format, setFormat] = useState<Format>(id === 'compress-image' ? 'image/jpeg' : 'image/png')
  const [quality, setQuality] = useState(id === 'compress-image' ? 70 : 90)
  const [fields, setFields] = useState({ width: '', height: '', x: '0', y: '0' })
  const [dimensions, setDimensions] = useState('')
  const [outputs, setOutputs] = useState<Result[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chooser = useId()
  const activeJob=useRef<{cancel:()=>void}|null>(null)
  const generation=useRef(0)
  useEffect(()=>()=>{generation.current++;activeJob.current?.cancel()},[])
  useEffect(() => { if (given) { generation.current++;activeJob.current?.cancel();activeJob.current=null;setBusy(false);setFiles(given); setOutputs([]); setError(''); setDimensions('') } }, [given])
  const input = files[0]
  useEffect(() => {
    if (pdf || !input) return
    let active = true
    void getImageFileSize(input).then(([w, h]) => {
      if (active) { setDimensions(w + ' × ' + h + ' px'); setFields({ width: '', height: '', x: '0', y: '0' }) }
    }, e => { if (active) { setDimensions(''); setError(e instanceof Error ? e.message : 'Could not open image.') } })
    return () => { active = false }
  }, [pdf, input])
  function invalidate() { setOutputs([]); setError('') }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true); invalidate();const seq=++generation.current
    try {
      let result: Result[]
      if (isPdf(id)) { const job=startPdf({id,files,selection,angle,margins:id==='crop-pdf'?{
        top:number(margins.top)??0,right:number(margins.right)??0,
        bottom:number(margins.bottom)??0,left:number(margins.left)??0,
      }:undefined});activeJob.current=job;result=await job.promise }
      else {
        if (files.length !== 1) throw new Error('Choose one image.')
        result = [await runImage(id, files[0], {
          format, quality: quality / 100, width: number(fields.width), height: number(fields.height), x: number(fields.x), y: number(fields.y)
        })]
      }
      if(seq===generation.current)setOutputs(result)
    } catch (e) { if(seq===generation.current)setError(e instanceof Error ? e.message : 'Processing failed. Try another file.') }
    finally { if(seq===generation.current){activeJob.current=null;setBusy(false)} }
  }
  function move(i: number, offset: number) {
    setFiles(f => { const next = f.slice(); [next[i], next[i + offset]] = [next[i + offset], next[i]]; return next })
    invalidate()
  }
  const range = id === 'extract-pdf-pages' || id === 'reorder-pdf' || id === 'rotate-pdf' || id === 'crop-pdf' || split
  const resize = id === 'resize-image', crop = id === 'crop-image'
  return <section className="media-tool pc-media-workbench" aria-label={title}>
    <p>{detail}</p>
    <p className={note}>{pdf ? 'Up to 75 MiB total and 300 pages. Password-protected PDFs are not supported. Copied pages may not retain document-level bookmarks or forms.' : 'PNG, JPEG or WebP input. Up to 25 MiB and 20 megapixels. Export is a single still image and strips source metadata.'}</p>
    <form onSubmit={submit} className="pc-media-fields">
      <fieldset className={panel} disabled={busy}>
        <legend className="pc-media-heading"><span>01 / Source {multi ? 'files' : 'file'}</span></legend>
        <label htmlFor={chooser} className="block text-sm">{multi ? 'Choose PDFs' : 'Choose a file'}</label>
        <input id={chooser} className="pc-media-source" type="file" accept={pdf ? '.pdf,application/pdf' : '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp'} multiple={multi} onChange={e => {
          setFiles(Array.from(e.currentTarget.files ?? [])); setDimensions(''); invalidate(); e.currentTarget.value = ''
        }} />
        {files.length > 0 && <ol className="pc-media-file-list">{files.map((file, i) => <li key={file.name + file.size + file.lastModified + i} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="pc-media-file-name">{file.name} ({size(file.size)})</span>
          {multi && <>
            <button type="button" className={action} disabled={i === 0} onClick={() => move(i, -1)} aria-label={'Move ' + file.name + ' up'}>↑</button>
            <button type="button" className={action} disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label={'Move ' + file.name + ' down'}>↓</button>
          </>}
          <button type="button" className={action} onClick={() => { setFiles(files.filter((_, j) => i !== j)); setDimensions(''); invalidate() }} aria-label={'Remove ' + file.name}>Remove</button>
        </li>)}</ol>}
        {!pdf && dimensions && <p className={note}>Stored dimensions: {dimensions}</p>}
      </fieldset>
      {!multi && <fieldset className={panel} disabled={busy}>
        <legend className="pc-media-heading"><span>02 / Output settings</span></legend>
        {range && <label className={labelStyle}>{split ? 'Page groups' : id === 'reorder-pdf' ? 'New page order' : 'Pages'}
          <input className={field} type="text" maxLength={2000} value={selection} placeholder={split ? '1-3; 4-6' : id === 'reorder-pdf' ? '3, 1, 2' : '1-3, 6'} onChange={e => { setSelection(e.target.value); invalidate() }} required={id === 'extract-pdf-pages' || id === 'reorder-pdf'} />
        </label>}
        {split && <p className={note}>Separate groups with semicolons. Leave blank to make one PDF per page (up to 25 files).</p>}
        {id === 'crop-pdf' && <>
          <p className={note}>Leave pages blank to crop all pages. Margins are measured in PDF units (usually points) from each page’s visible edges, even when the page is rotated.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{(['top', 'right', 'bottom', 'left'] as const).map(edge => <label key={edge} className={labelStyle}>{edge[0].toUpperCase()+edge.slice(1)} margin
            <input className={field + ' w-full'} type="number" inputMode="decimal" min={0} step="any" value={margins[edge]} onChange={e => { setMargins(prev => ({ ...prev, [edge]: e.target.value })); invalidate() }} />
          </label>)}</div>
          <p className={note}><strong>Not redaction:</strong> Cropping hides content outside the visible box. That content is still in the file and can be recovered. Editing can also invalidate digital signatures.</p>
        </>}
        {id === 'rotate-pdf' && <>
          <label className={labelStyle}>Clockwise angle<select className={field} value={angle} onChange={e => { setAngle(Number(e.target.value) as 90 | 180 | 270); invalidate() }}><option value={90}>90°</option><option value={180}>180°</option><option value={270}>270°</option></select></label>
          <p className={note}>Leave pages blank to rotate all pages.</p>
        </>}
        {!pdf && <>
          {(resize || crop) && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{(crop ? ['x', 'y', 'width', 'height'] as const : ['width', 'height'] as const).map(key => <label key={key} className={labelStyle}>{key === 'x' ? 'Left' : key === 'y' ? 'Top' : key === 'width' ? 'Width' : 'Height'} (px)
            <input className={field + ' w-full'} type="number" min={key === 'x' || key === 'y' ? 0 : 1} max={8192} step={1} required={crop} value={fields[key]} onChange={e => { setFields(prev => ({ ...prev, [key]: e.target.value })); invalidate() }} />
          </label>)}</div>}
          {resize && <p className={note}>Leave one dimension blank to maintain proportions. Setting both can stretch the image.</p>}
          {crop && <p className={note}>Coordinates use the browser’s displayed orientation, which can differ from stored dimensions.</p>}
          <label className={labelStyle}>Output format<select className={field} value={format} onChange={e => { setFormat(e.target.value as Format); invalidate() }}>{Object.entries(formatLabel).filter(([value]) => id !== 'compress-image' || value !== 'image/png').map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {format !== 'image/png' && <label className={labelStyle}>Quality ({quality}%)<input type="range" min={10} max={100} step={1} value={quality} onChange={e => { setQuality(Number(e.target.value)); invalidate() }} /></label>}
          {format === 'image/jpeg' && <p className={note}>Transparent pixels are filled with white for JPEG.</p>}
        </>}
      </fieldset>}
      <div className="pc-media-action-row"><button className="pc-media-primary" type="submit" disabled={busy || files.length < (multi ? 2 : 1)}>{busy ? 'Processing…' : title}</button>
      {pdf&&busy&&<button className={action+' ml-2'} type="button" onClick={()=>activeJob.current?.cancel()}>Cancel PDF processing</button>}</div>
    </form>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {outputs.length > 0 && <div role="status" className="pc-media-outputs"><p className="pc-media-heading"><span>Export</span><span className="pc-media-spec">{outputs.length} {outputs.length===1?'file':'files'}</span></p>
      <p>{outputs.length === 1 ? 'File ready.' : outputs.length + ' files ready.'}{id === 'compress-image' && outputs[0].blob.size >= (files[0]?.size ?? Infinity) ? ' Output is not smaller than the original. Try lowering quality or using WebP.' : ''}</p>
      <ul className="pc-media-file-list">{outputs.map((result, i) => <Download key={result.name + i} result={result} onOutput={onOutput} />)}</ul>
    </div>}
  </section>
}

export function PdfTool({ toolId, files,onOutput }: MediaProps) { return isPdf(toolId) ? <Form key={toolId} id={toolId} given={files} onOutput={onOutput} /> : null }
export function ImageTool({ toolId, files,onOutput }: MediaProps) { return isImage(toolId) ? <Form key={toolId} id={toolId} given={files} onOutput={onOutput} /> : null }
export default function MediaTool(props: MediaProps) { return isPdf(props.toolId) ? <PdfTool {...props} /> : <ImageTool {...props} /> }
