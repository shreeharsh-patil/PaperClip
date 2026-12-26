import { TextField } from '../components/text-workspace/TextField'
import { useState, useEffect, type FormEvent } from 'react'
import { Button } from '../components/button'
import { readText,downloadText,identify } from '../files'
import { textStats,encodeBase64,decodeBase64,password,digest,convertUnit,units,contrast,titleCase,isoToMilliseconds,type Dimension } from './utilities'
type FileInfo=Awaited<ReturnType<typeof identify>>&{name:string;size:number}
const modes:Record<string,[string,string]>={
 'base64':['Encode','Decode'],'url-encoder':['Encode','Decode'],'case-converter':['Uppercase','Lowercase'],'timestamp-converter':['Unix seconds','Unix milliseconds'],'percentage-calculator':['Percent of value','Percent change'],
}
const automatic=new Set(['word-counter','file-inspector'])
const fileLimit=50*1024*1024
const noFiles:File[]=[]
export default function UtilityTool({toolId:id,files=noFiles}:{toolId:string;files?:File[]}){
 const [input,setInput]=useState(''),[output,setOutput]=useState(''),[error,setError]=useState(''),[mode,setMode]=useState(0),[busy,setBusy]=useState(false)
 const [second,setSecond]=useState(''),[algorithm,setAlgorithm]=useState<'SHA-256'|'SHA-384'|'SHA-512'>('SHA-256'),[flags,setFlags]=useState([true,true,true,true])
 const [dimension,setDimension]=useState<Dimension>('Length'),[from,setFrom]=useState('m'),[to,setTo]=useState('cm')
 const [foreground,setForeground]=useState('#101010'),[background,setBackground]=useState('#ffffff'),[checked,setChecked]=useState([true,true,true])
 const [file,setFile]=useState<File>(),[infos,setInfos]=useState<FileInfo[]>([]),[notice,setNotice]=useState('')
 const textMode=['word-counter','text-cleaner','case-converter','base64','url-encoder','hash-generator'].includes(id)
 const options=modes[id]
 useEffect(()=>{
   if(!files.length)return
   let active=true
   if(id==='file-inspector'){void Promise.all(files.map(async file=>({name:file.name,size:file.size,...await identify(file)}))).then(r=>{if(active)setInfos(r)},()=>{if(active)setError('File inspection failed.')})}
   else if(id==='hash-generator')setFile(files[0])
   else if(textMode)void readText(files[0]).then(r=>{if(active){setInput(r);setError('')}},()=>{if(active)setError('A valid UTF-8 text file up to 2 MiB is required.')})
   return()=>{active=false}
 },[files,id,textMode])
 async function choose(items:File[]){
   setError('');setOutput('')
   try{
    if(id==='file-inspector')setInfos(await Promise.all(items.slice(0,12).map(async f=>({name:f.name,size:f.size,...await identify(f)}))))
    else if(id==='hash-generator')setFile(items[0])
    else if(items[0])setInput(await readText(items[0]))
   }catch{setError('The file could not be read. For text tools, use UTF-8 up to 2 MiB.')}
 }
 function num(s:string){const n=Number(s);if(!s.trim()||!Number.isFinite(n))throw new Error('Enter a valid finite number.');return n}
 async function run(e:FormEvent){
  e.preventDefault();setError('');setOutput('');setNotice('');setBusy(true)
  try{
   let value:string
   switch(id){
    case 'base64': value=mode===0?encodeBase64(input):decodeBase64(input);break
    case 'url-encoder': value=mode===0?encodeURIComponent(input):decodeURIComponent(input);break
    case 'case-converter': value=mode===0?input.toLocaleUpperCase():mode===1?input.toLocaleLowerCase():titleCase(input);break
    case 'text-cleaner': {
       let lines=input.replace(/\r\n?/g,'\n').split('\n')
       if(checked[0])lines=lines.map(x=>x.trim())
       if(checked[1])lines=lines.filter(x=>x.trim())
       if(checked[2])lines=[...new Set(lines)]
       value=lines.join('\n');break
    }
    case 'timestamp-converter': {
      if(mode===2){value=String(isoToMilliseconds(input));break}
      const date=new Date(Math.round(num(input)*(mode===0?1000:1)))
      if(!Number.isFinite(date.getTime()))throw new Error('This date is not valid or is out of range.')
      value=date.toISOString();break
    }
    case 'uuid-generator': value=crypto.randomUUID();break
    case 'password-generator': value=password(input?num(input):24,flags);break
    case 'hash-generator': if(file&&file.size>fileLimit)throw new Error('This browser accepts files up to 50 MiB for hashing.');value=await digest(file?await file.arrayBuffer():new TextEncoder().encode(input),algorithm);break
    case 'percentage-calculator':{
      const a=num(input),b=num(second);if(mode===1&&a===0)throw new Error('Percentage change from zero is undefined.')
      const valueNum=mode===0?(a/100)*b:((b-a)/Math.abs(a))*100
      if(!Number.isFinite(valueNum))throw new Error('The result is outside the supported range.')
      value=`${Number(valueNum.toPrecision(12))}${mode===1?'%':''}`;break
    }
    case 'unit-converter':{const n=convertUnit(dimension,num(input),from,to);if(!Number.isFinite(n))throw new Error('The result is outside the supported range.');value=`${Number(n.toPrecision(12))} ${to}`;break}
    case 'contrast-checker':{const r=contrast(foreground,background);value=`${(Math.floor(r*100)/100).toFixed(2)}:1 · WCAG AA normal text: ${r>=4.5?'Pass':'Fail'} · large text: ${r>=3?'Pass':'Fail'} · AAA normal text: ${r>=7?'Pass':'Fail'}`;break}
    default: throw new Error('No conversion is available.')
   }
   setOutput(value);setNotice(value?'Result ready.':'The result is empty.')
  }catch(e){setError(e instanceof Error?e.message:'Processing failed.')}finally{setBusy(false)}
 }
 const stats=id==='word-counter'?textStats(input):null
 return <form onSubmit={run} onChange={()=>{setOutput('');setError('');setNotice('')}} className="form-stack">
 {options&&<label className="field">Operation<select value={mode} onChange={e=>{setMode(Number(e.target.value));setOutput('')}}>{options.map((m,i)=><option key={m} value={i}>{m}</option>)}{id==='case-converter'&&<option value="2">Title case</option>}{id==='timestamp-converter'&&<option value="2">ISO to Unix milliseconds</option>}</select></label>}
 {(textMode||id==='file-inspector')&&<label className="field">Open local {id==='hash-generator'||id==='file-inspector'?'file':'text file'}<input type="file" multiple={id==='file-inspector'} accept={id==='hash-generator'||id==='file-inspector'?undefined:'.txt,.md,.csv,.json'} onChange={e=>{void choose(Array.from(e.currentTarget.files??[]));e.currentTarget.value=''}}/></label>}
 {id==='file-inspector'&&<dl>{infos.map((f,i)=><div key={i}><dt><strong>{f.name}</strong></dt><dd>{f.size} bytes · {f.declaredType} · Signature: {f.signature??'Not recognized'} · Extension: {f.extension||'None'}</dd></div>)}</dl>}
 {textMode&&!(id==='hash-generator'&&file)&&<TextField label="Input text" format={['word-counter','text-cleaner','case-converter'].includes(id) ? 'prose' : 'text'} rows={8} maxLength={750000} value={input} onValueChange={value => {setInput(value);setOutput('')}} placeholder="Enter or paste text"/>}
 {id==='hash-generator'&&<>{file&&<Button type="button" variant="secondary" onClick={()=>{setFile(undefined);setOutput('')}}>Use text instead of {file.name}</Button>}<label className="field">Algorithm<select value={algorithm} onChange={e=>setAlgorithm(e.target.value as typeof algorithm)}>{['SHA-256','SHA-384','SHA-512'].map(x=><option key={x}>{x}</option>)}</select></label></>}
 {stats&&<div className="utility-stats" role="status">{[[stats.words,'Words'],[stats.characters,'Characters'],[stats.lines,'Lines'],[stats.reading,'Reading minutes']].map(([n,l])=><div key={l}><strong>{n}</strong><span>{l}</span></div>)}</div>}
 {id==='text-cleaner'&&<fieldset><legend>Cleanup options</legend>{['Trim lines','Remove blank lines','Remove duplicate lines'].map((l,i)=><label key={l}><input type="checkbox" checked={checked[i]} onChange={e=>setChecked(a=>a.map((v,j)=>j===i?e.target.checked:v))}/> {l} </label>)}</fieldset>}
 {id==='password-generator'&&<><label className="field">Length<input type="number" min="8" max="128" value={input} placeholder="24" onChange={e=>setInput(e.target.value)}/></label><fieldset><legend>Character sets</legend>{['Uppercase','Lowercase','Numbers','Symbols'].map((l,i)=><label key={l}><input type="checkbox" checked={flags[i]} onChange={e=>setFlags(a=>a.map((v,j)=>j===i?e.target.checked:v))}/> {l} </label>)}</fieldset></>}
 {id==='timestamp-converter'&&<label className="field">{mode===2?'ISO timestamp':'Unix timestamp'}<input inputMode={mode===2?'text':'decimal'} value={input} onChange={e=>setInput(e.target.value)}/></label>}
 {(id==='percentage-calculator'||id==='unit-converter')&&<label className="field">{id==='unit-converter'?'Value':mode===0?'Percentage':'Original value'}<input inputMode="decimal" value={input} onChange={e=>setInput(e.target.value)}/></label>}
 {id==='percentage-calculator'&&<label className="field">{mode===0?'Of value':'New value'}<input inputMode="decimal" value={second} onChange={e=>setSecond(e.target.value)}/></label>}
 {id==='unit-converter'&&<><label className="field">Measurement<select value={dimension} onChange={e=>{const d=e.target.value as Dimension;setDimension(d);setFrom(Object.keys(units[d])[0]);setTo(Object.keys(units[d])[1])}}>{Object.keys(units).map(d=><option key={d}>{d}</option>)}</select></label><div className="button-row"><label className="field">From<select value={from} onChange={e=>setFrom(e.target.value)}>{Object.keys(units[dimension]).map(x=><option key={x}>{x}</option>)}</select></label><label className="field">To<select value={to} onChange={e=>setTo(e.target.value)}>{Object.keys(units[dimension]).map(x=><option key={x}>{x}</option>)}</select></label></div></>}
 {id==='contrast-checker'&&<div className="button-row"><label className="field">Foreground<input type="color" value={foreground} onChange={e=>setForeground(e.target.value)}/></label><label className="field">Background<input type="color" value={background} onChange={e=>setBackground(e.target.value)}/></label><p style={{color:foreground,background,padding:12}}>Paperclip preview</p></div>}
 {!automatic.has(id)&&<div><Button type="submit" disabled={busy}>{busy?'Processing…':id==='password-generator'||id==='uuid-generator'?'Generate':'Run tool'}</Button></div>}
 {error&&<p role="alert">{error}</p>}
 {output&&<><TextField label="Result" format={['text-cleaner','case-converter'].includes(id) ? 'prose' : 'text'} rows={Math.min(10,Math.max(2,output.split('\n').length))} value={output} readOnly/><div className="button-row"><Button type="button" variant="secondary" onClick={()=>void navigator.clipboard.writeText(output).then(()=>setNotice('Copied.'),()=>setNotice('Could not copy. Select the result to copy manually.'))}>Copy</Button><Button type="button" variant="secondary" onClick={()=>downloadText(output,'paperclip-result.txt')}>Download</Button></div></>}
 {!stats&&<p className="muted" role="status">{notice}</p>}
 </form>
}
