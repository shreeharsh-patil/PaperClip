import { expect,it } from 'vitest'
import { filter,fit,gaussianBlur,metadata } from './engine'
const rgba=(...xs:number[])=>new Uint8ClampedArray(xs)
it('fits a landscape, portrait, and tiny image without upscaling',()=>{
  expect(fit(800,400,300,250)).toEqual([300,150])
  expect(fit(400,800,300,250)).toEqual([125,250])
  expect(fit(2,1,300,250)).toEqual([2,1])
  expect(()=>fit(800,400,0,100)).toThrow()
})
it('grayscales red using its luma and maintains alpha',()=>{
  expect([...filter(rgba(255,0,0,128),1,1,'grayscale-image',100)]).toEqual([54,54,54,128])
  expect([...filter(rgba(255,0,0,128),1,1,'grayscale-image',0)]).toEqual([255,0,0,128])
})
it('blurs an opaque contrast boundary',()=>{
  expect([...filter(rgba(0,0,0,255,200,200,200,255),2,1,'blur-image',100)]).toEqual([50,50,50,255,150,150,150,255])
})
it('blurs alpha without retaining color from a fully transparent pixel',()=>{
  expect([...filter(rgba(255,0,0,255,0,0,255,0),2,1,'blur-image',100)]).toEqual([255,0,0,191,255,0,0,64])
})
it('sharpens real contrast while preserving opacity and constant tones',()=>{
  expect([...filter(rgba(40,40,40,255,200,200,200,255),2,1,'sharpen-image',100)]).toEqual([0,0,0,255,240,240,240,255])
  expect([...filter(rgba(80,80,80,255),1,1,'sharpen-image',100)]).toEqual([80,80,80,255])
})
it('rejects invalid intensity and image buffer problems',()=>{
  expect(()=>filter(rgba(0,0,0,255),2,1,'blur-image',100)).toThrow()
  expect(()=>filter(rgba(0,0,0,255),1,1,'blur-image',-1)).toThrow()
})
it('recognizes EXIF and comments by bounds-checked JPEG marker scan',()=>{
  expect(metadata(new Uint8Array([255,216,255,225,0,8,69,120,105,102,0,0,255,254,0,3,100,255,217])))
    .toEqual({format:'JPEG',blocks:['EXIF','Comment']})
  expect(metadata(new Uint8Array([255,216,255,225,0,40,69,120,105,102,0,0]))).toEqual({format:'JPEG',blocks:[]})
})

it('spreads blur across the chosen radius, preserving flat color and total energy',()=>{
  const w=41, line=new Uint8ClampedArray(w*w*4)
  for(let i=0;i<line.length;i+=4) line.set([0,0,0,255],i)
  for(let y=0;y<w;y++) for(let x=0;x<=20;x++) line.set([255,255,255,255],(y*w+x)*4)
  const out=gaussianBlur(line,w,w,5), row=(x:number)=>out[(20*w+x)*4]
  expect(row(0)).toBe(255);expect(row(40)).toBe(0)
  // One sigma from the boundary at 20.5, a Gaussian step is at about 16% and 84%.
  expect(Math.abs(row(25)-255*.184)).toBeLessThan(8);expect(Math.abs(row(16)-255*.816)).toBeLessThan(8)
  expect([...gaussianBlur(rgba(9,8,7,255,0,0,255,0),2,1,3)].slice(0,3)).toEqual([9,8,7])
  expect([...gaussianBlur(rgba(9,8,7,255),1,1,0)]).toEqual([9,8,7,255])
  expect(()=>gaussianBlur(line,w,w,NaN)).toThrow()
})
