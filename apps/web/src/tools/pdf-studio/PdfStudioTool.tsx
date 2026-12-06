import { useCallback,useEffect,useRef,useState } from 'react'
import { AnnotationMode,getDocument,GlobalWorkerOptions,type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { Button } from '../../components/button'
import '../media/workbench.css'
import './studio.css'
import { angle,exportStudio,fontFor,MAX_BYTES,MAX_FILES,MAX_PAGES,move,readSource,validateStamp,type Entry,type Position,type Source,type Stamp } from './studio'

GlobalWorkerOptions.workerSrc=workerUrl
type Props={toolId:string;files?:File[];onOutput?:(file:File)=>void}
const displayError=(e:unknown)=>e instanceof Error?e.message:'Could not finish the PDF operation.'
const pageLabel=(p:Entry,sources:Source[])=>`${sources.find(s=>s.id===p.source)?.name??'PDF'} · page ${p.index+1}`
const spec=(title:string,detail?:string)=><p className="pc-media-heading"><span>{title}</span>{detail&&<span className="pc-media-spec">{detail}</span>}</p>

function Proof({source,entry,order}:{source:Source;entry:Entry;order:number}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const [status,setStatus]=useState('Rendering preview…'),[error,setError]=useState('')
  useEffect(()=>{
    let active=true,task:ReturnType<typeof getDocument>|undefined,render:RenderTask|undefined
    const prepare=async()=>{
      setStatus('Rendering preview…');setError('')
      try {
        const file=await exportStudio([source],[entry])
        if(!active)return
        const data=new Uint8Array(await file.arrayBuffer())
        if(!active)return
        task=getDocument({data,enableXfa:false,disableAutoFetch:true,useWasm:false,useWorkerFetch:false,stopAtErrors:true,maxImageSize:16_000_000,canvasMaxAreaInBytes:64_000_000})
        const doc=await task.promise
        if(!active)return
        const pdfPage=await doc.getPage(1)
        if(!active||!canvas.current)return
        const atOne=pdfPage.getViewport({scale:1})
        if(!Number.isFinite(atOne.width*atOne.height)||atOne.width<=0||atOne.height<=0)throw new Error('This page has invalid dimensions.')
        const viewport=pdfPage.getViewport({scale:Math.min(1.5,1080/Math.max(atOne.width,atOne.height))})
        // Offscreen canvas isolates overlapping PDF.js tasks when switching pages quickly.
        const next=document.createElement('canvas')
        next.width=Math.max(1,Math.ceil(viewport.width));next.height=Math.max(1,Math.ceil(viewport.height))
        render=pdfPage.render({canvas:next,viewport,annotationMode:AnnotationMode.DISABLE})
        await render.promise
        if(!active||!canvas.current)return
        canvas.current.width=next.width;canvas.current.height=next.height
        canvas.current.getContext('2d')?.drawImage(next,0,0)
        next.width=next.height=0
        setStatus('')
      }catch(e){if(active){setError(displayError(e));setStatus('')}}
      finally{if(active)await task?.destroy().catch(()=>{})}
    }
    void prepare()
    return ()=>{active=false;render?.cancel();void task?.destroy().catch(()=>{})}
  },[source,entry])
  return <figure className="pc-media-preview">
    <figcaption>{spec('02 / Page proof',`PAGE ${order+1}`)}</figcaption>
    {status&&<p role="status" className="pc-media-note">{status}</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="pc-media-preview-stage studio-proof" hidden={Boolean(status||error)}>
      <canvas ref={canvas} role="img" aria-label={`Preview of output page ${order+1}`}/>
    </div>
    {entry.stamp&&<p className="pc-media-file-name">{entry.stamp.kind==='watermark'?'Watermark':'Note'} · {entry.stamp.text}</p>}
  </figure>
}

function Export({file,onOutput}:{file:File;onOutput?:Props['onOutput']}) {
  const [url,setUrl]=useState('')
  useEffect(()=>{const next=URL.createObjectURL(file);setUrl(next);return()=>URL.revokeObjectURL(next)},[file])
  return <div className="pc-media-outputs">
    {spec('04 / Export ready','PDF')}
    <div className="pc-media-action-row">
      {url&&<a href={url} download={file.name} className="pc-media-download">Download organized PDF</a>}
      {onOutput&&<Button type="button" variant="secondary" onClick={()=>onOutput(file)}>Use in another tool</Button>}
    </div>
  </div>
}

export default function PdfStudioTool({files,onOutput}:Props) {
  const [sources,setSources]=useState<Source[]>([]),[pages,setPages]=useState<Entry[]>([])
  const [selected,setSelected]=useState<number>(),[pending,setPending]=useState(false)
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[output,setOutput]=useState<File>()
  const [text,setText]=useState(''),[position,setPosition]=useState<Position>('center')
  const [style,setStyle]=useState<Stamp['kind']>('watermark'),[scope,setScope]=useState<'page'|'all'>('page')
  const next=useRef(1),running=useRef(false),seen=useRef(new WeakSet<File>())
  const old=useRef({sources,pages})
  const activeIndex=pages.findIndex(p=>p.id===selected)
  const entry=pages[activeIndex],source=sources.find(s=>s.id===entry?.source)

  const append=useCallback(async (files:File[])=>{
    if(!files.length||running.current)return
    running.current=true;setPending(true);setError('');setNotice('')
    try {
      const {sources,pages:currentPages}=old.current
      if(sources.length+files.length>MAX_FILES)throw new Error('Open up to eight PDFs at a time.')
      if([...sources.map(s=>s.file),...files].reduce((n,f)=>n+f.size,0)>MAX_BYTES)throw new Error('Source PDFs are limited to 60 MiB combined.')
      const added:Source[]=[], newPages:Entry[]=[]
      for(const f of files){
        const source=await readSource(f,next.current++)
        if(currentPages.length+newPages.length+source.document.getPageCount()>MAX_PAGES)throw new Error('The project can contain at most 150 pages.')
        added.push(source)
        for(let i=0;i<source.document.getPageCount();i++)newPages.push({source:source.id,index:i,id:next.current++,rotation:0})
      }
      files.forEach(f=>seen.current.add(f))
      old.current={sources:[...sources,...added],pages:[...currentPages,...newPages]}
      setSources(old.current.sources);setPages(old.current.pages);setSelected(id=>id??newPages[0]?.id);setOutput(undefined)
      setNotice(`Added ${newPages.length} ${newPages.length===1?'page':'pages'}.`)
    }catch(e){setError(displayError(e))}
    finally{running.current=false;setPending(false)}
  },[])
  useEffect(()=>{
    const staged=files?.filter(f=>!seen.current.has(f))??[]
    if(!pending&&staged.length){
      // Mark incoming references to avoid retrying a failed intake indefinitely.
      staged.forEach(f=>seen.current.add(f));void append(staged)
    }
  },[files,append,pending])
  function edit(nextPages:Entry[],pick=selected,message='') {
    old.current={sources,pages:nextPages};setPages(nextPages);setSelected(pick);setOutput(undefined);setError('');setNotice(message)
  }
  function duplicate(){
    if(!entry||pages.length>=MAX_PAGES)return
    const clone={...entry,id:next.current++}
    edit([...pages.slice(0,activeIndex+1),clone,...pages.slice(activeIndex+1)],clone.id,'Page duplicated.')
  }
  function remove(){
    if(!entry||pages.length<2)return
    const remaining=pages.filter(p=>p.id!==entry.id)
    edit(remaining,remaining[Math.min(activeIndex,remaining.length-1)].id,'Page removed from the export.')
  }
  async function stamp(remove:boolean){
    if(!entry||!source||running.current)return
    if(remove){edit(pages.map(p=>p.id===entry.id||scope==='all'?{...p,stamp:undefined}:p),selected,'Text removed.');return}
    running.current=true;setPending(true)
    try{
      const value={text,position,kind:style}
      value.text=validateStamp(text,await fontFor(value))
      edit(pages.map(p=>p.id===entry.id||scope==='all'?{...p,stamp:value}:p),selected,'Text applied.')
    }catch(e){setError(displayError(e))}
    finally{running.current=false;setPending(false)}
  }
  async function exp(){
    if(running.current)return
    running.current=true;setPending(true);setError('');setNotice('');setOutput(undefined)
    try{
      const blob=await exportStudio(sources,pages)
      setOutput(new File([blob],'paperclip-organized.pdf',{type:blob.type}))
      setNotice(`Exported ${pages.length} ${pages.length===1?'page':'pages'}.`)
    }catch(e){setError(displayError(e))}
    finally{running.current=false;setPending(false)}
  }
  function reset(){
    old.current={sources:[],pages:[]};setSources([]);setPages([]);setSelected(undefined);setOutput(undefined);setError('');setNotice('Project cleared.')
  }
  return <section className="pc-media-workbench pc-studio" aria-label="PDF Studio workspace">
    {spec('01 / Source documents','PDF')}
    <label className="pc-media-source">Add PDFs<input type="file" multiple accept=".pdf,application/pdf" disabled={pending} onChange={e=>{const added=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';void append(added)}}/></label>
    <p className="pc-media-note">Up to 8 PDFs, 60 MiB combined and 150 output pages. Files stay in this browser tab. Password-protected or damaged PDFs cannot be edited.</p>
    {entry&&source&&<div className="studio-columns">
      <div className="pc-media-fields">
        {spec('Page order',`${pages.length} ${pages.length===1?'PAGE':'PAGES'}`)}
        <ol className="studio-pages" aria-label="Output page order">
          {pages.map((p,i)=><li key={p.id}><button type="button" disabled={pending} aria-current={p.id===selected?'true':undefined} onClick={()=>setSelected(p.id)}>
            <span className="studio-page-number">{i+1}</span><span>{pageLabel(p,sources)}{p.stamp&&<small>Text applied</small>}</span>{p.rotation!==0&&<small className="studio-page-number">{p.rotation}°</small>}
          </button></li>)}
        </ol>
        <div className="pc-media-action-row" aria-label="Selected page actions">
          <Button type="button" variant="secondary" disabled={pending||activeIndex===0} onClick={()=>edit(move(pages,activeIndex,-1))}>Move up</Button>
          <Button type="button" variant="secondary" disabled={pending||activeIndex===pages.length-1} onClick={()=>edit(move(pages,activeIndex,1))}>Move down</Button>
          <Button type="button" variant="secondary" disabled={pending} onClick={()=>edit(pages.map(p=>p.id===entry.id?{...p,rotation:angle(p.rotation+90)}:p))}>Rotate 90°</Button>
          <Button type="button" variant="secondary" disabled={pending||pages.length>=MAX_PAGES} onClick={duplicate}>Duplicate page</Button>
          <Button type="button" variant="secondary" disabled={pending||pages.length<2} onClick={remove}>Delete page</Button>
        </div>
      </div>
      <Proof key={entry.id} entry={entry} source={source} order={activeIndex}/>
    </div>}
    {entry&&<fieldset className="pc-media-fields" disabled={pending}>
      <legend className="pc-media-heading">03 / Add visible text</legend>
      <div className="studio-controls">
        <label className="field">Text style<select value={style} onChange={e=>setStyle(e.target.value as Stamp['kind'])}><option value="watermark">Watermark</option><option value="note">Page note</option></select></label>
        <label className="field">Position<select value={position} onChange={e=>setPosition(e.target.value as Position)}><option value="center">Center</option><option value="top-left">Top left</option><option value="bottom-right">Bottom right</option></select></label>
        <label className="field">Apply to<select value={scope} onChange={e=>setScope(e.target.value as 'page'|'all')}><option value="page">Selected page</option><option value="all">All pages</option></select></label>
      </div>
      <label className="field">Text to place<input maxLength={100} value={text} onChange={e=>setText(e.target.value)} placeholder="For example: DRAFT"/></label>
      <div className="pc-media-action-row"><Button type="button" variant="secondary" onClick={()=>void stamp(false)}>Apply text</Button><Button type="button" variant="secondary" disabled={scope==='page'?!entry.stamp:!pages.some(p=>p.stamp)} onClick={()=>void stamp(true)}>Remove text</Button></div>
      <p className="pc-media-note">Each page can hold one text mark. It is baked into the exported PDF, not a digital signature or a redaction. Page copies may not preserve document-level forms or bookmarks. Exports are not sanitized.</p>
    </fieldset>}
    {pages.length>0&&<div className="pc-media-action-row"><Button type="button" disabled={pending} onClick={()=>void exp()}>{pending?'Working…':'Export PDF'}</Button><Button type="button" variant="ghost" disabled={pending} onClick={reset}>Clear project</Button></div>}
    {notice&&<p role="status" className="pc-media-note">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {output&&<Export file={output} onOutput={onOutput}/>}
  </section>
}
