import {describe,expect,it} from 'vitest'
import {hexRgb,removeConnected,rgbHex,rotationBounds,sampleCorner} from './raster-core'

const white=[255,255,255,255], red=[220,20,20,255], clear=[0,0,0,0]
describe('raster workbench',()=>{
  it('computes exact quarter turns without padded pixels',()=>{
    expect(rotationBounds(2,3,90)).toEqual({w:3,h:2,cosine:0,sine:1})
    expect(rotationBounds(3,1,180)).toEqual({w:3,h:1,cosine:-1,sine:0})
  })
  it('expands arbitrary-angle output and rejects over-budget canvases and invalid angles',()=>{
    expect(rotationBounds(100,60,45)).toMatchObject({w:114,h:114})
    expect(()=>rotationBounds(8192,500,45)).toThrow(/megapixels/)
    expect(()=>rotationBounds(30,70,180.1)).toThrow(/angle/)
  })
  it('removes only edge-connected matching pixels and preserves a same-colored area enclosed by the image',()=>{
    const pixels=new Uint8ClampedArray(Array.from({length:25},(_,i)=>{
      const x=i%5,y=Math.floor(i/5)
      return x===0||y===0||x===4||y===4||(x===2&&y===2)?white:red
    }).flat())
    expect(removeConnected(pixels,5,5,[255,255,255],0)).toBe(16)
    expect(Array.from(pixels.slice(0,4))).toEqual(clear)
    expect(Array.from(pixels.slice(48,52))).toEqual(white)
  })
  it('understands near-solid backgrounds and crosses existing transparent edges',()=>{
    const pixels=new Uint8ClampedArray([...clear,...red,...clear,...clear,249,250,255,128,...red,...white,...red,...red])
    expect(removeConnected(pixels,3,3,[255,255,255],3)).toBe(2)
    expect(Array.from(pixels.slice(16,20))).toEqual(clear)
    expect(Array.from(pixels.slice(20,24))).toEqual(red)
  })
  it('skips transparent corners in favor of the first visible corner',()=>{
    const pixels=new Uint8ClampedArray([...clear,...red,...white,...red])
    expect(sampleCorner(pixels,2,2)).toEqual([220,20,20])
    expect(()=>sampleCorner(new Uint8ClampedArray(4),1,1)).toThrow(/transparent/)
    expect(rgbHex(hexRgb('#abcdEF'))).toBe('#abcdef')
    expect(()=>hexRgb('#xyz')).toThrow(/color/)
  })
})
