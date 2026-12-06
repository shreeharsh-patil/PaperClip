import '../media/workbench.css'
import { useEffect,useRef,useState } from 'react'
import { AnnotationMode, getDocument, GlobalWorkerOptions, PasswordResponses, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { zip } from 'fflate'
import { Button } from '../../components/button'
import { downloadText } from '../../files'
import { fileStem, joinText, maxPdfBytes, maxPdfPages, maxRasterPixels, rasterDimensions, selectedPages } from './core'
import './reader.css'

GlobalWorkerOptions.workerSrc=workerUrl
type Props={toolId:string;files?:File[];onOutput?:(file:File)=>void}
type Format='image/png'|'image/jpeg'
type Cancel={cancelled:boolean;render?:RenderTask}
type Output={blob:Blob;name:string}
function save({blob,name}:Output) {
  const URLString=URL.createObjectURL(blob); const a=document.createElement('a')
  a.href=URLString;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(URLString),3000)
}
async function canvasFor(doc:PDFDocumentProxy,num:number,scale:number,job:Cancel){
  const page=await doc.getPage(num)
  if(job.cancelled)throw new DOMException('Cancelled','AbortError')
  const base=page.getViewport({scale:1})
  const {w,h}=rasterDimensions(base.width,base.height,scale)
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  try{
    job.render=page.render({canvas,viewport:page.getViewport({scale}),annotationMode:AnnotationMode.DISABLE,background:'#ffffff'})
    await job.render.promise
    return canvas
  }catch(e){canvas.width=0;canvas.height=0;throw e}
  finally{job.render=undefined}
}
function release(canvas:HTMLCanvasElement){canvas.width=0;canvas.height=0}
function archive(files:Record<string,Uint8Array<ArrayBuffer>>,job:Cancel){
 return new Promise<Blob>((resolve,reject)=>{
   zip(files,{level:0},(e,out)=>{
      if(job.cancelled){reject(new DOMException('Cancelled','AbortError'));return}
      if(e){reject(new Error('Could not package the image files.'));return}
      resolve(new Blob([Uint8Array.from(out)],{type:'application/zip'}))
   })
 })
}
export default function PdfReaderTool({toolId,files,onOutput}:Props){
  const viewer=toolId==='pdf-viewer', isText=toolId==='pdf-to-text'
  const [file,setFile]=useState<File>(),[doc,setDoc]=useState<PDFDocumentProxy>(),[openStatus,setOpenStatus]=useState(''),[openError,setOpenError]=useState('')
  const [passwordMode,setPasswordMode]=useState<number>(), [password,setPassword]=useState('')
  const pass=useRef<((text:string)=>void)|undefined>(undefined)
  const [pageNumber,setPageNumber]=useState(1),[scale,setScale]=useState(1),[previewError,setPreviewError]=useState('')
  const [selection,setSelection]=useState(''),[format,setFormat]=useState<Format>('image/png'),[outputScale,setOutputScale]=useState(1.5),[quality,setQuality]=useState(.88)
  const [query,setQuery]=useState(''),[matches,setMatches]=useState<number[]>([]),[searchStatus,setSearchStatus]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('')
  const [result,setResult]=useState<Output>(),[content,setContent]=useState('')
  const preview=useRef<HTMLCanvasElement|null>(null), work=useRef<Cancel|null>(null), searchId=useRef(0)
  function stop(){if(work.current){work.current.cancelled=true;work.current.render?.cancel();work.current=null}setBusy(false)}
  useEffect(()=>{if(files?.length===1)setFile(files[0]);else if(files&&files.length>1){setFile(undefined);setOpenError('Choose a single PDF.')}},[files])
  useEffect(()=>{
    stop();searchId.current++; setDoc(undefined);setPageNumber(1);setSelection('');setMatches([]);setStatus('');setError('');setResult(undefined);setContent('');setSearchStatus('');setPasswordMode(undefined);setPassword('');pass.current=undefined
    if(!file)return
    setOpenError('');setOpenStatus('Opening PDF…')
    let active=true, load:ReturnType<typeof getDocument>|undefined
    void (async()=>{
      if(!file.size||file.size>maxPdfBytes)throw new Error('Choose a PDF no larger than 48 MiB.')
      if(!new TextDecoder('latin1').decode(await file.slice(0,1024).arrayBuffer()).includes('%PDF-'))throw new Error('The file does not have a valid PDF header.')
      const data=await file.arrayBuffer();if(!active)return
      load=getDocument({data,stopAtErrors:true,useWasm:false,useWorkerFetch:false,enableXfa:false,maxImageSize:maxRasterPixels,canvasMaxAreaInBytes:4*maxRasterPixels})
      load.onPassword=(callback:(text:string)=>void,reason:number)=>{if(active){pass.current=callback;setPasswordMode(reason);setPassword('');setOpenStatus('')}}
      const opened=await load.promise
      if(!active)return
      if(opened.numPages<1||opened.numPages>maxPdfPages)throw new Error(`Choose a PDF with 1–${maxPdfPages} pages.`)
      setDoc(opened);setPasswordMode(undefined);pass.current=undefined;setOpenStatus(`${opened.numPages} ${opened.numPages===1?'page':'pages'} opened locally.`)
    })().catch(e=>{if(active){setOpenStatus('');setOpenError(e instanceof Error?e.message:'The PDF could not be opened.');void load?.destroy().catch(()=>{})}})
    return()=>{active=false;searchId.current++;if(work.current){work.current.cancelled=true;work.current.render?.cancel();work.current=null}pass.current=undefined;void load?.destroy().catch(()=>{})}
  },[file])
  useEffect(()=>{
    const target=preview.current
    if(!viewer||!doc||!target)return
    const job:Cancel={cancelled:false};setPreviewError('')
    const context=target.getContext('2d')
    if(context)context.clearRect(0,0,target.width,target.height)
    target.width=0;target.height=0
    void canvasFor(doc,pageNumber,scale,job).then(canvas=>{
      if(!job.cancelled){target.width=canvas.width;target.height=canvas.height;target.getContext('2d')?.drawImage(canvas,0,0)}
      release(canvas)
    },e=>{if(!job.cancelled)setPreviewError(e instanceof Error?e.message:'Page rendering failed.')})
    return()=>{job.cancelled=true;job.render?.cancel()}
  },[viewer,doc,pageNumber,scale])
  async function search() {
    if(!doc||!query.trim())return
    const seq=++searchId.current, needle=query.trim().toLocaleLowerCase()
    setMatches([]);setSearchStatus('Searching…')
    const found:number[]=[]
    try{
      const n=Math.min(doc.numPages,200);let remaining=4_000_000, scanned=0
      for(let i=1;i<=n;i++){
        const page=await doc.getPage(i)
        try{
          const text=joinText((await page.getTextContent()).items)
          if(seq!==searchId.current)return
          remaining-=text.length;if(remaining<0)break
          scanned=i
          if(text.toLocaleLowerCase().includes(needle))found.push(i)
        }finally{page.cleanup()}
      }
      if(seq!==searchId.current)return
      setMatches(found);if(found.length)setPageNumber(found[0])
      setSearchStatus(`${found.length} matching ${found.length===1?'page':'pages'}. Searched ${scanned} of ${doc.numPages} pages.`)
    }catch(e){if(seq===searchId.current)setSearchStatus(e instanceof Error?e.message:'Search failed.')}
  }
  async function run() {
    if(!doc||!file||busy)return
    setBusy(true);setError('');setStatus('');setResult(undefined);setContent('')
    const job:Cancel={cancelled:false};work.current=job
    try{
      const pages=selectedPages(selection,doc.numPages,isText?200:12)
      const prefix=fileStem(file.name)
      if(isText){
        const parts:string[]=[];let size=0
        for(const [i,n] of pages.entries()){
          if(job.cancelled)return
          setStatus(`Reading text on page ${i+1} of ${pages.length}…`)
          const page=await doc.getPage(n)
          try{
            const text=joinText((await page.getTextContent()).items)
            size+=text.length;if(size>4_000_000)throw new Error('Text output is too large. Select fewer pages.')
            if(text)parts.push(`Page ${n}\n${text}`)
          } finally {page.cleanup()}
        }
        if(job.cancelled)return
        const out=parts.join('\n\n')
        if(!out)throw new Error('No embedded text found on the selected pages. Scanned pages need OCR, which this tool does not perform.')
        setContent(out);setStatus(`Extracted embedded text from ${parts.length} of ${pages.length} selected pages.`)
      }else{
        const outputFiles:Record<string,Uint8Array<ArrayBuffer>>=Object.create(null)
        let total=0
        for(const [i,n] of pages.entries()){
          if(job.cancelled)return
          setStatus(`Rendering page ${i+1} of ${pages.length}…`)
          const canvas=await canvasFor(doc,n,outputScale,job)
          try{
            const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,format,quality))
            if(!blob||blob.type!==format)throw new Error('The browser could not create the selected image format.')
            if(job.cancelled)return
            const name=`${prefix}-page-${n}.${format==='image/png'?'png':'jpg'}`
            if(pages.length===1){setResult({blob,name});break}
            total+=blob.size
            if(total>56*1024*1024)throw new Error('The image batch is too large. Choose fewer pages or a lower scale.')
            outputFiles[name]=new Uint8Array(await blob.arrayBuffer())
          }finally{release(canvas)}
        }
        if(job.cancelled)return
        if(pages.length>1){const blob=await archive(outputFiles,job);if(job.cancelled)return;setResult({blob,name:`${prefix}-images.zip`})}
        setStatus(`${pages.length} ${pages.length===1?'image is':'images are'} ready.`)
      }
    }catch(e){if(!job.cancelled){setStatus('');setError(e instanceof Error?e.message:'Processing failed.')}}
    finally{if(work.current===job){work.current=null;setBusy(false)}}
  }
  function invalidate(){setResult(undefined);setContent('');setStatus('');setError('')}
  return <div className="form-stack pc-pdf-reader pc-media-workbench" aria-label="PDF workspace">
    <p className="pc-media-heading"><span>01 / Source document</span><span className="pc-media-spec">PDF</span></p>
    <label className="field">Choose a PDF<input type="file" accept=".pdf,application/pdf" onChange={e=>{setFile(e.currentTarget.files?.[0]);e.currentTarget.value='';setOpenError('');setOpenStatus('')}}/></label>
    {file&&<p className="pc-media-file-name">{file.name}</p>}
    {openStatus&&<p role="status">{openStatus}</p>}
    {openError&&<p role="alert">{openError}</p>}
    {passwordMode!=null&&<form className="form-stack" onSubmit={e=>{e.preventDefault();pass.current?.(password);setPassword('');setPasswordMode(undefined);setOpenStatus('Opening PDF…')}}><label className="field">{passwordMode===PasswordResponses.INCORRECT_PASSWORD?'Incorrect password. Try again.':'PDF password'}<input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)} required/></label><div><Button type="submit">Open protected PDF</Button></div></form>}
    {viewer&&doc&&<>
      <div className="pc-media-pager"><Button type="button" variant="secondary" onClick={()=>setPageNumber(n=>n-1)} disabled={pageNumber<=1}>Previous page</Button><span aria-live="polite">Page {pageNumber} of {doc.numPages}</span><Button type="button" variant="secondary" onClick={()=>setPageNumber(n=>n+1)} disabled={pageNumber>=doc.numPages}>Next page</Button><label>Zoom <select value={scale} onChange={e=>setScale(Number(e.target.value))}>{[.5,.75,1,1.25,1.5,2].map(z=><option key={z} value={z}>{z*100}%</option>)}</select></label></div>
      <form className="pc-media-action-row" onSubmit={e=>{e.preventDefault();void search()}}><label>Find text <input value={query} maxLength={100} onChange={e=>{searchId.current++;setQuery(e.target.value);setMatches([]);setSearchStatus('')}}/></label><Button type="submit" disabled={!query.trim()}>Find</Button></form>
      {searchStatus&&<p role="status">{searchStatus}</p>}{matches.length>0&&<div className="button-row">{matches.map(n=><Button variant="secondary" key={n} onClick={()=>setPageNumber(n)}>Page {n}</Button>)}</div>}
      {previewError&&<p role="alert">{previewError}</p>}
      <figure className="pc-media-preview"><figcaption className="pc-media-heading"><span>Document proof</span><span className="pc-media-spec">{pageNumber} / {doc.numPages}</span></figcaption><div className="pc-pdf-canvas pc-media-preview-stage pc-media-pdf-stage"><canvas ref={preview} aria-label={`Rendered PDF page ${pageNumber}`} role="img"/></div></figure>
      <p className="pc-media-note">Read-only preview. Active PDF content and annotations are disabled. Search only finds embedded text.</p>
    </>}
    {!viewer&&doc&&<>
      <fieldset disabled={busy} className="pc-media-fields"><legend className="pc-media-heading"><span>02 / Export settings</span></legend><label className="field">Pages<input value={selection} maxLength={1500} onChange={e=>{setSelection(e.target.value);invalidate()}} placeholder="All pages, or enter e.g. 1, 3-5"/></label>
      {!isText&&<div className="button-row"><label>Format <select value={format} onChange={e=>{setFormat(e.target.value as Format);invalidate()}}><option value="image/png">PNG</option><option value="image/jpeg">JPEG</option></select></label>
      <label>Scale <select value={outputScale} onChange={e=>{setOutputScale(Number(e.target.value));invalidate()}}>{[.75,1,1.5,2,3].map(z=><option key={z} value={z}>{z}×</option>)}</select></label>
      {format==='image/jpeg'&&<label>JPEG quality <input type="range" min=".3" max="1" step=".01" value={quality} onChange={e=>{setQuality(Number(e.target.value));invalidate()}}/></label>}</div>}</fieldset>
      <p className="muted">{isText?'Up to 200 pages. Extracts text already in the file; it does not perform OCR.':'Up to 12 pages per export. Multiple images are saved as a ZIP. Annotations are not included.'}</p>
      <div className="button-row"><Button type="button" disabled={busy} onClick={()=>void run()}>{isText?'Extract text':'Convert pages'}</Button>{busy&&<Button type="button" variant="secondary" onClick={()=>{stop();setStatus('Cancelled.')}}>Cancel</Button>}</div>
    </>}
    {status&&<p role="status">{status}</p>}{error&&<p role="alert">{error}</p>}
    {result&&<div className="pc-media-outputs"><p className="pc-media-heading"><span>Export ready</span></p><div className="pc-media-action-row"><Button type="button" variant="secondary" onClick={()=>save(result)}>Download {result.name}</Button>{onOutput&&<Button type="button" variant="secondary" onClick={()=>onOutput(new File([result.blob],result.name,{type:result.blob.type}))}>Use in another tool</Button>}</div></div>}
    {content&&<><label className="field">Extracted text<textarea rows={10} value={content} readOnly/></label><div><Button type="button" variant="secondary" onClick={()=>downloadText(content,`${fileStem(file?.name??'paperclip')}-text.txt`)}>Download text</Button></div></>}
  </div>
}
