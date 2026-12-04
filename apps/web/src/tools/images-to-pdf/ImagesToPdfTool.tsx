import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/button'
import '../media/workbench.css'
import { defaultImagePdf, makeImagePdf, MAX_IMAGE_BYTES, MAX_IMAGES, type PdfImageOptions } from './engine'

type Props={toolId:string;files?:File[];onOutput?:(file:File)=>void}
type Source={id:number;file:File}

function Export({file,onOutput}:{file:File;onOutput?:Props['onOutput']}) {
  const [url,setUrl]=useState('')
  useEffect(()=>{
    const next=URL.createObjectURL(file);setUrl(next)
    return ()=>URL.revokeObjectURL(next)
  },[file])
  return <div className="pc-media-action-row">
    {url&&<a href={url} download={file.name} className="pc-media-download">Download PDF</a>}
    {onOutput&&<Button type="button" variant="secondary" onClick={()=>onOutput(file)}>Use in another tool</Button>}
  </div>
}

export default function ImagesToPdfTool({files,onOutput}:Props) {
  const [sources,setSources]=useState<Source[]>([])
  const [options,setOptions]=useState(defaultImagePdf)
  const [output,setOutput]=useState<File>()
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const count=useRef(0),last=useRef<File[]|undefined>(undefined),run=useRef<AbortController|undefined>(undefined)
  const reset=()=>{setOutput(undefined);setMessage('');setError('')}
  function changeFiles(next:Source[]){
    if(next.length>MAX_IMAGES||next.reduce((sum,s)=>sum+s.file.size,0)>MAX_IMAGE_BYTES){
      setError('Choose up to 12 images totaling 48 MiB.');return
    }
    reset();setSources(next)
  }
  useEffect(()=>{
    if(files?.length&&last.current!==files){
      last.current=files
      // An in-progress conversion can finish only for its original selection.
      run.current?.abort()
      changeFiles(files.map(file=>({file,id:++count.current})))
    }
  },[files])
  useEffect(()=>()=>run.current?.abort(),[])
  function move(from:number,to:number){
    const list=[...sources]
    ;[list[from],list[to]]=[list[to],list[from]]
    changeFiles(list)
  }
  function configure<K extends keyof PdfImageOptions>(key:K,value:PdfImageOptions[K]){
    reset();setOptions(prev=>({...prev,[key]:value}))
  }
  async function exportPdf(){
    if(run.current||!sources.length)return
    const controller=new AbortController();run.current=controller
    reset();setPending(true);setMessage('Preparing images…')
    try{
      const file=await makeImagePdf(sources.map(s=>s.file),options,controller.signal,done=>setMessage(`Prepared ${done} of ${sources.length} pages.`))
      if(!controller.signal.aborted){setOutput(file);setMessage('PDF ready.')}
    }catch(e){
      if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not create a PDF.')
    }finally{
      if(run.current===controller){run.current=undefined;setPending(false);if(controller.signal.aborted)setMessage('Export cancelled.')}
    }
  }
  return <section className="pc-media-workbench" aria-label="Images to PDF workspace">
    <label className="pc-media-source">Add images<input type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" multiple disabled={pending} onChange={e=>{
      const list=Array.from(e.currentTarget.files??[])
      e.currentTarget.value=''
      if(list.length)changeFiles([...sources,...list.map(file=>({file,id:++count.current}))])
    }}/></label>
    <p className="pc-media-note">Up to 12 PNG, JPEG, or WebP images, 48 MiB combined. One image per page, on a white background. Large images are scaled for export.</p>
    {sources.length>0&&<ol className="form-stack" aria-label="PDF image order">{sources.map(({id,file},i)=>
      <li key={id}><strong className="pc-media-file-name">{file.name}</strong>
        <div className="pc-media-action-row">
          <Button type="button" variant="secondary" disabled={pending||i===0} aria-label={`Move image ${i+1} up`} onClick={()=>move(i,i-1)}>Move up</Button>
          <Button type="button" variant="secondary" disabled={pending||i===sources.length-1} aria-label={`Move image ${i+1} down`} onClick={()=>move(i,i+1)}>Move down</Button>
          <Button type="button" variant="ghost" disabled={pending} aria-label={`Remove image ${i+1}`} onClick={()=>changeFiles(sources.filter(s=>s.id!==id))}>Remove</Button>
        </div>
      </li>)}</ol>}
    <div className="pc-media-fields">
      <label className="field">Paper size<select disabled={pending} value={options.size} onChange={e=>configure('size',e.target.value as PdfImageOptions['size'])}><option>A4</option><option>Letter</option></select></label>
      <label className="field">Orientation<select disabled={pending} value={options.orientation} onChange={e=>configure('orientation',e.target.value as PdfImageOptions['orientation'])}><option value="auto">Automatic per page</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
      <label className="field">Margin<select disabled={pending} value={options.margin} onChange={e=>configure('margin',Number(e.target.value) as PdfImageOptions['margin'])}><option value="0">None</option><option value="18">¼ inch</option><option value="36">½ inch</option></select></label>
    </div>
    <div className="pc-media-action-row">
      <Button type="button" disabled={pending||!sources.length} onClick={()=>void exportPdf()}>Create PDF</Button>
      {pending&&<Button type="button" variant="secondary" onClick={()=>run.current?.abort()}>Cancel export</Button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    <p role="status">{message}</p>
    {output&&<Export file={output} onOutput={onOutput}/>}
  </section>
}
