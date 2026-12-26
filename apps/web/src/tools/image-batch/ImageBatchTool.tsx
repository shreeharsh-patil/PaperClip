import '../media/workbench.css'
import { useEffect,useState } from 'react'
import { defaults,ids,inspect,run,type Id } from './engine'
import { MB,type Result } from '../media/engine'

type Props={toolId:string;files?:File[]}
type Outcome={index:number;name:string;result?:Result;report?:Awaited<ReturnType<typeof inspect>>;error?:string}
const field='w-full rounded-lg border border-border bg-background p-2'
function Download({name,blob}:Result) {
  const [url,setUrl]=useState('')
  useEffect(()=>{const value=URL.createObjectURL(blob);setUrl(value);return()=>URL.revokeObjectURL(value)},[blob])
  return url?<a className="pc-media-download" href={url} download={name}>Download {name}</a>:null
}
function Tool({id,files}:{id:Id;files?:File[]}) {
  const batch=id==='batch-resize', metadata=id==='image-metadata'
  const strength=id==='grayscale-image'||id==='blur-image'||id==='sharpen-image'
  const [picked,setPicked]=useState<File[]|null>(null),[reports,setReports]=useState<Outcome[]>([])
  const [opts,setOpts]=useState({...defaults,amount:id==='grayscale-image'?100:id==='blur-image'?8:defaults.amount})
  const [busy,setBusy]=useState(false),[problem,setProblem]=useState('')
  const selected=picked??files??[]
  // A download must never reflect settings that are no longer shown.
  const change=(next:typeof opts)=>{setOpts(next);setReports([]);setProblem('')}
  const action=async()=>{
    setProblem('');setReports([])
    if (!selected.length) {setProblem('Select a PNG, JPEG or WebP file first.');return}
    if ((!batch&&selected.length>1)||selected.length>12||selected.reduce((a,b)=>a+b.size,0)>75*MB) {setProblem(batch?'Choose at most 12 images (75 MiB combined).':'Choose one image.');return}
    setBusy(true)
    let retained=0
    try {
      for (const [index,file] of selected.entries()) {
        let row:Outcome={index,name:file.name}
        try {
          if(metadata) row.report=await inspect(file)
          else {
            const result=await run(id,file,opts)
            if(retained+result.blob.size>100*MB) throw new Error('Combined outputs would exceed 100 MiB. Process fewer files at a time.')
            retained+=result.blob.size
            row.result=result
          }
        } catch(e) {row={...row,error:e instanceof Error?e.message:'Could not process this image.'}}
        setReports(prev=>[...prev,row])
      }
    } finally {setBusy(false)}
  }
  return <section className="pc-media-workbench" aria-label="Image workspace">
    <p className="pc-media-heading"><span>01 / Source</span><span className="pc-media-spec">PNG · JPEG · WEBP</span></p>
    <label className="pc-media-source">{batch?'Images':'Image'}
      <input className={field} type="file" accept="image/png,image/jpeg,image/webp" multiple={batch} disabled={busy} onChange={e=>{setPicked(Array.from(e.currentTarget.files??[]));setReports([]);setProblem('')}} />
    </label>
    {selected.length>0&&<ul className="pc-media-file-list pc-media-file-name">{selected.slice(0,12).map((f,i)=><li key={i}>{f.name}</li>)}</ul>}
    {(strength||batch||id==='image-watermark')&&<p className="pc-media-heading"><span>02 / Output settings</span></p>}
    {batch&&<div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1">Maximum width (px)<input className={field} type="number" min={1} max={8192} value={opts.maxWidth||''} onChange={e=>change({...opts,maxWidth:Number(e.currentTarget.value)})} disabled={busy}/></label>
      <label className="grid gap-1">Maximum height (px)<input className={field} type="number" min={1} max={8192} value={opts.maxHeight||''} onChange={e=>change({...opts,maxHeight:Number(e.currentTarget.value)})} disabled={busy}/></label>
    </div>}
    {strength&&<label className="grid gap-1">{id==='blur-image'?`Blur radius: ${opts.amount} px`:`Strength: ${opts.amount}%`}<input type="range" min={0} max={100} value={opts.amount} onChange={e=>change({...opts,amount:Number(e.currentTarget.value)})} disabled={busy}/></label>}
    {id==='image-watermark'&&<><label className="grid gap-1">Watermark text<input className={field} type="text" maxLength={120} placeholder="© Your name" value={opts.label} onChange={e=>change({...opts,label:e.currentTarget.value})} disabled={busy}/></label><label className="grid gap-1">Opacity: {opts.opacity}%<input type="range" min={1} max={100} value={opts.opacity} onChange={e=>change({...opts,opacity:Number(e.currentTarget.value)})} disabled={busy}/></label></>}
    <p className="pc-media-note">{metadata?'Reports stored dimensions and recognized metadata blocks without reading or displaying their values. PNG, JPEG and WebP only.':batch?'Resize up to 12 files proportionally to fit the box, without upscaling. Downloads are separate PNG files.':id==='remove-metadata'?'Exports fresh PNG pixels without carrying over original EXIF, XMP or text blocks. The browser may write its own PNG information.':strength?'PNG output from one still frame, up to 20 megapixels.':'Adds text at the bottom right and saves a PNG. Only the still frame is exported.'}</p>
    <button className="pc-media-primary" disabled={busy} type="button" onClick={()=>void action()}>{busy?'Processing…':metadata?'Inspect metadata':batch?'Resize selected images':'Process image'}</button>
    {problem&&<p role="alert">{problem}</p>}
    <div className="pc-media-outputs" aria-live="polite">{reports.length>0&&<p className="pc-media-heading"><span>{metadata?'Inspection':'Exports'}</span><span className="pc-media-spec">{reports.length} {reports.length===1?'file':'files'}</span></p>}{reports.map(({index,name,result,report,error})=><div key={index}>
      {error&&<p role="alert">{name}: {error}</p>}
      {result&&<Download {...result}/>}
      {report&&<dl className="pc-media-data"><div><dt>File</dt><dd>{report.file}</dd></div><div><dt>Format</dt><dd>{report.format}</dd></div><div><dt>Stored dimensions</dt><dd>{report.headerWidth} × {report.headerHeight} px</dd></div><div><dt>File size</dt><dd>{report.bytes.toLocaleString()} bytes</dd></div><div><dt>Recognized blocks</dt><dd>{report.blocks.join(', ')||'None detected'}</dd></div></dl>}
    </div>)}</div>
  </section>
}
export default function ImageBatchTool({toolId,files}:Props) {
  if(!(ids as readonly string[]).includes(toolId)) return <p>This image tool is not available.</p>
  return <Tool key={toolId} id={toolId as Id} files={files}/>
}
