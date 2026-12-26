import { keepDetails, PageCopier } from '../pdf-suite/copy-pages'
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, degrees, rgb, type PDFFont } from 'pdf-lib'

export const MAX_BYTES=60*1024*1024, MAX_OUTPUT_BYTES=100*1024*1024, MAX_PAGES=150, MAX_FILES=8
export type Angle=0|90|180|270
export type Position='top-left'|'center'|'bottom-right'
export type Stamp={text:string;position:Position;kind:'note'|'watermark'}
export type Source={id:number;name:string;file:File;document:PDFDocument}
export type Entry={id:number;source:number;index:number;rotation:Angle;stamp?:Stamp}
type Box={x:number;y:number;width:number;height:number}
export function angle(value:number):Angle {
  const n=(value%360+360)%360
  if(n!==0&&n!==90&&n!==180&&n!==270)throw new Error('This PDF uses an unsupported page rotation.')
  return n
}
export function dimensions(box:Box,rotation:Angle) {
  return rotation===90||rotation===270?[box.height,box.width] as const:[box.width,box.height] as const
}
export function toPdf(box:Box,rotation:Angle,left:number,top:number) {
  const {x,y,width:w,height:h}=box
  if(rotation===90)return {x:x+top,y:y+left}
  if(rotation===180)return {x:x+w-left,y:y+top}
  if(rotation===270)return {x:x+w-top,y:y+h-left}
  return {x:x+left,y:y+h-top}
}
export function stampLayout(box:Box,rotation:Angle,position:Position,size:number,textWidth:number) {
  const [w,h]=dimensions(box,rotation)
  const margin=Math.min(w,h)*.06
  const x=position==='top-left'?margin:position==='center'?(w-textWidth)/2:w-margin-textWidth
  const baseline=position==='top-left'?margin+size:position==='center'?(h+size*.68)/2:h-margin
  return {left:x,baseline,...toPdf(box,rotation,x,baseline)}
}
export function validateStamp(text:string,font:PDFFont) {
  const t=text.trim()
  if(!t||t.length>100||/[\r\n\t]/u.test(t))throw new Error('Enter one line of text, up to 100 characters.')
  try{font.encodeText(t)}catch{throw new Error('Use characters supported by the PDF standard font; emoji and some scripts are not supported.')}
  return t
}
export async function readSource(file:File,id:number):Promise<Source> {
  if(!file.size||file.size>MAX_BYTES)throw new Error('Choose a non-empty PDF no larger than 60 MiB.')
  const header=await file.slice(0,1024).text()
  if(!header.includes('%PDF-'))throw new Error('Select a valid PDF file.')
  try{
    const document=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false})
    if(!document.getPageCount()||document.getPageCount()>MAX_PAGES)throw new Error('PDF Studio supports 1–150 pages.')
    return {id,name:file.name,file,document}
  }catch(e){
    if(e instanceof Error&&e.message==='PDF Studio supports 1–150 pages.')throw e
    throw new Error(`Could not read "${file.name}". Password-protected or damaged PDFs are not supported.`)
  }
}
export function move<T>(items:T[],index:number,delta:number) {
  const target=index+delta
  if(index<0||index>=items.length||target<0||target>=items.length)return items
  const next=items.slice(); [next[index],next[target]]=[next[target],next[index]]
  return next
}
export async function fontFor(stamp:Stamp){
  const document=await PDFDocument.create()
  return document.embedFont(stamp.kind==='watermark'?StandardFonts.HelveticaBold:StandardFonts.Helvetica)
}
export function stampStyle(stamp:Stamp,box:Box,rotation:Angle,font:PDFFont){
  const text=validateStamp(stamp.text,font)
  const [w,h]=dimensions(box,rotation)
  const desired=Math.min(stamp.kind==='watermark'?34:14,Math.min(w,h)*(stamp.kind==='watermark'?.092:.044))
  const ratio=font.widthOfTextAtSize(text,1)
  const size=Math.min(desired,w*.86/ratio)
  const pos=stampLayout(box,rotation,stamp.position,size,ratio*size)
  return {text,size,...pos}
}
export async function exportStudio(sources:Source[],entries:Entry[]) {
  if(!entries.length||entries.length>MAX_PAGES)throw new Error('Keep between 1 and 150 pages to export.')
  const output=await PDFDocument.create()
  const sourcesById=new Map(sources.map(s=>[s.id,s.document]))
  const copier=new PageCopier(output)
  // Copy once per source so shared embedded fonts/images are not reimported for each page.
  const byEntry=new Map<number,ReturnType<PDFDocument['getPage']>>()
  for(const [id,doc] of sourcesById){
    const matching=entries.filter(r=>r.source===id)
    if(!matching.length)continue
    const pages=await copier.copy(doc,matching.map(r=>r.index))
    for(const [i,row] of matching.entries())byEntry.set(row.id,pages[i])
  }
  const plain=await output.embedFont(StandardFonts.Helvetica),bold=await output.embedFont(StandardFonts.HelveticaBold)
  for(const row of entries){
    const page=byEntry.get(row.id)
    if(!page)throw new Error('A source page is no longer available.')
    output.addPage(page)
    const rotate=angle(page.getRotation().angle+row.rotation)
    page.setRotation(degrees(rotate))
    if(row.stamp){
      // The copier deduplicates PDF objects within one source. Share original
      // streams, but detach page containers before drawing so duplicates stay independent.
      const contents=page.node.Contents()
      if(contents instanceof PDFArray) page.node.set(PDFName.Contents,contents.clone())
      const resources=page.node.Resources()?.clone()
      if(resources){
        for(const key of [PDFName.Font,PDFName.XObject,PDFName.ExtGState]){
          const dictionary=resources.lookupMaybe(key,PDFDict)
          if(dictionary) resources.set(key,dictionary.clone())
        }
        page.node.set(PDFName.Resources,resources)
      }
      const font=row.stamp.kind==='watermark'?bold:plain
      const s=stampStyle(row.stamp,page.getCropBox(),rotate,font)
      page.drawText(s.text,{x:s.x,y:s.y,font,size:s.size,rotate:degrees(rotate),opacity:row.stamp.kind==='watermark'?.28:.9,color:rgb(.17,.20,.25)})
    }
  }
  copier.relink()
  const used=[...new Set(entries.map(row=>row.source))]
  if(used.length===1)keepDetails(output,sourcesById.get(used[0])!)
  const bytes=await output.save()
  if(bytes.byteLength>MAX_OUTPUT_BYTES)throw new Error('The output PDF exceeds 100 MiB. Try exporting fewer pages.')
  return new Blob([new Uint8Array(bytes)],{type:'application/pdf'})
}
