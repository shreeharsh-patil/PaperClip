import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css';
import { useState, type ReactNode } from 'react'
import { aspect, colorNotations, fluidType, gradient, palette, parseColor, parseHex, radius, shadow, simulate, svgShape, type Deficiency, type Harmony, type Shape } from './core'
import './design.css'

const defaults: Record<string,string> = {
  base:'#8468c1', secondary:'#e2ac7a', tertiary:'#8fbbad', mode:'hex', input:'#8468c1', harmony:'analogous',
  gradient:'linear', angle:'135', first:'0', middle:'50', last:'100', three:'no', type:'protan',
  x:'12', y:'16', blur:'32', spread:'0', opacity:'26', inset:'no', shade:'#302845', min:'16', max:'32', lo:'375', hi:'1200',
  tl:'12', tr:'28', br:'12', bl:'28', unit:'px', width:'1920', height:'1080', fixed:'720', axis:'height', shape:'star', size:'240', stroke:'3',
}
type ColorMode = 'hex'|'rgb'|'hsl'
const modeValues = {hex:'#8468c1',rgb:'132, 104, 193',hsl:'258 42% 58%'} as const
/** Re-express the current color in the newly chosen notation. */
function inNotation(input:string,from:ColorMode,to:ColorMode) {
  try { return colorNotations(parseColor(input,from))[to] } catch { return modeValues[to] }
}
function download(text:string,filename:string,type:string) {
  const url=URL.createObjectURL(new Blob([text],{type}))
  const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function Swatches({colors,label}:{colors:string[];label:string}) {
  return <div className="pcd-swatchset" aria-label={label}>{colors.map((c,i)=><figure key={i}><div style={{backgroundColor:c}} aria-hidden /><figcaption>{c}</figcaption></figure>)}</div>
}
function Workspace({toolId}:{toolId:string}) {
  const [data,set] = useState(defaults)
  const [status,setStatus] = useState('')
  const change=(key:string,value:string)=>{set(s=>({...s,[key]:value,...(key==='mode'?{input:inNotation(s.input,s.mode as ColorMode,value as ColorMode)}:{})}));setStatus('')}
  const d=(key:string)=>data[key]??''
  const n=(key:string)=>d(key).trim() ? Number(d(key)) : NaN
  const field=(key:string,label:string,type='text',extra:{min?:number;max?:number;step?:number}={})=><label key={key}>{label}<input type={type} value={d(key)} onChange={e=>change(key,e.currentTarget.value)} {...extra}/></label>
  const select=(key:string,label:string,opts:[string,string][])=> <label key={key}>{label}<select value={d(key)} onChange={e=>change(key,e.currentTarget.value)}>{opts.map(([val,name])=><option key={val} value={val}>{name}</option>)}</select></label>
  const color=(key:string,label:string)=>field(key,label,'color')
  const num=(key:string,label:string,min=-100000,max=100000,step=1)=>field(key,label,'number',{min,max,step})
  let controls:ReactNode, notice:ReactNode, output='', preview:ReactNode, error='', filename='paperclip-design.txt', mimetype='text/plain'
  const safe=(render:()=>void)=>{try{render()}catch(e){error=e instanceof Error?e.message:'Invalid input.'}}
  switch(toolId) {
    case 'color-tools':
      controls=<>{select('mode','Input format',[['hex','HEX'],['rgb','RGB'],['hsl','HSL']])}{field('input','Color value')}</>
      notice=<><span>Use #abc or #aabbcc; enter RGB channels from 0–255 or HSL as hue, saturation and lightness.</span>
        <label className="pcd-picker">Pick a color<input type="color" value={inNotation(d('input'),d('mode') as ColorMode,'hex')} onChange={event=>{const picked=event.currentTarget.value;set(old=>({...old,input:inNotation(picked,'hex',old.mode as ColorMode)}));setStatus('')}}/></label></>
      safe(()=>{const values=colorNotations(parseColor(d('input'),d('mode') as 'hex'|'rgb'|'hsl')); output=Object.values(values).join('\n'); preview=<Swatches colors={[values.hex]} label="Converted color" />})
      break
    case 'palette-generator':
      controls=<>{color('base','Base color')}{select('harmony','Harmony',[['analogous','Analogous'],['complementary','Complementary'],['triadic','Triadic'],['monochrome','Monochrome']])}</>
      safe(()=>{const colors=palette(d('base'),d('harmony') as Harmony);preview=<Swatches colors={colors} label="Generated palette" />;output=':root {\n'+colors.map((c,i)=>`  --palette-${i+1}: ${c};`).join('\n')+'\n}';filename='paperclip-palette.css';mimetype='text/css'})
      break
    case 'gradient-generator':
      controls=<>{select('gradient','Type',[['linear','Linear'],['radial','Radial']])}{d('gradient')==='linear'&&num('angle','Angle (°)',0,360)}{color('base','First color')}{num('first','First stop (%)',0,100)}{color('secondary','Last color')}{num('last','Last stop (%)',0,100)}
        {select('three','Middle stop',[['no','Off'],['yes','On']])}{d('three')==='yes'&&<>{color('tertiary','Middle color')}{num('middle','Middle stop (%)',0,100)}</>}</>
      safe(()=>{const stops=[{color:d('base'),position:n('first')},{color:d('secondary'),position:n('last')}];if(d('three')==='yes')stops.push({color:d('tertiary'),position:n('middle')});const backgroundImage=gradient(d('gradient') as 'linear'|'radial',d('gradient')==='linear'?n('angle'):0,stops);preview=<div className="pcd-image" role="img" aria-label="Gradient preview" style={{backgroundImage}}/>;output=`background-image: ${backgroundImage};`;filename='paperclip-gradient.css';mimetype='text/css'})
      break
    case 'css-shadow':
      controls=<>{num('x','Horizontal offset (px)',-200,200)}{num('y','Vertical offset (px)',-200,200)}{num('blur','Blur radius (px)',0,200)}{num('spread','Spread (px)',-100,100)}{color('shade','Shadow color')}{num('opacity','Opacity (%)',0,100)}{select('inset','Placement',[['no','Outer'],['yes','Inset']])}</>
      safe(()=>{const boxShadow=shadow(n('x'),n('y'),n('blur'),n('spread'),d('shade'),n('opacity'),d('inset')==='yes');preview=<div className="pcd-stage"><div className="pcd-box" role="img" aria-label="Box shadow preview" style={{boxShadow}}/></div>;output=`box-shadow: ${boxShadow};`;filename='paperclip-shadow.css';mimetype='text/css'})
      break
    case 'color-blindness-simulator':
      controls=<>{color('base','First color')}{color('secondary','Second color')}{color('tertiary','Third color')}{select('type','Simulation',[['protan','Protanopia'],['deutan','Deuteranopia'],['tritan','Tritanopia']])}</>
      notice=<>Color appearance estimate, not a diagnosis or accessibility test. Uses the <a href="https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html">Machado et al. model</a> at full severity.</>
      safe(()=>{const originals=['base','secondary','tertiary'].map(d);const converted=originals.map(c=>simulate(c,d('type') as Deficiency));preview=<><h3>Original</h3><Swatches colors={originals} label="Original colors"/><h3>Simulated</h3><Swatches colors={converted} label="Simulated colors"/></>;output=originals.map((c,i)=>c+' → '+converted[i]).join('\n')})
      break
    case 'responsive-font-calculator':
      controls=<>{num('min','Minimum font size (px)',1,250,.5)}{num('max','Maximum font size (px)',1,250,.5)}{num('lo','Minimum viewport (px)',100,4000)}{num('hi','Maximum viewport (px)',101,6000)}</>
      notice='The text scales with the viewport. Check browser zoom and user font settings when applying pixel values.'
      safe(()=>{const fontSize=fluidType(n('min'),n('max'),n('lo'),n('hi'));preview=<div className="pcd-stage pcd-type" style={{fontSize}}>The quick brown fox.</div>;output=`font-size: ${fontSize};`;filename='paperclip-font-size.css';mimetype='text/css'})
      break
    case 'border-radius':
      controls=<>{select('unit','Unit',[['px','Pixels'],['%','Percent']])}{num('tl','Top left',0,d('unit')==='%'?100:400)}{num('tr','Top right',0,d('unit')==='%'?100:400)}{num('br','Bottom right',0,d('unit')==='%'?100:400)}{num('bl','Bottom left',0,d('unit')==='%'?100:400)}</>
      safe(()=>{const borderRadius=radius([n('tl'),n('tr'),n('br'),n('bl')],d('unit') as 'px'|'%');preview=<div className="pcd-stage"><div className="pcd-box pcd-radius" role="img" aria-label="Border radius preview" style={{borderRadius}}/></div>;output=`border-radius: ${borderRadius};`;filename='paperclip-radius.css';mimetype='text/css'})
      break
    case 'aspect-ratio':
      controls=<>{num('width','Original width (px)',1,100000)}{num('height','Original height (px)',1,100000)}{select('axis','Target dimension',[['height','Height'],['width','Width']])}{num('fixed','Target size (px)',1,100000)}</>
      notice='The calculated dimension is rounded to the nearest pixel.'
      safe(()=>{const result=aspect(n('width'),n('height'),n('fixed'),d('axis') as 'width'|'height');preview=<div className="pcd-stage"><div className="pcd-box pcd-aspect" role="img" aria-label="Aspect ratio preview" style={{width:Math.min(220,120*n('width')/n('height')),height:Math.min(120,220*n('height')/n('width'))}}/></div>;output=`Ratio: ${result.ratio}\nWidth: ${result.width} px\nHeight: ${result.height} px`})
      break
    case 'svg-shape-generator':
      controls=<>{select('shape','Shape',[['circle','Circle'],['rectangle','Rounded rectangle'],['star','Star']])}{num('size','Size (px)',16,2048)}{color('base','Fill')}{color('shade','Stroke')}{num('stroke','Stroke width',0,48,.5)}</>
      safe(()=>{parseHex(d('base'));output=svgShape(d('shape') as Shape,n('size'),d('base'),d('shade'),n('stroke'));preview=<div className="pcd-stage"><img alt={d('shape')+' shape preview'} src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(output)} /></div>;filename='paperclip-shape.svg';mimetype='image/svg+xml'})
      break
    default:
      return <p role="alert">This design tool is unavailable.</p>
  }
  async function copy() {
    try { await navigator.clipboard.writeText(output);setStatus('Copied to clipboard.') }
    catch {setStatus('Clipboard unavailable. Select and copy the output directly.')}
  }
  return <div className="pc-design utility-wb">
    <div className="wb-panel"><div className="wb-heading"><strong>Controls</strong><span className="wb-kicker">Design</span></div><div className="pcd-controls">{controls}</div></div>
    {notice&&<div className="pcd-notice">{notice}</div>}
    {error ? <p className="pcd-error wb-alert" role="alert">{error}</p>:<><section className="wb-panel" aria-label="Design preview"><div className="wb-heading"><strong>Preview</strong><span className="wb-kicker">Live specimen</span></div>{preview}</section><TextField label="Output" fieldClassName="pcd-output" aria-label="Generated design output" rows={Math.min(9,Math.max(2,output.split('\n').length))} value={output} readOnly wrap="soft"/></>}
    <footer className="wb-actions"><button className="button" type="button" disabled={!output} onClick={()=>void copy()}>Copy output</button><button className="button button-primary" type="button" disabled={!output} onClick={()=>download(output,filename,mimetype)}>Download output</button><span role="status">{status}</span></footer>
  </div>
}
export default function DesignBatchTool({toolId}:{toolId:string;files?:File[]}) {return <Workspace key={toolId} toolId={toolId}/>}
