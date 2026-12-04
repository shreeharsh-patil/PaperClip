import { MB, assertImageSize, getImageFileSize, openImage, stem, type Result } from '../media/engine'

export const ids = ['batch-resize','blur-image','grayscale-image','image-metadata','image-watermark','remove-metadata','sharpen-image'] as const
export type Id = typeof ids[number]
export type Options = { maxWidth: number; maxHeight: number; amount: number; label: string; opacity: number }
export const defaults: Options = { maxWidth: 1200, maxHeight: 1200, amount: 50, label: '', opacity: 70 }
export function fit(w: number, h: number, maxW: number, maxH: number): [number,number] {
  assertImageSize(w,h)
  if (![maxW,maxH].every(x=>Number.isInteger(x)&&x>=1&&x<=8192)) throw new Error('Enter maximum dimensions between 1 and 8,192 pixels.')
  const scale = Math.min(maxW/w,maxH/h,1)
  return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))]
}
export function filter(input: Uint8ClampedArray,w: number,h: number,id: 'blur-image'|'grayscale-image'|'sharpen-image',amount: number) {
  assertImageSize(w,h)
  if (w*h > 4_000_000 || input.length !== w*h*4) throw new Error('Filters support up to 4 megapixels.')
  if (!Number.isFinite(amount)||amount<0||amount>100) throw new Error('Strength must be between 0 and 100.')
  const output=new Uint8ClampedArray(input), t=amount/100
  if (!t) return output
  if (id==='grayscale-image') {
    for(let p=0;p<input.length;p+=4) {
      const gray=input[p]*.2126+input[p+1]*.7152+input[p+2]*.0722
      for(let c=0;c<3;c++) output[p+c]=input[p+c]*(1-t)+gray*t
    }
    return output
  }
  const blur=id==='blur-image'
  const weights=blur?[1,2,1,2,4,2,1,2,1]:[0,1,0,1,0,1,0,1,0]
  const divisor=blur?16:4
  const offset=new Int32Array(9)
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const p=(y*w+x)*4
    let a=0, n=0
    for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++,n++) {
      const q=(Math.max(0,Math.min(h-1,y+j))*w+Math.max(0,Math.min(w-1,x+i)))*4
      offset[n]=q; a+=weights[n]*input[q+3]
    }
    if(blur) output[p+3]=(1-t)*input[p+3]+t*a/divisor
    for(let c=0;c<3;c++) {
      let color=0
      for(let k=0;k<9;k++) color+=weights[k]*input[offset[k]+c]*input[offset[k]+3]
      if(blur) {
        const alpha=(1-t)*input[p+3]+t*a/divisor
        output[p+c]=alpha ? ((1-t)*input[p+c]*input[p+3]+t*color/divisor)/alpha : 0
      } else if (a && input[p+3]) {
        output[p+c]=input[p+c]+t*(input[p+c]-color/a)
      }
    }
  }
  return output
}
export function metadata(b: Uint8Array) {
  const view=new DataView(b.buffer,b.byteOffset,b.byteLength)
  const label=(p: number,n: number)=>String.fromCharCode(...b.subarray(p,p+n))
  const blocks=new Set<string>()
  if(b[0]===137&&label(1,3)==='PNG') {
    const labels: Record<string,string>={eXIf:'EXIF',iCCP:'ICC profile',tEXt:'Text',iTXt:'International text',zTXt:'Compressed text',pHYs:'Pixel density',acTL:'Animation'}
    for(let p=8;p+12<=b.length;) {
      const n=view.getUint32(p), id=label(p+4,4)
      if(p+12+n>b.length||id==='IEND') break
      if(labels[id]) blocks.add(labels[id])
      p+=n+12
    }
    return { format:'PNG', blocks:[...blocks] }
  }
  if(label(0,4)==='RIFF'&&label(8,4)==='WEBP') {
    const labels: Record<string,string>={EXIF:'EXIF','XMP ':'XMP',ICCP:'ICC profile',ANIM:'Animation'}
    for(let p=12;p+8<=b.length;) {
      const n=view.getUint32(p+4,true),id=label(p,4)
      if(p+8+n>b.length) break
      if(labels[id]) blocks.add(labels[id])
      p+=8+n+(n%2)
    }
    return { format:'WebP', blocks:[...blocks] }
  }
  if(b[0]===255&&b[1]===216) {
    for(let p=2;p+4<=b.length&&b[p]===255;) {
      while(b[p]===255) p++
      const marker=b[p++]
      if(marker===0xda||marker===0xd9||p+2>b.length) break
      const length=view.getUint16(p), start=p+2
      if(length<2||p+length>b.length) break
      const matches=(s:string)=>length>=2+s.length&&label(start,s.length)===s
      if(marker===0xe0&&matches('JFIF\0')) blocks.add('JFIF')
      if(marker===0xe1&&matches('Exif\0\0')) blocks.add('EXIF')
      if(marker===0xe1&&(matches('http://ns.adobe.com/xap/1.0/\0')||matches('http://ns.adobe.com/xmp/extension/\0'))) blocks.add('XMP')
      if(marker===0xe2&&matches('ICC_PROFILE\0')) blocks.add('ICC profile')
      if(marker===0xed&&matches('Photoshop 3.0\0')) blocks.add('Photoshop resource block')
      if(marker===0xfe) blocks.add('Comment')
      p+=length
    }
    return { format:'JPEG', blocks:[...blocks] }
  }
  throw new Error('Choose a valid PNG, JPEG or WebP.')
}
export async function inspect(file: File) {
  const [width,height]=await getImageFileSize(file)
  return { file:file.name, bytes:file.size, headerWidth:width, headerHeight:height, ...metadata(new Uint8Array(await file.arrayBuffer())) }
}
export async function run(id: Exclude<Id,'image-metadata'>, file: File,opts: Options): Promise<Result> {
  const isFilter=id==='blur-image'||id==='grayscale-image'||id==='sharpen-image'
  if (isFilter) {
    const [width,height]=await getImageFileSize(file)
    if (width*height>4_000_000) throw new Error('Filters support up to 4 megapixels.')
  }
  const bitmap=await openImage(file), canvas=document.createElement('canvas')
  try {
    const [w,h]=id==='batch-resize'?fit(bitmap.width,bitmap.height,opts.maxWidth,opts.maxHeight):[bitmap.width,bitmap.height]
    if(isFilter&&w*h>4_000_000) throw new Error('Filters support up to 4 megapixels.')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:isFilter})
    if(!ctx) throw new Error('Canvas rendering is unavailable.')
    ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,w,h)
    if(isFilter) {
      const pixels=ctx.getImageData(0,0,w,h)
      pixels.data.set(filter(pixels.data,w,h,id,opts.amount))
      ctx.putImageData(pixels,0,0)
    }
    if(id==='image-watermark') {
      const label=opts.label.trim()
      if(!label||label.length>120) throw new Error('Enter watermark text up to 120 characters.')
      if(!Number.isFinite(opts.opacity)||opts.opacity<1||opts.opacity>100) throw new Error('Opacity must be between 1 and 100.')
      const pad=Math.min(w,h)*.045, size=Math.min(w,h)*.075
      ctx.textAlign='right';ctx.textBaseline='bottom';ctx.font=`600 ${size}px system-ui, sans-serif`
      ctx.globalAlpha=opts.opacity/100;ctx.fillStyle='white';ctx.strokeStyle='black';ctx.lineWidth=size*.09;ctx.lineJoin='round'
      ctx.strokeText(label,w-pad,h-pad,w-2*pad);ctx.fillText(label,w-pad,h-pad,w-2*pad)
    }
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(x=>x?resolve(x):reject(new Error('PNG export failed.')),'image/png'))
    if(blob.size>80*MB) throw new Error('Output exceeds 80 MiB.')
    return {name:`${stem(file.name)}-${id}.png`,blob}
  } finally { bitmap.close();canvas.width=0;canvas.height=0 }
}
