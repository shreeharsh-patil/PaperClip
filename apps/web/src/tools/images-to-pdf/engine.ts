import { MB, openImage } from '../media/engine'

export const MAX_IMAGES = 12
export const MAX_IMAGE_BYTES = 48 * MB
const MAX_PDF_BYTES = 32 * MB
const MAX_EDGE = 2400
const paper = { A4: [595.28, 841.89], Letter: [612, 792] } as const
export type PdfImageOptions = {
  size: keyof typeof paper
  orientation: 'auto' | 'portrait' | 'landscape'
  margin: 0 | 18 | 36
}
export const defaultImagePdf: PdfImageOptions = { size: 'A4', orientation: 'auto', margin: 18 }

export function imagePage(w: number, h: number, opts: PdfImageOptions) {
  if (![w,h].every(n => Number.isFinite(n) && n > 0)) throw new Error('An image has invalid dimensions.')
  if (!Object.hasOwn(paper, opts.size) || !['auto','portrait','landscape'].includes(opts.orientation) || ![0,18,36].includes(opts.margin)) {
    throw new Error('Choose a supported paper size, orientation and margin.')
  }
  const [short,long] = paper[opts.size]
  const landscape = opts.orientation === 'landscape' || (opts.orientation === 'auto' && w > h)
  const [pageW,pageH] = landscape ? [long,short] : [short,long]
  const scale = Math.min((pageW - 2*opts.margin) / w, (pageH - 2*opts.margin) / h)
  const width = w*scale, height = h*scale
  return { pageW,pageH,width,height,x:(pageW-width)/2,y:(pageH-height)/2 }
}

export async function makeImagePdf(files: readonly File[], opts: PdfImageOptions, signal: AbortSignal, onProgress: (done:number)=>void) {
  if (!files.length || files.length > MAX_IMAGES) throw new Error('Choose between 1 and 12 images.')
  if (files.some(f => !f.size) || files.reduce((sum,f) => sum + f.size, 0) > MAX_IMAGE_BYTES) {
    throw new Error('Images must be non-empty and total no more than 48 MiB.')
  }
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setProducer('Paperclip')
  for (const [i,file] of files.entries()) {
    signal.throwIfAborted()
    const bitmap = await openImage(file).catch(() => { throw new Error(`Could not open “${file.name}”. Use a valid PNG, JPEG, or WebP within the image limits.`) })
    const canvas = document.createElement('canvas')
    try {
      signal.throwIfAborted()
      const place = imagePage(bitmap.width,bitmap.height,opts)
      const scale = Math.min(1,MAX_EDGE/Math.max(bitmap.width,bitmap.height))
      canvas.width = Math.max(1,Math.round(bitmap.width*scale))
      canvas.height = Math.max(1,Math.round(bitmap.height*scale))
      const ctx = canvas.getContext('2d',{alpha:false})
      if (!ctx) throw new Error('Image rendering is unavailable in this browser.')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const image = await new Promise<Blob>((resolve,reject) => canvas.toBlob(blob => blob?.type === 'image/jpeg' ? resolve(blob) : reject(new Error('Image encoding failed.')),'image/jpeg',.92))
      signal.throwIfAborted()
      const embedded = await pdf.embedJpg(await image.arrayBuffer())
      const page = pdf.addPage([place.pageW,place.pageH])
      page.drawImage(embedded,{x:place.x,y:place.y,width:place.width,height:place.height})
      onProgress(i+1)
      // Give the page a chance to render progress and accept cancellation.
      await new Promise(resolve => setTimeout(resolve,0))
    } finally {
      bitmap.close()
      canvas.width = canvas.height = 0
    }
  }
  signal.throwIfAborted()
  const bytes = await pdf.save()
  signal.throwIfAborted()
  if (bytes.byteLength > MAX_PDF_BYTES) throw new Error('The PDF exceeds 32 MiB. Export fewer images at once.')
  return new File([new Uint8Array(bytes)],'paperclip-images.pdf',{type:'application/pdf'})
}
