export type Frame = 'image' | 'browser' | 'print'
export type CanvasSize = 'automatic' | 'square' | 'wide' | 'portrait' | 'custom'
export type Scene = {frame:Frame; preset:CanvasSize; width:number; height:number; padding:number; radius:number; shadow:number; backdrop:'solid'|'gradient'|'transparent'; color:string; end:string; title:string}
export const initial:Scene={frame:'browser',preset:'automatic',width:1600,height:1000,padding:48,radius:12,shadow:45,backdrop:'solid',color:'#e8ddc9',end:'#9ba3d9',title:''}
const sizes:Partial<Record<CanvasSize,[number,number]>>={square:[1080,1080],wide:[1600,900],portrait:[1080,1350]}
const inRange=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
const isColor=(s:string)=>/^#[0-9a-f]{6}$/i.test(s)

export function geometry(sw:number,sh:number,s:Scene) {
  if(!inRange(sw,1,8192)||!inRange(sh,1,8192)||sw*sh>12_000_000) throw new Error('Choose an image up to 12 megapixels and 8,192 px per side.')
  if(!['image','browser','print'].includes(s.frame)||!['automatic','square','wide','portrait','custom'].includes(s.preset)||!['solid','gradient','transparent'].includes(s.backdrop))throw new Error('Choose a supported frame, canvas and background.')
  if(!inRange(s.padding,0,240)||!inRange(s.radius,0,64)||!inRange(s.shadow,0,100)||!isColor(s.color)||!isColor(s.end)||s.title.length>80)throw new Error('One or more composition settings are outside the supported range.')
  const header=s.frame==='browser'?32:0,border=s.frame==='print'?8:s.frame==='browser'?1:0
  const fw=sw+2*border,fh=sh+header+2*border
  let width:number,height:number
  if(s.preset==='automatic'){
    const scale=Math.min(1,(4096-2*s.padding)/Math.max(fw,fh), (Math.sqrt((s.padding*(fw+fh))**2+fw*fh*(12_000_000-4*s.padding*s.padding))-s.padding*(fw+fh))/(fw*fh))
    width=Math.max(1,Math.floor(fw*scale))+2*s.padding;height=Math.max(1,Math.floor(fh*scale))+2*s.padding
  }else{[width,height]=sizes[s.preset]??[s.width,s.height]}
  if(!inRange(width,1,4096)||!inRange(height,1,4096)||width*height>12_000_000)throw new Error('Canvas dimensions must be 1–4,096 px per side and up to 12 megapixels.')
  if(width<=2*s.padding||height<=2*s.padding)throw new Error('Reduce padding or choose a larger canvas.')
  const scale=Math.min((width-2*s.padding)/fw,(height-2*s.padding)/fh,s.preset==='automatic'?1:Infinity)
  const w=fw*scale,h=fh*scale,x=(width-w)/2,y=(height-h)/2
  const image={x:x+border*scale,y:y+(header+border)*scale,w:sw*scale,h:sh*scale}
  return {width,height,x,y,w,h,image,scale,header:header*scale,border:border*scale,radius:Math.min(s.radius,w/2,h/2)}
}

export function paint(ctx:OffscreenCanvasRenderingContext2D, bitmap:ImageBitmap, scene:Scene, g:ReturnType<typeof geometry>, ratio:number) {
  const {width,height,x,y,w,h,image,radius,header,border,scale}=g
  ctx.scale(ratio,ratio)
  if(scene.backdrop!=='transparent'){
    if(scene.backdrop==='gradient'){
      const gradient=ctx.createLinearGradient(0,0,width,height)
      gradient.addColorStop(0,scene.color);gradient.addColorStop(1,scene.end)
      ctx.fillStyle=gradient
    }else ctx.fillStyle=scene.color
    ctx.fillRect(0,0,width,height)
  }
  const rounded=()=>{ctx.beginPath();ctx.roundRect(x,y,w,h,radius)}
  if(scene.shadow&&scene.frame!=='image'){
    ctx.save()
    ctx.shadowColor=`rgba(21,17,14,${scene.shadow*.004})`;ctx.shadowBlur=scene.shadow*.6*ratio;ctx.shadowOffsetY=scene.shadow*.24*ratio
    rounded();ctx.fillStyle='#fdfaf4';ctx.fill()
    ctx.restore()
  }
  if(scene.frame==='image'&&scene.shadow){
    // Draw the rounded screenshot on a small scratch surface and then use its alpha for the shadow.
    const scratch=new OffscreenCanvas(Math.max(1,Math.ceil(w*ratio)),Math.max(1,Math.ceil(h*ratio)))
    const imageContext=scratch.getContext('2d')
    if(!imageContext)throw new Error('Canvas rendering is not available.')
    imageContext.scale(ratio,ratio);imageContext.beginPath();imageContext.roundRect(0,0,w,h,radius);imageContext.clip()
    imageContext.drawImage(bitmap,0,0,w,h)
    ctx.save();ctx.shadowColor=`rgba(21,17,14,${scene.shadow*.004})`;ctx.shadowBlur=scene.shadow*.6*ratio;ctx.shadowOffsetY=scene.shadow*.24*ratio
    ctx.drawImage(scratch,x,y,scratch.width/ratio,scratch.height/ratio);ctx.restore()
    scratch.width=0;scratch.height=0
    return
  }
  ctx.save();rounded();ctx.clip()
  if(scene.frame!=='image'){
    ctx.fillStyle=scene.frame==='browser'?'#d9d4cc':'#fdfaf4';ctx.fillRect(x,y,w,h)
    if(header){
      ctx.fillStyle='#f5f0e8';ctx.fillRect(x+border,y+border,w-2*border,header)
      if(w>64*scale){
        for(const [i,color] of ['#b14a34','#a1712c','#4d775b'].entries()){
          ctx.fillStyle=color;ctx.beginPath();ctx.arc(x+(12+i*10)*scale,y+border+header/2,2.5*scale,0,Math.PI*2);ctx.fill()
        }
      }
      if(w>116*scale&&scene.title){
        ctx.fillStyle='#38352d';ctx.font=`${12*scale}px sans-serif`;ctx.textBaseline='middle'
        ctx.fillText(scene.title,x+48*scale,y+border+header/2,w-60*scale)
      }
    }
  }
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(bitmap,image.x,image.y,image.w,image.h)
  ctx.restore()
}
