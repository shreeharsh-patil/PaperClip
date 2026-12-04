import { MB,readImageSize } from '../media/engine'
import { metadata } from '../image-batch/engine'
import { boundedRaster, hexRgb, removeConnected, rgbHex, rotationBounds, sampleCorner, type RasterResult, type RasterSettings } from './raster-core'

async function process(file:File,options:RasterSettings):Promise<RasterResult> {
  if(!file.size||file.size>25*MB)throw new Error('Choose one PNG, JPEG or WebP image up to 25 MiB.')
  const header=new Uint8Array(await file.arrayBuffer())
  const [width,height]=readImageSize(header)
  boundedRaster(width,height,options.mode)
  if(metadata(header).blocks.includes('Animation'))throw new Error('Choose a still image. Animated PNG and WebP are not supported.')
  if(typeof OffscreenCanvas!=='function'||typeof createImageBitmap!=='function')throw new Error('This browser does not support local image processing. Use an updated browser.')
  let bitmap:ImageBitmap
  try {bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch {throw new Error('The browser could not decode this image. Choose a valid PNG, JPEG or WebP.')}
  let surface:OffscreenCanvas|undefined
  try {
    boundedRaster(bitmap.width,bitmap.height,options.mode)
    const rotation=options.mode==='rotate'?rotationBounds(bitmap.width,bitmap.height,options.angle):null
    const w=rotation?.w??bitmap.width,h=rotation?.h??bitmap.height
    surface=new OffscreenCanvas(w,h)
    const ctx=surface.getContext('2d',{willReadFrequently:!rotation})
    if(!ctx)throw new Error('Canvas rendering is unavailable.')
    let removed:number|undefined, sampled:string|undefined
    if(rotation){
      ctx.translate(w/2,h/2)
      ctx.scale(options.horizontal?-1:1,options.vertical?-1:1)
      ctx.transform(rotation.cosine,rotation.sine,-rotation.sine,rotation.cosine,0,0)
      ctx.imageSmoothingEnabled=options.angle%90!==0
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2)
    }else{
      ctx.drawImage(bitmap,0,0)
      const pixels=ctx.getImageData(0,0,w,h)
      const color=options.color?hexRgb(options.color):sampleCorner(pixels.data,w,h)
      sampled=rgbHex(color)
      removed=removeConnected(pixels.data,w,h,color,options.tolerance)
      if(removed)ctx.putImageData(pixels,0,0)
    }
    const blob=await surface.convertToBlob({type:'image/png'})
    if(blob.type!=='image/png'||!blob.size)throw new Error('PNG export failed.')
    return {blob,width:w,height:h,removed,sampled}
  }finally{
    bitmap.close()
    if(surface){surface.width=0;surface.height=0}
  }
}
self.onmessage=async ({data}:MessageEvent<{file:File;options:RasterSettings}>)=>{
  try {self.postMessage({result:await process(data.file,data.options)})}
  catch(error){self.postMessage({error:error instanceof Error?error.message:'Could not process this image.'})}
}
