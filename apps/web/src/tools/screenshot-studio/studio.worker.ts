import { metadata } from '../image-batch/engine'
import { MB,readImageSize } from '../media/engine'
import { geometry,paint,type Scene } from './scene'

self.onmessage=async ({data}:MessageEvent<{file:File;scene:Scene;preview:boolean}>)=>{
  let bitmap:ImageBitmap|undefined, canvas:OffscreenCanvas|undefined
  try{
    const {file,scene,preview}=data
    if(!file.size||file.size>25*MB)throw new Error('Choose a still PNG, JPEG or WebP up to 25 MiB.')
    const bytes=new Uint8Array(await file.arrayBuffer())
    const [w,h]=readImageSize(bytes)
    geometry(w,h,scene)
    if(metadata(bytes).blocks.includes('Animation'))throw new Error('This workspace accepts still images only.')
    if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap!=='function')throw new Error('This browser does not support local rendering. Try an updated browser.')
    try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}
    catch{throw new Error('Could not decode this image. Choose a complete, valid PNG, JPEG or WebP.')}
    const g=geometry(bitmap.width,bitmap.height,scene)
    const ratio=preview?Math.min(1,880/Math.max(g.width,g.height)):1
    canvas=new OffscreenCanvas(Math.max(1,Math.ceil(g.width*ratio)),Math.max(1,Math.ceil(g.height*ratio)))
    const ctx=canvas.getContext('2d')
    if(!ctx)throw new Error('Canvas rendering is unavailable.')
    paint(ctx,bitmap,scene,g,ratio)
    const blob=await canvas.convertToBlob({type:'image/png'})
    if(blob.type!=='image/png'||!blob.size)throw new Error('PNG export failed.')
    self.postMessage({result:{blob,width:g.width,height:g.height}})
  }catch(e){self.postMessage({error:e instanceof Error?e.message:'Could not render this composition.'})}
  finally{bitmap?.close();if(canvas){canvas.width=0;canvas.height=0}}
}
