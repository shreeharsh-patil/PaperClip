export type RasterMode = 'rotate' | 'cutout'
export type RasterSettings = {mode:RasterMode; angle:number; horizontal:boolean; vertical:boolean; tolerance:number; color:string}
export type RasterResult = {blob:Blob; width:number; height:number; removed?:number; sampled?:string}
export const PIXELS = {rotate: 12_000_000, cutout: 6_000_000}
export type RGB = readonly [number,number,number]

export function boundedRaster(w:number,h:number,mode:RasterMode) {
  if (!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w>8192||h>8192||w*h>PIXELS[mode]) {
    throw new Error('Image must fit within 8,192 pixels per side and '+PIXELS[mode]/1_000_000+' megapixels.')
  }
}
export function rotationBounds(width:number,height:number,angle:number) {
  boundedRaster(width,height,'rotate')
  if (!Number.isFinite(angle) || angle < -180 || angle > 180) throw new Error('Enter an angle between −180° and 180°.')
  const radians=angle*Math.PI/180
  // Use exact values for quarter turns, rather than rounding floating-point
  // noise up into a spurious extra transparent column or row.
  const exact=angle%90===0
  const cosine=exact?Math.round(Math.cos(radians))||0:Math.cos(radians)
  const sine=exact?Math.round(Math.sin(radians))||0:Math.sin(radians)
  const w=Math.ceil(width*Math.abs(cosine)+height*Math.abs(sine))
  const h=Math.ceil(width*Math.abs(sine)+height*Math.abs(cosine))
  boundedRaster(w,h,'rotate')
  return {w,h,cosine,sine}
}
export function sampleCorner(pixels:Uint8ClampedArray,w:number,h:number):RGB {
  for(const index of [0,w-1,(h-1)*w,w*h-1]){
    const p=index*4
    if(pixels[p+3]>=128)return [pixels[p],pixels[p+1],pixels[p+2]]
  }
  throw new Error('Corners are already transparent. Choose a specific background color to continue.')
}
export function hexRgb(color:string):RGB {
  if (!/^#[a-f\d]{6}$/i.test(color)) throw new Error('Choose a six-digit background color.')
  return [1,3,5].map(index=>parseInt(color.slice(index,index+2),16)) as unknown as RGB
}
export function rgbHex(color:RGB) {return '#'+color.map(value=>value.toString(16).padStart(2,'0')).join('')}
export function removeConnected(pixels:Uint8ClampedArray,w:number,h:number,rgb:RGB,tolerance:number) {
  boundedRaster(w,h,'cutout')
  if(pixels.length!==w*h*4||!Number.isFinite(tolerance)||tolerance<0||tolerance>100)throw new Error('Invalid pixel buffer or tolerance.')
  const visited=new Uint8Array(w*h),queue=new Uint32Array(w*h)
  // The tolerance is a share of the maximum distance in sRGB channel space.
  const threshold=tolerance/100*255*Math.sqrt(3),limit=threshold*threshold
  let end=0,start=0,removed=0
  const enter=(index:number)=>{
    if(visited[index])return
    visited[index]=1
    const p=index*4
    if(pixels[p+3]&&((pixels[p]-rgb[0])**2+(pixels[p+1]-rgb[1])**2+(pixels[p+2]-rgb[2])**2)>limit)return
    if(pixels[p+3]){
      pixels[p]=0; pixels[p+1]=0; pixels[p+2]=0; pixels[p+3]=0
      removed++
    }
    queue[end++]=index
  }
  for(let x=0;x<w;x++){enter(x);enter((h-1)*w+x)}
  for(let y=1;y<h-1;y++){enter(y*w);enter(y*w+w-1)}
  while(start<end){
    const i=queue[start++],x=i%w
    if(x>0)enter(i-1)
    if(x<w-1)enter(i+1)
    if(i>=w)enter(i-w)
    if(i<(h-1)*w)enter(i+w)
  }
  return removed
}
