import {describe,expect,it} from 'vitest'
import {geometry,initial} from './scene'
describe('screenshot composition geometry',()=>{
  it('adds browser chrome outside the screenshot while preserving original pixels',()=>{
    expect(geometry(320,180,initial)).toMatchObject({width:418,height:310,header:32,image:{x:49,y:81,w:320,h:180},scale:1})
  })
  it('fits and centers a wide image without clipping in a square',()=>{
    const g=geometry(320,160,{...initial,preset:'square',frame:'image',padding:40})
    expect(g).toMatchObject({width:1080,height:1080,image:{x:40,y:290,w:1000,h:500}})
  })
  it('fits an automatic large composition inside both export limits',()=>{
    const g=geometry(4000,3000,{...initial,padding:240})
    expect(g.width*g.height).toBeLessThanOrEqual(12_000_000)
    expect(Math.max(g.width,g.height)).toBeLessThanOrEqual(4096)
    expect(g.scale).toBeLessThan(1)
    expect(geometry(8192,1,{...initial,frame:'image',padding:0}).height).toBe(1)
  })
  it('clamps rounding to crop-safe geometry and rejects impossible cases',()=>{
    expect(geometry(1,1,{...initial,preset:'automatic',frame:'image',radius:64}).radius).toBe(.5)
    expect(()=>geometry(1,1,{...initial,preset:'custom',width:10,height:10})).toThrow('Reduce padding')
    expect(()=>geometry(1,1,{...initial,preset:'custom',width:4096,height:4096})).toThrow('12 megapixels')
    expect(()=>geometry(6000,6000,initial)).toThrow('12 megapixels')
    expect(()=>geometry(8,8,{...initial,padding:241})).toThrow('outside')
    expect(()=>geometry(8,8,{...initial,color:'url(test.png)'})).toThrow('outside')
  })
})
