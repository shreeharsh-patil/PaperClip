import { PDFArray,PDFDict,PDFName,StandardFonts,degrees,rgb } from 'pdf-lib'
import { pages,stem } from '../media/engine'
import { angle,dimensions,MAX_OUTPUT_BYTES,readSource,toPdf } from '../pdf-studio/studio'

export const positions=['top-left','top-center','top-right','bottom-left','bottom-center','bottom-right'] as const
export const formats=['decimal','page','roman'] as const
export type Position=typeof positions[number]
export type Format=typeof formats[number]
export type Options={range:string;start:string;format:Format;position:Position;size:number}
export const defaults:Options={range:'',start:'1',format:'decimal',position:'bottom-center',size:12}

export function label(n:number,format:Format) {
  if(format==='decimal')return String(n)
  if(format==='page')return `Page ${n}`
  if(!Number.isInteger(n)||n<1||n>3999)throw new Error('Roman numbering supports values from 1 to 3,999.')
  let out=''
  for(const [value,symbol] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']] as const){
    while(n>=value){out+=symbol;n-=value}
  }
  return out
}
export function plan(count:number,{range,start,format,position,size}:Options){
  if(!(formats as readonly string[]).includes(format)||!(positions as readonly string[]).includes(position))throw new Error('Select a numbering format and position.')
  if(!Number.isInteger(size)||size<8||size>30)throw new Error('Use a font size between 8 and 30 pt.')
  if(!/^\d{1,5}$/.test(start.trim())||Number(start)<1)throw new Error('The first number must be a whole number from 1 to 99,999.')
  const indices=range.trim()?pages(range,count).sort((a,b)=>a-b):Array.from({length:count},(_,i)=>i)
  const first=Number(start)
  if(first+indices.length-1>99999)throw new Error('The final number cannot exceed 99,999.')
  return indices.map((index,i)=>({index,text:label(first+i,format)}))
}
export function placement(box:{x:number;y:number;width:number;height:number},rotation:ReturnType<typeof angle>,position:Position,fontSize:number,textWidth:number){
  const [w,h]=dimensions(box,rotation)
  const inset=Math.min(36,Math.min(w,h)*.075)
  if(w<=0||h<=0||![w,h].every(Number.isFinite)||textWidth>w-2*inset||fontSize>h-2*inset) throw new Error('The number is too large to fit. Try a smaller font size.')
  const x=position.endsWith('left')?inset:position.endsWith('right')?w-inset-textWidth:(w-textWidth)/2
  const baseline=position.startsWith('top')?inset+fontSize:h-inset
  return toPdf(box,rotation,x,baseline)
}
export async function addPageNumbers(file:File,opts:Options) {
  const {document}=await readSource(file,0)
  const order=plan(document.getPageCount(),opts)
  const font=await document.embedFont(StandardFonts.Helvetica)
  for(const {index,text} of order){
    const page=document.getPage(index)
    const rotation=angle(page.getRotation().angle)
    const coords=placement(page.getCropBox(),rotation,opts.position,opts.size,font.widthOfTextAtSize(text,opts.size))
    // Pages produced by organizers can share their original content/resources.
    // Detach only mutable containers before drawing, preserving embedded objects.
    const content=page.node.Contents()
    if(content instanceof PDFArray)page.node.set(PDFName.Contents,content.clone())
    const resources=page.node.Resources()?.clone()
    if(resources){
      for(const key of [PDFName.Font,PDFName.XObject,PDFName.ExtGState]){
        const entry=resources.lookupMaybe(key,PDFDict)
        if(entry)resources.set(key,entry.clone())
      }
      page.node.set(PDFName.Resources,resources)
    }
    page.drawText(text,{...coords,size:opts.size,font,rotate:degrees(rotation),color:rgb(.12,.13,.14)})
  }
  const bytes=await document.save({updateFieldAppearances:false})
  if(bytes.byteLength>MAX_OUTPUT_BYTES)throw new Error('The output PDF exceeds 100 MiB.')
  return {file:new File([new Uint8Array(bytes)],`${stem(file.name)}-numbered.pdf`,{type:'application/pdf'}),count:order.length}
}
