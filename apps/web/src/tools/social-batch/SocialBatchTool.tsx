import { TextField } from '../../components/text-workspace/TextField'
import '../media/workbench.css'
import { useEffect,useState } from 'react'
import { defaults,ids,run,type Config,type Id } from './engine'
import type { Result } from '../media/engine'

const field='rounded-lg border border-border bg-background px-3 py-2'
type Props={toolId:string;files?:File[]}
function Preview({name,blob}:Result){
  const [url,setUrl]=useState('')
  useEffect(()=>{const next=URL.createObjectURL(blob);setUrl(next);return()=>URL.revokeObjectURL(next)},[blob])
  if(!url)return null
  return <figure className="pc-media-preview"><figcaption className="pc-media-heading"><span>Proof / Preview</span><span className="pc-media-spec">PNG</span></figcaption><div className="pc-media-preview-stage"><img src={url} alt="Generated image preview"/></div><div className="pc-media-action-row"><a className="pc-media-download" href={url} download={name}>Download {name}</a></div></figure>
}
function Tool({id,files}:{id:Id;files?:File[]}){
  const [picked,setPicked]=useState<File[]|null>(null),[opts,setOpts]=useState(defaults)
  const [result,setResult]=useState<Result>(),[busy,setBusy]=useState(false),[failure,setFailure]=useState('')
  const caption=id==='add-caption',meme=id==='meme-generator',sheet=id==='contact-sheet',profile=id==='profile-picture-maker',og=id==='og-image-maker',code=id==='code-to-image'
  const takesImage=caption||meme||sheet||profile
  const selected=takesImage?(picked??files??[]):[]
  const edit=<K extends keyof Config>(key:K,value:Config[K])=>{setOpts({...opts,[key]:value});setResult(undefined);setFailure('')}
  const produce=async()=>{
    setFailure('');setResult(undefined);setBusy(true)
    try {setResult(await run(id,selected,opts))}catch(e){setFailure(e instanceof Error?e.message:'Could not export the image.')}
    finally{setBusy(false)}
  }
  const title=caption?'Caption':meme?'Top text':og?'Headline':'Code snippet'
  const detail=meme?'Bottom text':og?'Subtitle':'Snippet title'
  return <form className="pc-media-workbench" aria-label="Social image workspace" onSubmit={e=>{e.preventDefault();void produce()}}>
    <fieldset disabled={busy} className="pc-media-fields">
      <legend className="pc-media-heading"><span>01 / {takesImage?'Source & composition':'Composition'}</span><span className="pc-media-spec">PNG output</span></legend>
      {takesImage&&<label className="pc-media-source">{sheet?'Images (2–12)':'Image'}<input className={field} type="file" accept="image/png,image/jpeg,image/webp" multiple={sheet} onChange={e=>{setPicked(Array.from(e.currentTarget.files??[]));setResult(undefined);setFailure('')}}/></label>}
      {selected.length>0&&<p className="pc-media-file-name">{selected.slice(0,12).map(f=>f.name).join(', ')}</p>}
      {(caption||meme||og||code)&&<TextField label={title} fieldClassName="grid gap-1" format={code ? 'javascript' : 'prose'} className={field+(code?' font-mono':'')} spellCheck={code?false:undefined} rows={code?8:3} maxLength={code?3500:caption?350:meme?120:150} value={opts.title} onValueChange={value => edit('title',value)}/>}
      {(meme||og||code)&&<label className="grid gap-1">{detail}<input className={field} maxLength={code?60:meme?120:140} value={opts.detail} onChange={e=>edit('detail',e.currentTarget.value)}/></label>}
      {caption&&<label className="grid gap-1">Caption position<select className={field} value={opts.position} onChange={e=>edit('position',e.currentTarget.value as Config['position'])}><option value="bottom">Below the photo</option><option value="top">Above the photo</option></select></label>}
      {(caption||sheet||og||code)&&<label className="grid gap-1">Color theme<select className={field} value={opts.theme} onChange={e=>edit('theme',e.currentTarget.value as Config['theme'])}><option value="ink">Dark ink</option><option value="paper">Light paper</option></select></label>}
      {sheet&&<><label className="grid gap-1">Columns<select className={field} value={opts.columns} onChange={e=>edit('columns',Number(e.currentTarget.value))}>{[2,3,4].map(n=><option key={n}>{n}</option>)}</select></label><label className="flex items-center gap-2"><input type="checkbox" checked={opts.labels} onChange={e=>edit('labels',e.currentTarget.checked)}/> Label each photo with its filename</label></>}
      {profile&&<><label className="grid gap-1">Horizontal crop position: {opts.x}%<input type="range" min={0} max={100} value={opts.x} onChange={e=>edit('x',Number(e.currentTarget.value))}/></label><label className="grid gap-1">Vertical crop position: {opts.y}%<input type="range" min={0} max={100} value={opts.y} onChange={e=>edit('y',Number(e.currentTarget.value))}/></label><label className="flex items-center gap-2"><input type="checkbox" checked={opts.circle} onChange={e=>edit('circle',e.currentTarget.checked)}/> Circle with transparent corners</label></>}
    </fieldset>
    <button type="submit" className="pc-media-primary" disabled={busy}>{busy?'Rendering…':'Generate PNG'}</button>
    {code&&<p className="pc-media-note">Code is rendered as text only. Simple highlighting is heuristic, and no code is run.</p>}
    <div aria-live="polite">{failure&&<p role="alert">{failure}</p>}{result&&<Preview {...result}/>}</div>
  </form>
}
export default function SocialBatchTool({toolId,files}:Props) {
  if(!(ids as readonly string[]).includes(toolId))return <p>This social image tool is not available.</p>
  return <Tool key={toolId} id={toolId as Id} files={files}/>
}
