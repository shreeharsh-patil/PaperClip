import { TextField } from '../../components/text-workspace/TextField'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { decodeText } from '../data/data-core'
import type { ConversionId,ConversionResult } from './convert'
import './conversion.css'

const limit = 256*1024
const empty:File[]=[]
const modes:Record<ConversionId,[string,string,string,string?]>={
  'yaml-json':['YAML','JSON','project: Paperclip\noptions:\n  local: true\n  pages: 12','{"project":"Paperclip","pages":12}'],
  'csv-to-tsv':['CSV','TSV','Title,Pages\n"Notes, first draft",12'],
  'tsv-to-csv':['TSV','CSV','Title\tPages\n"Notes, first draft"\t12'],
  'json-to-typescript':['JSON','TypeScript','{"project":"Paperclip","tags":["offline"],"pages":12}'],
  'json-lines-converter':['JSON Lines','JSON array','{"project":"Paperclip","pages":12}\n{"project":"Index","pages":3}','[{"project":"Paperclip"},{"project":"Index"}]'],
}
function Tool({toolId,files}:{toolId:ConversionId;files:File[]}) {
  const [from,to,example,inverseExample]=modes[toolId]
  const [reverse,setReverse]=useState(false)
  const [source,setSource]=useState('')
  const [protect,setProtect]=useState(true)
  const [name,setName]=useState('Root')
  const [result,setResult]=useState<ConversionResult|null>(null)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const chooser=useRef<HTMLInputElement>(null)
  const output=useRef<HTMLTextAreaElement>(null)
  const worker=useRef<Worker | null>(null)
  const timer=useRef<number | undefined>(undefined)
  const importId=useRef(0)
  const left=reverse?to:from
  const right=reverse?from:to
  const sheet=toolId==='csv-to-tsv'||toolId==='tsv-to-csv'

  function stop() {
    worker.current?.terminate();worker.current=null
    if(timer.current!==undefined){window.clearTimeout(timer.current);timer.current=undefined}
  }
  useEffect(()=>()=>{stop();importId.current+=1},[])

  function reset() {stop();setBusy(false);setError('');setMessage('');setResult(null)}
  function edit(value:string) {importId.current+=1;reset();setSource(value)}
  async function open(file:File) {
    const current=++importId.current
    reset()
    if(file.size>limit){setError('Choose text no larger than 256 KB.');return}
    try{
      const text=decodeText(await file.arrayBuffer())
      if(current!==importId.current)return
      if(inverseExample && /\.json$/i.test(file.name))setReverse(true)
      if(inverseExample && /\.(yaml|yml|jsonl|ndjson)$/i.test(file.name))setReverse(false)
      setSource(text);setMessage('Opened '+file.name)
    }catch(e){if(current===importId.current)setError(e instanceof Error?e.message:'Could not read this file.')}
  }
  const file=files[0]
  useEffect(()=>{if(file)void open(file)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[file])
  function picked(event:ChangeEvent<HTMLInputElement>){const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file)}
  function run(){
    reset()
    if(new TextEncoder().encode(source).length>limit){setError('Choose text no larger than 256 KB.');return}
    try{
      const job=new Worker(new URL('./conversion.worker.ts',import.meta.url),{type:'module'})
      worker.current=job;setBusy(true)
      const finish=(reply:{result?:ConversionResult;error?:string})=>{
        if(worker.current!==job)return
        stop();setBusy(false)
        if(reply.result){setResult(reply.result);setMessage('Conversion complete.')}
        else setError(reply.error??'Conversion failed.')
      }
      job.onmessage=({data}:MessageEvent<{result?:ConversionResult;error?:string}>)=>finish(data)
      job.onerror=()=>finish({error:'The converter could not load.'})
      timer.current=window.setTimeout(()=>finish({error:'Conversion took too long. Try a smaller input.'}),10000)
      job.postMessage({toolId,source,options:{reverse,protect,name}})
    }catch{stop();setBusy(false);setError('This browser could not start the converter.')}
  }
  function download(){
    if(!result)return
    const url=URL.createObjectURL(new Blob([result.output],{type:result.media+';charset=utf-8'}))
    const a=document.createElement('a');a.href=url;a.download='paperclip-converted.'+result.ext;document.body.append(a);a.click();a.remove()
    window.setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  async function copy(){
    if(!result)return
    try{await navigator.clipboard.writeText(result.output);setMessage('Copied to clipboard.')}
    catch{output.current?.select();setMessage('Clipboard unavailable. Output selected for manual copying.')}
  }
  return <div className="pc-conversion">
    <header>
      <input ref={chooser} type="file" accept=".txt,.json,.yaml,.yml,.csv,.tsv,.jsonl,.ndjson" onChange={picked} hidden/>
      <button type="button" onClick={()=>chooser.current?.click()}>Open file</button>
      <button type="button" onClick={()=>edit(reverse?inverseExample??example:example)}>Load example</button>
      {inverseExample&&<label>Direction <select value={reverse?'inverse':'normal'} onChange={e=>{setReverse(e.currentTarget.value==='inverse');reset()}}><option value="normal">{from} → {to}</option><option value="inverse">{to} → {from}</option></select></label>}
      {toolId==='json-to-typescript'&&<label>Type name <input value={name} maxLength={60} onChange={e=>{setName(e.currentTarget.value);reset()}} /></label>}
      {sheet&&<label><input type="checkbox" checked={protect} onChange={e=>{setProtect(e.currentTarget.checked);reset()}}/> Prefix spreadsheet formulas</label>}
      <button type="button" className="pc-conversion-primary" disabled={!source.trim()||busy} onClick={run}>{busy?'Converting…':'Convert to '+right}</button>
    </header>
    {toolId==='yaml-json'&&<p>YAML 1.2 core, one document, string keys only. Anchors, aliases, non-finite numbers and values outside safe numeric precision are refused.</p>}
    {sheet&&<p>The output quotes cells containing separators, quotes or newlines. Formula protection prefixes formula-like cells with an apostrophe.</p>}
    {toolId==='json-to-typescript'&&<p>The generated type describes this sample. It does not validate future payloads.</p>}
    {error&&<p role="alert" className="pc-conversion-error">{error}</p>}
    <div className="pc-conversion-grid">
      <TextField label={(left) + " input"} format={left === 'JSON' || left === 'JSON array' ? 'json' : 'text'} spellCheck={false} value={source} onValueChange={edit} placeholder={'Paste '+left+' here…'}/>
      <TextField label={(right) + " output"} format={right === 'JSON' || right === 'JSON array' ? 'json' : right === 'TypeScript' ? 'typescript' : 'text'} ref={output} readOnly spellCheck={false} value={result?.output??''} placeholder={'Converted '+right+' appears here.'}/>
    </div>
    <footer>
      <button type="button" disabled={!result} onClick={()=>void copy()}>Copy output</button>
      <button type="button" disabled={!result} onClick={download}>Download output</button>
      <span role="status">{message||'Conversion happens on this device.'}</span>
    </footer>
  </div>
}
export default function DataConversionBatchTool({toolId,files=empty}:{toolId:string;files?:File[]}) {
  if(!Object.hasOwn(modes,toolId))return <p role="alert">This converter is unavailable.</p>
  return <Tool key={toolId} toolId={toolId as ConversionId} files={files}/>
}
