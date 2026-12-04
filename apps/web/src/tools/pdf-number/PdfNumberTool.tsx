import { useEffect,useRef,useState } from 'react'
import { Button } from '../../components/button'
import '../media/workbench.css'
import { addPageNumbers,defaults,positions,type Format,type Options,type Position } from './number'

type Props={toolId:string;files?:File[];onOutput?:(file:File)=>void}
function Output({file,onOutput}:{file:File;onOutput?:Props['onOutput']}) {
  const [url,setUrl]=useState('')
  useEffect(()=>{const next=URL.createObjectURL(file);setUrl(next);return()=>URL.revokeObjectURL(next)},[file])
  return <div className="pc-media-outputs">
    <p className="pc-media-heading"><span>Export ready</span><span className="pc-media-spec">PDF</span></p>
    <div className="pc-media-action-row">
      {url&&<a className="pc-media-download" href={url} download={file.name}>Download numbered PDF</a>}
      {onOutput&&<Button variant="secondary" type="button" onClick={()=>onOutput(file)}>Use in another tool</Button>}
    </div>
  </div>
}
export default function PdfNumberTool({files,onOutput}:Props) {
  const [chosen,setChosen]=useState<File>(),[opts,setOpts]=useState(defaults)
  const file=chosen??(files?.length===1?files[0]:undefined)
  const [result,setResult]=useState<Awaited<ReturnType<typeof addPageNumbers>>>()
  const [error,setError]=useState(''),[pending,setPending]=useState(false)
  const running=useRef(false)
  const current=useRef(file);current.current=file
  useEffect(()=>{if(files?.length===1)setChosen(undefined)},[files])
  useEffect(()=>{setResult(undefined);setError('')},[file])
  const edit=<K extends keyof Options>(key:K,value:Options[K])=>{setOpts({...opts,[key]:value});setResult(undefined);setError('')}
  async function run(){
    if(!file||running.current)return
    running.current=true;setPending(true);setError('');setResult(undefined)
    try{const next=await addPageNumbers(file,opts);if(current.current===file)setResult(next)}
    catch(e){if(current.current===file)setError(e instanceof Error?e.message:'Could not number this PDF.')}
    finally{running.current=false;setPending(false)}
  }
  return <section className="pc-media-workbench" aria-label="Page numbering workspace">
    <p className="pc-media-heading"><span>01 / Source document</span><span className="pc-media-spec">PDF</span></p>
    <label className="pc-media-source">Choose a PDF<input type="file" accept=".pdf,application/pdf" disabled={pending} onChange={e=>{const selected=e.currentTarget.files?.[0];e.currentTarget.value='';if(selected)setChosen(selected)}}/></label>
    {file&&<p className="pc-media-file-name">{file.name}</p>}
    <p className="pc-media-note">Processing stays in this browser. Up to 60 MiB and 150 pages. Password-protected PDFs are not supported.</p>
    <form className="pc-media-fields" onSubmit={e=>{e.preventDefault();void run()}}>
      <fieldset className="pc-media-fields" disabled={pending}>
        <legend className="pc-media-heading">02 / Numbering settings</legend>
        <label className="field">Pages to number<input value={opts.range} maxLength={2000} placeholder="All pages, or 1-3, 6" onChange={e=>edit('range',e.currentTarget.value)}/></label>
        <p className="pc-media-note">Leave blank for all pages. Selected pages receive consecutive numbers in document order. Other pages stay unnumbered.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field">First number<input type="number" min={1} max={99999} step={1} value={opts.start} onChange={e=>edit('start',e.currentTarget.value)} required/></label>
          <label className="field">Format<select aria-label="Format" value={opts.format} onChange={e=>edit('format',e.currentTarget.value as Format)}><option value="decimal">1, 2, 3</option><option value="page">Page 1, Page 2</option><option value="roman">I, II, III</option></select></label>
          <label className="field">Position<select aria-label="Position" value={opts.position} onChange={e=>edit('position',e.currentTarget.value as Position)}>{positions.map(p=><option key={p} value={p}>{p.charAt(0).toUpperCase()+p.slice(1).replace('-',' ')}</option>)}</select></label>
          <label className="field">Font size (pt)<input type="number" value={opts.size||''} min={8} max={30} step={1} onChange={e=>edit('size',Number(e.currentTarget.value))} required/></label>
        </div>
      </fieldset>
      <p className="pc-media-note">Numbers become visible PDF text. They can overlap existing headers or footers. Editing may invalidate existing digital signatures.</p>
      <button className="pc-media-primary" type="submit" disabled={pending||!file}>{pending?'Numbering…':'Add page numbers'}</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {result&&<><p role="status" className="pc-media-note">Numbered {result.count} {result.count===1?'page':'pages'}.</p><Output file={result.file} onOutput={onOutput}/></>}
  </section>
}
