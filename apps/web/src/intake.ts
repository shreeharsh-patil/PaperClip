import { identify,maxTextSize } from './files'
import { recommend,type Discoverable } from './discovery'

export const MAX_INTAKE_FILES=12
export type IntakeFile={
 id:number; file:File; extension:string; declaredType:string; signature:string|null;
 detectedFormat:string; detection:'signature'|'extension'|'mime'|'unknown'; preview?:string
}
const mimeFormats:Record<string,string>={
 'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif',
 'image/svg+xml':'svg','image/avif':'avif','text/csv':'csv','text/tab-separated-values':'tsv',
 'application/json':'json','text/markdown':'md','text/plain':'txt','text/html':'html',
 'application/zip':'zip','application/x-zip-compressed':'zip','audio/wav':'wav','audio/wave':'wav',
 'audio/x-wav':'wav','audio/mpeg':'mp3','video/mp4':'mp4','application/xml':'xml','text/xml':'xml',
}
const anyFile=new Set(['file-hash','file-inspector','zip-create','hash-generator','encrypt-file','decrypt-file','folder-inspector'])
const multiple=new Map<string,[number,number]>([
 ['pdf-studio',[1,8]],['images-to-pdf',[1,12]],['merge-pdf',[2,12]],['contact-sheet',[2,12]],['batch-resize',[1,12]],['file-inspector',[1,12]],['zip-create',[1,12]],['folder-inspector',[1,12]],
 ['pdf-editor',[1,12]],['pdf-sign',[1,8]],['pdf-annotate',[1,8]],['pdf-organizer',[1,8]],['pdf-compare',[2,2]],['pdf-interleave',[2,2]],['image-compare',[1,2]],['audio-joiner',[2,12]],['gif-maker',[2,12]],['gif-maker-media',[2,12]],
 ...['image-collage','image-combine','screenshot-stitch-horizontal','screenshot-stitch-vertical','sprite-sheet-generator'].map(id=>[id,[2,12]] as [string,[number,number]]),
 ...['batch-compress','batch-convert','batch-crop','batch-rotate','batch-images','image-transform','image-dimensions'].map(id=>[id,[1,12]] as [string,[number,number]]),

])
const matches=(formats:readonly string[],kind:string)=>formats.includes(kind)||(kind==='jpg'&&formats.includes('jpeg'))||(kind==='jpeg'&&formats.includes('jpg'))
export async function inspectIntakeFile(file:File,id:number,preview?:string):Promise<IntakeFile>{
 const info=await identify(file)
 const type=file.type.toLowerCase().split(';')[0].trim()
 // ZIP signatures also back HTML-independent container formats. Treat the
 // outer container as ZIP for inspection, not as proof of a compatible editor.
 // MP4, M4A and QuickTime share the same container signature. Use the file
 // suffix for this ambiguous family; the selected tool still decodes it.
 const office=info.signature==='zip'&&['docx','xlsx','pptx'].includes(info.extension)
 const detectedFormat=office?info.extension:info.signature==='isobmff' && ['mp4','m4a','mov'].includes(info.extension)
  ? info.extension : info.signature??info.extension??''
 const format=detectedFormat||mimeFormats[type]||''
 return {...info,id,file,detectedFormat:format,detection:info.signature?'signature':info.extension?'extension':format?'mime':'unknown',...(preview?{preview}:{})}
}
export function acceptsIntake(tool:Discoverable,files:readonly IntakeFile[]):boolean{
 if(!files.length)return false
 const [minimum,maximum]=multiple.get(tool.id)??[1,1]
 if(files.length<minimum||files.length>maximum)return false
 if(anyFile.has(tool.id))return true
 return files.every(f=>Boolean(f.detectedFormat)&&matches(tool.formats,f.detectedFormat))
}
export function suggestIntake<T extends Discoverable>(tools:readonly T[],files:readonly IntakeFile[]):T[]{
 if(!files.length)return []
 const direct=tools.filter(t=>acceptsIntake(t,files)&&!anyFile.has(t.id))
 const ranked=recommend(direct,files.map(f=>({signature:f.detectedFormat||null,extension:f.extension})))
 if(direct.length)return [...ranked,...direct.filter(x=>!ranked.includes(x))]
 return ['file-inspector','zip-create','file-hash'].flatMap(id=>{const t=tools.find(x=>x.id===id);return t&&acceptsIntake(t,files)?[t]:[]})
}
export function editableTarget(target:EventTarget|null){
 return typeof HTMLElement!=='undefined'&&target instanceof HTMLElement&&
   Boolean(target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.cm-editor'))
}
function delimitedSample(s:string,separator:string){
 const lines=s.split(/\r?\n/).filter(l=>l.trim()).slice(0,10)
 if(lines.length<2)return false
 const widths=lines.map(line=>{
   let cols=1,quote=false
   for(let i=0;i<line.length;i++){
     if(line[i]==='"'){
       if(quote&&line[i+1]==='"'){i++;continue}
       quote=!quote
     }else if(!quote&&line[i]===separator)cols++
   }
   return quote?0:cols
 })
 return widths[0]>1&&widths.every(w=>w===widths[0])
}
export function clipboardTextFile(text:string):File|null{
 if(!text.trim())return null
 if(text.length>maxTextSize||new TextEncoder().encode(text).length>maxTextSize)throw new Error('Pasted text must be 2 MiB or smaller.')
 const s=text.trim(),sample=s.slice(0,12_000)
 let ext='txt',mime='text/plain'
 if((s[0]==='{'&&s.endsWith('}'))||(s[0]==='['&&s.endsWith(']'))){
   try{JSON.parse(s);ext='json';mime='application/json'}catch{/* Not confirmed JSON; leave the text intact. */}
 }else if(delimitedSample(sample,'\t')){ext='tsv';mime='text/tab-separated-values'}
 else if(delimitedSample(sample,',')){ext='csv';mime='text/csv'}
 return new File([text],`pasted.${ext}`,{type:mime})
}
export function clipboardFiles(data:DataTransfer){
 const direct=Array.from(data.files)
 return direct.length?direct:Array.from(data.items).flatMap(item=>item.kind==='file'?item.getAsFile()??[]:[])
}
export async function readClipboardIntake():Promise<{files:File[];preview?:string}>{
 const c=navigator.clipboard
 if(!c)throw new Error('Clipboard access is unavailable. Use your normal paste shortcut.')
 const images:File[]=[]
 let text=''
 if(c.read){
   const items=await c.read()
   for(const item of items){
     const mt=item.types.find(type=>['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(type))
     if(mt&&images.length<MAX_INTAKE_FILES+1){
       const blob=await item.getType(mt);const ext=mimeFormats[mt]
       images.push(new File([blob],`pasted-${images.length+1}.${ext}`,{type:mt}))
     }else if(!text&&item.types.includes('text/plain')){
       const blob=await item.getType('text/plain')
       if(blob.size>maxTextSize)throw new Error('Pasted text must be 2 MiB or smaller.')
       text=await blob.text()
     }
   }
 }else if(c.readText)text=await c.readText()
 if(images.length)return {files:images}
 const file=clipboardTextFile(text)
 return file?{files:[file],preview:text.slice(0,180)}:{files:[]}
}
