import { ArrowUpRight,Download,FileUp,RotateCcw,RotateCw } from 'lucide-react'
import { useEffect,useRef,useState } from 'react'
import { stem } from '../media/engine'
import type { RasterMode,RasterResult,RasterSettings } from './raster-core'
import '../media/workbench.css'
import './raster.css'

const resetSettings={angle:0,horizontal:false,vertical:false,tolerance:5,color:''}
function useBlob(blob?:Blob) {
  const [url,setUrl]=useState('')
  useEffect(()=>{
    if(!blob){setUrl('');return}
    const next=URL.createObjectURL(blob)
    setUrl(next)
    return ()=>URL.revokeObjectURL(next)
  },[blob])
  return url
}
export default function RasterWorkbench({toolId,files,onOutput}:{toolId:string;files?:File[];onOutput?:(f:File)=>void}) {
  const mode:RasterMode=toolId==='image-rotate'?'rotate':'cutout'
  const rotate=mode==='rotate'
  const [file,setFile]=useState<File>(),[result,setResult]=useState<RasterResult>(),[opts,setOpts]=useState(resetSettings)
  const [angle,setAngle]=useState('0')
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('')
  const worker=useRef<Worker|null>(null)
  const field=useRef<HTMLInputElement>(null)
  const incoming=files?.[0]
  const count=files?.length??0
  const original=useBlob(result?file:undefined),preview=useBlob(result?.blob)
  const action=rotate?'Apply transform':'Remove background'
  const name=stem(file?.name??'paperclip')+(rotate?'-transformed.png':'-transparent.png')

  function stop(){worker.current?.terminate();worker.current=null;setBusy(false)}
  function invalidate(){stop();setResult(undefined);setError('');setNote('')}
  function setOption<K extends keyof typeof opts>(key:K,value:(typeof opts)[K]) {
    invalidate()
    setOpts(old=>({...old,[key]:value}))
  }
  function replace(next?:File,total=1) {
    invalidate();setFile(total===1?next:undefined)
    if(total>1)setError('Choose or stage one image at a time.')
  }
  useEffect(()=>{
    if(count)replace(incoming,count)
    return ()=>{worker.current?.terminate();worker.current=null}
  },[incoming,count])

  function chooseAngle(direction:number) {
    const current=Number(angle)
    const base=Number.isFinite(current)&&Math.abs(current)<=180?current:0
    invalidate();setAngle(String(((base+direction+540)%360)-180))
  }
  function apply() {
    if(!file)return
    invalidate()
    const parsed=Number(angle)
    if(rotate&&(!angle.trim()||!Number.isFinite(parsed)||Math.abs(parsed)>180)){
      setError('Enter an angle between −180° and 180°.');return
    }
    let task:Worker
    try{task=new Worker(new URL('./raster.worker.ts',import.meta.url),{type:'module'})}
    catch{setError('Could not start the local image worker. Try reloading in an updated browser.');return}
    worker.current=task;setBusy(true)
    const finish=(r:{result?:RasterResult;error?:string})=>{
      if(worker.current!==task)return
      stop();setResult(r.result);setError(r.error??'')
      if(r.result)setNote(r.result.removed===0?'No matching edge pixels. Try another color or tolerance.':'PNG ready.')
    }
    task.onmessage=({data}:MessageEvent<{result?:RasterResult;error?:string}>)=>finish(data)
    task.onerror=()=>finish({error:'Local processing failed. Try a smaller image or reload the page.'})
    task.onmessageerror=()=>finish({error:'Could not read the local result.'})
    try{
      const options:RasterSettings={...opts,angle:parsed,mode}
      task.postMessage({file,options})
    }catch{finish({error:'Could not start processing this file.'})}
  }

  return <section className="pc-media-workbench pc-raster" aria-label={rotate?'Image rotation workspace':'Solid background workspace'}>
    <div className="pc-raster-grid">
      <section className="pc-raster-controls" aria-label="Image input and settings">
        <h2 className="pc-media-heading"><span>01 / Source</span><span className="pc-media-spec">PNG · JPEG · WEBP</span></h2>
        <input ref={field} type="file" hidden aria-label="Choose an image" accept="image/png,image/jpeg,image/webp" onChange={e=>{
          const next=e.currentTarget.files?.[0]
          if(next)replace(next)
          e.currentTarget.value=''
        }}/>
        <div className="pc-media-action-row pc-raster-file">
          <button className="button" type="button" onClick={()=>field.current?.click()}><FileUp size={16} aria-hidden/>{file?'Replace image':'Choose image'}</button>
          {file&&<button className="button button-ghost" type="button" onClick={()=>replace()}>Clear image</button>}
        </div>
        {file&&<strong className="pc-media-file-name">{file.name}</strong>}
        <p className="pc-media-note">One still image up to 25 MiB and {rotate?12:6} megapixels. Files never leave this device.</p>
        <h2 className="pc-media-heading"><span>02 / {rotate?'Orientation':'Background'}</span></h2>
        {rotate?<fieldset className="pc-media-fields" aria-label="Orientation settings" disabled={busy}>
          <div className="pc-media-action-row">
            <button className="button" type="button" onClick={()=>chooseAngle(-90)}><RotateCcw aria-hidden/> Left 90°</button>
            <button className="button" type="button" onClick={()=>chooseAngle(90)}><RotateCw aria-hidden/> Right 90°</button>
          </div>
          <label className="pc-media-source">Rotation angle (degrees)
            <input type="number" min="-180" max="180" step="0.1" value={angle} onChange={e=>{invalidate();setAngle(e.currentTarget.value)}}/>
          </label>
          <div className="pc-media-action-row">
            <label><input type="checkbox" checked={opts.horizontal} onChange={e=>setOption('horizontal',e.currentTarget.checked)}/> Flip horizontally</label>
            <label><input type="checkbox" checked={opts.vertical} onChange={e=>setOption('vertical',e.currentTarget.checked)}/> Flip vertically</label>
          </div>
          <p className="pc-media-note">Positive angles turn clockwise. The canvas expands rather than cropping corners; flips apply after rotation.</p>
        </fieldset>:<fieldset className="pc-media-fields" aria-label="Background settings" disabled={busy}>
          <label className="pc-media-source">Background color source
            <select value={opts.color?'custom':'corner'} onChange={e=>setOption('color',e.currentTarget.value==='custom'?(result?.sampled??'#ffffff'):'')}>
              <option value="corner">Sample a visible corner</option><option value="custom">Choose a color</option>
            </select>
          </label>
          {opts.color&&<label className="pc-raster-color"><input type="color" value={opts.color} onChange={e=>setOption('color',e.currentTarget.value)}/> Background color <span>{opts.color}</span></label>}
          <label className="pc-media-source">Color tolerance: {opts.tolerance}%
            <input aria-label="Color tolerance" type="range" min={0} max={100} value={opts.tolerance} onChange={e=>setOption('tolerance',Number(e.currentTarget.value))}/>
          </label>
          <p className="pc-media-note">Only matching areas connected to the edge are removed. Built for solid or near-solid backgrounds, not busy scenes.</p>
        </fieldset>}
        <div className="pc-media-action-row">
          <button className="pc-media-primary" type="button" disabled={!file||busy} onClick={apply}>{action}</button>
          {busy?<button className="button" type="button" onClick={()=>{invalidate();setNote('Processing cancelled.')}}>Cancel</button>:
            <button className="button" type="button" onClick={()=>{invalidate();setOpts(resetSettings);setAngle('0')}}>Reset settings</button>}
        </div>
        {error&&<p role="alert">{error}</p>}
      </section>
      <section className="pc-raster-proof" aria-label="Image preview and export">
        <h2 className="pc-media-heading"><span>03 / Proof and export</span><span className="pc-media-spec">PNG</span></h2>
        <p className="pc-media-note" role="status">{busy?'Processing locally…':note}</p>
        {result&&preview?
          <>
            <figure className="pc-media-preview"><div className="pc-media-preview-stage pc-raster-check"><img src={preview} alt={rotate?'Transformed image':'Image with transparent background'}/></div>
            <figcaption className="pc-media-note">{result.width.toLocaleString()} × {result.height.toLocaleString()} px{result.sampled&&` · ${result.removed?.toLocaleString()} pixels removed · ${result.sampled}`}</figcaption></figure>
            <div className="pc-media-action-row">
              <a className="pc-media-download" href={preview} download={name}><Download size={16} aria-hidden/> Download PNG</a>
              {onOutput&&<button className="button" type="button" onClick={()=>onOutput(new File([result.blob],name,{type:'image/png'}))}><ArrowUpRight size={16} aria-hidden/> Open in another tool</button>}
            </div>
            {original&&<details className="pc-raster-original"><summary>Compare with original</summary><figure className="pc-media-preview"><div className="pc-media-preview-stage pc-raster-check"><img loading="lazy" src={original} alt="Original image"/></div></figure></details>}
          </> : <div className="empty-state pc-raster-empty">Your PNG proof will appear here after processing.</div>}
      </section>
    </div>
  </section>
}
