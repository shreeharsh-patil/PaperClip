export function textStats(s:string){
  const words=typeof Intl.Segmenter==='function'?[...new Intl.Segmenter(undefined,{granularity:'word'}).segment(s)].filter(x=>x.isWordLike).length:(s.match(/\S+/g)??[]).length
  return {words,characters:Array.from(s).length,lines:s ? s.split(/\r\n|\r|\n/).length:0,reading:words?Math.max(1,Math.ceil(words/220)):0}
}
export function encodeBase64(s:string){
  const bytes=new TextEncoder().encode(s)
  let value=''
  for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(value)
}
export function decodeBase64(s:string){
  const normalized=s.replace(/[\t\n\r ]/g,'')
  if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(normalized))throw new Error('Enter standard Base64 with correct padding.')
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(normalized),c=>c.charCodeAt(0)))
}
/** Keeps letters after an apostrophe or digit lower case: "Don't", "3rd". */
export const titleCase=(s:string)=>s.toLocaleLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}]+)*/gu,w=>{const [first,...rest]=w;return first.toLocaleUpperCase()+rest.join('')})
export function isoToMilliseconds(raw:string){
  const m=/^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.exec(raw.trim())
  if(!m)throw new Error('Enter an ISO timestamp with a timezone, e.g. 2026-12-04T12:00:00Z.')
  const time=new Date(raw.trim()).getTime()
  // Browsers silently roll 30 February over to 2 March.
  if(!Number.isFinite(time)||Number(m[3])>new Date(Date.UTC(2000+Number(m[1])%400,Number(m[2]),0)).getUTCDate())throw new Error('This date is not valid or is out of range.')
  return time
}
const classes=['ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz','0123456789','!#$%&()*+,-.:;<=>?@[]^_{|}~']
function randomBelow(n:number){
  const a=new Uint32Array(1),max=2**32,cut=max-max%n
  do{crypto.getRandomValues(a)}while(a[0]>=cut)
  return a[0]%n
}
export function password(length:number,flags:boolean[]){
  const groups=classes.filter((_,i)=>flags[i])
  if(!groups.length)throw new Error('Choose at least one character set.')
  if(!Number.isInteger(length)||length<8||length>128)throw new Error('Choose a length between 8 and 128.')
  const pool=groups.join('')
  for(let tries=0;tries<300;tries++){
    const result=Array.from({length},()=>pool[randomBelow(pool.length)]).join('')
    if(groups.every(g=>Array.from(result).some(c=>g.includes(c))))return result
  }
  throw new Error('Unable to satisfy the selected sets. Try again.')
}
export async function digest(value:BufferSource,algorithm:'SHA-256'|'SHA-384'|'SHA-512'){
  return Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,value)),b=>b.toString(16).padStart(2,'0')).join('')
}
export const units = {Length:{mm:0.001,cm:0.01,m:1,km:1000,in:0.0254,ft:0.3048,yd:0.9144,mi:1609.344},Mass:{mg:0.000001,g:0.001,kg:1,oz:0.028349523125,lb:0.45359237},Temperature:{'°C':1,'°F':1,K:1}}
export type Dimension=keyof typeof units
export function convertUnit(kind:Dimension,value:number,from:string,to:string){
  const map:Record<string,number>=units[kind]
  if(!Number.isFinite(value)||!Object.hasOwn(map,from)||!Object.hasOwn(map,to))throw new Error('Enter a finite value and valid units.')
  if(kind!=='Temperature')return value*map[from]/map[to]
  const c=from==='K'?value-273.15:from==='°F'?(value-32)*5/9:value
  if(c<-273.15-1e-10)throw new Error('Temperature cannot be below absolute zero.')
  return to==='K'?c+273.15:to==='°F'?c*9/5+32:c
}
export function contrast(a:string,b:string){
  function luminance(s:string){if(!/^#[a-f\d]{6}$/i.test(s))throw new Error('Use six-digit CSS hex colors.');return [1,3,5].map(i=>parseInt(s.slice(i,i+2),16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[0.2126,0.7152,0.0722][i],0)}
  const x=luminance(a),y=luminance(b)
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)
}
