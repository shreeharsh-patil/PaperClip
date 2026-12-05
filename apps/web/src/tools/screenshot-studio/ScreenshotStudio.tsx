import { ArrowUpRight,Download,ImagePlus } from 'lucide-react'
import { useEffect,useRef,useState } from 'react'
import { stem } from '../media/engine'
import { initial,type Scene } from './scene'
import '../media/workbench.css'
import './studio.css'

type Result={blob:Blob;width:number;height:number}
type Reply={result?:Result;error?:string}
function useUrl(value?:Blob) {
  const [url,setUrl]=useState('')
  useEffect(()=>{
    if(!value){setUrl('');return}
    const next=URL.createObjectURL(value);setUrl(next)
    return ()=>URL.revokeObjectURL(next)
  },[value])
  return url
}
function run(file:File,scene:Scene,preview:boolean,receive:(reply:Reply)=>void) {
  let task:Worker|undefined
  try {
    task=new Worker(new URL('./studio.worker.ts',import.meta.url),{type:'module'})
    const finish=(message:Reply)=>{task?.terminate();receive(message)}
    task.onmessage=({data}:MessageEvent<Reply>)=>finish(data)
    task.onerror=()=>finish({error:'Local rendering failed. Try a smaller image or reload this page.'})
    task.onmessageerror=()=>finish({error:'Could not load the rendered image.'})
    task.postMessage({file,scene,preview})
  }catch{
    task?.terminate()
    receive({error:'Could not start the local worker. Try an updated browser.'})
  }
  return ()=>task?.terminate()
}

export default function ScreenshotStudio({files,onOutput}:{files?:File[];onOutput?:(f:File)=>void}) {
  const [file,setFile]=useState<File>(),[scene,setScene]=useState(initial)
  const [proof,setProof]=useState<Result>(),[output,setOutput]=useState<Result>()
  const [issue,setIssue]=useState(''),[exportIssue,setExportIssue]=useState('')
  const [previewing,setPreviewing]=useState(false),[exporting,setExporting]=useState(false)
  const [proofCurrent,setProofCurrent]=useState(false)
  const field=useRef<HTMLInputElement>(null),stopExport=useRef<()=>void>(()=>{})
  const previewUrl=useUrl(proof?.blob),outputUrl=useUrl(output?.blob)
  const incoming=files?.[0],count=files?.length??0
  const name=stem(file?.name??'paperclip')+'-framed.png'
  function resetExport(){stopExport.current();setExporting(false);setOutput(undefined);setExportIssue('')}
  function replace(next?:File,total=1) {
    resetExport();setProof(undefined);setProofCurrent(false);setFile(total===1?next:undefined)
    setPreviewing(!!next&&total===1);setIssue(total>1?'Choose or stage one screenshot at a time.':'')
  }
  function change<K extends keyof Scene>(key:K,value:Scene[K]){
    resetExport();setProofCurrent(false);setScene({...scene,[key]:value})
    if(file){setIssue('');setPreviewing(true)}
  }
  useEffect(()=>{if(count)replace(incoming,count)},[incoming,count])
  useEffect(()=>()=>stopExport.current(),[])
  useEffect(()=>{
    if(!file)return
    let cancel=()=>{}
    const timer=window.setTimeout(()=>{
      cancel=run(file,scene,true,r=>{
        setPreviewing(false);setIssue(r.error??'');setProof(r.result);setProofCurrent(!!r.result)
      })
    },165)
    return ()=>{window.clearTimeout(timer);cancel()}
  },[file,scene])
  function exportPng() {
    if(!file||!proofCurrent)return
    resetExport();setExporting(true)
    stopExport.current=run(file,scene,false,r=>{
      setExporting(false);setOutput(r.result);setExportIssue(r.error??'')
    })
  }
  function amount(label:string,key:'padding'|'radius'|'shadow',max:number,unit:string){
    return <label className="pc-ss-range"><span>{label} <span aria-hidden="true">{scene[key]}{unit}</span></span>
      <input type="range" aria-label={label} aria-valuetext={scene[key]+unit} min={0} max={max} value={scene[key]} onChange={e=>change(key,Number(e.currentTarget.value))}/></label>
  }

  return <section className="pc-media-workbench pc-ss" aria-label="Screenshot composition workspace">
    <section className="pc-ss-source" aria-label="Source file">
      <h2 className="pc-media-heading"><span>01 / Source</span><span className="pc-media-spec">PNG · JPEG · WEBP</span></h2>
      <input ref={field} type="file" hidden aria-label="Choose a screenshot" accept="image/png,image/jpeg,image/webp" onChange={e=>{const next=e.currentTarget.files?.[0];if(next)replace(next);e.currentTarget.value=''}}/>
      <div className="pc-media-action-row">
        <button className="button" type="button" onClick={()=>field.current?.click()}><ImagePlus size={16} aria-hidden/>{file?'Replace screenshot':'Choose screenshot'}</button>
        {file&&<button className="button button-ghost" type="button" onClick={()=>replace()}>Clear screenshot</button>}
        {file&&<span className="pc-media-file-name">{file.name}</span>}
      </div>
      <p className="pc-media-note">Drop or choose one still image, up to 25 MiB and 12 megapixels. Your image stays on this device.</p>
    </section>
    <div className="pc-ss-grid">
      <section className="pc-ss-proof" aria-label="Composition proof">
        <h2 className="pc-media-heading"><span>02 / Proof</span><span className="pc-media-spec">{proofCurrent&&proof?`${proof.width} × ${proof.height} PX`:'PNG OUTPUT'}</span></h2>
        <figure className="pc-ss-stage" aria-busy={previewing}>
          {previewUrl&&proof?<img alt="Framed screenshot preview" src={previewUrl}/>:<figcaption><ImagePlus size={25} aria-hidden/><span>{previewing?'Preparing your image…':'Your composition will appear here.'}</span></figcaption>}
        </figure>
        <div className="pc-ss-status" role="status">{previewing?'Updating preview…':exporting?'Rendering full-resolution PNG…':output?'PNG ready to download.':''}</div>
        {(issue||exportIssue)&&<p className="pc-ss-error" role="alert">{issue||exportIssue}</p>}
        <div className="pc-media-action-row">
          <button type="button" className="pc-media-primary" onClick={exportPng} disabled={!proofCurrent||exporting}><Download size={16} aria-hidden/> Prepare PNG</button>
          {exporting&&<button className="button button-ghost" type="button" onClick={resetExport}>Cancel export</button>}
          {output&&outputUrl&&<a className="pc-media-download" href={outputUrl} download={name}>Download PNG</a>}
          {output&&onOutput&&<button className="button button-ghost" type="button" onClick={()=>onOutput(new File([output.blob],name,{type:'image/png'}))}>Use in another tool <ArrowUpRight size={16} aria-hidden/></button>}
        </div>
      </section>
      <section className="pc-ss-controls" aria-label="Composition settings">
        <h2 className="pc-media-heading"><span>03 / Composition</span><button type="button" className="button button-ghost" onClick={()=>{if(scene===initial)return;resetExport();setProofCurrent(false);setScene(initial);if(file){setIssue('');setPreviewing(true)}}}>Reset</button></h2>
        <label className="pc-media-source">Canvas size<select aria-label="Canvas size" value={scene.preset} onChange={e=>change('preset',e.currentTarget.value as Scene['preset'])}>
          <option value="automatic">Fit to screenshot</option><option value="square">Square · 1080 × 1080</option><option value="wide">Wide · 1600 × 900</option><option value="portrait">Portrait · 1080 × 1350</option><option value="custom">Custom dimensions</option>
        </select></label>
        {scene.preset==='custom'&&<div className="pc-ss-columns">{(['width','height'] as const).map(key=><label className="pc-media-source" key={key}>{key==='width'?'Width (px)':'Height (px)'}<input type="number" min={1} max={4096} value={scene[key]||''} onChange={e=>change(key,Number(e.currentTarget.value))}/></label>)}</div>}
        <label className="pc-media-source">Frame<select aria-label="Frame" value={scene.frame} onChange={e=>change('frame',e.currentTarget.value as Scene['frame'])}><option value="image">Image only</option><option value="browser">Browser window</option><option value="print">Paper border</option></select></label>
        {scene.frame==='browser'&&<label className="pc-media-source">Window title<input maxLength={80} value={scene.title} onChange={e=>change('title',e.currentTarget.value)}/></label>}
        <label className="pc-media-source">Background<select aria-label="Background" value={scene.backdrop} onChange={e=>change('backdrop',e.currentTarget.value as Scene['backdrop'])}><option value="solid">Solid</option><option value="gradient">Two-color blend</option><option value="transparent">Transparent</option></select></label>
        {scene.backdrop!=='transparent'&&<div className="pc-ss-columns">
          <label className="pc-media-source">Background color<input type="color" value={scene.color} onChange={e=>change('color',e.currentTarget.value)}/></label>
          {scene.backdrop==='gradient'&&<label className="pc-media-source">Second color<input type="color" value={scene.end} onChange={e=>change('end',e.currentTarget.value)}/></label>}
        </div>}
        {amount('Padding','padding',240,' px')}{amount('Corner radius','radius',64,' px')}{amount('Shadow','shadow',100,'%')}
      </section>
    </div>
  </section>
}
