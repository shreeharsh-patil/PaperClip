import { expect, it } from 'vitest'
import { aspect,colorNotations,fluidType,gradient,palette,parseColor,parseHex,radius,shadow,simulate,svgShape } from './core'
it('converts shorthand HEX, RGB and HSL and rejects malformed channels',()=>{
 expect(colorNotations(parseHex('#f00'))).toEqual({hex:'#ff0000',rgb:'rgb(255 0 0)',hsl:'hsl(0 100% 50%)'})
 expect(colorNotations(parseColor('rgb(0, 128, 0)','rgb')).hex).toBe('#008000')
 expect(colorNotations(parseColor('hsl(240 100% 50%)','hsl')).hex).toBe('#0000ff')
 expect(()=>parseColor('1,2,300','rgb')).toThrow()
})
it('builds five distinct contrast variants for the standard base color',()=>{
 for(const type of ['analogous','complementary','triadic','monochrome'] as const) expect(new Set(palette('#8468c1',type)).size).toBe(5)
 expect(palette('#8468c1','triadic')[0]).toBe('#8468c1')
})
it('keeps the exact base color and distinct variants at the ends of the scale',()=>{
 for(const base of ['#ffffff','#000000','#808080','#ffff00']) for(const type of ['analogous','complementary','triadic','monochrome'] as const) {
  const colors=palette(base,type)
  expect(colors).toContain(base)
  expect(new Set(colors).size,base+' '+type).toBe(5)
 }
 expect(colorNotations(parseColor('hsl(240deg 100% 50%)','hsl')).hex).toBe('#0000ff')
 expect(aspect(100000,1,1,'width').height).toBe(1)
})
it('sorts stops and supports both gradient geometries',()=>{
 const stops=[{color:'#000',position:100},{color:'#fff',position:0}]
 expect(gradient('linear',-90,stops)).toBe('linear-gradient(270deg, #ffffff 0%, #000000 100%)')
 expect(gradient('radial',0,stops)).toMatch(/^radial-gradient\(circle/)
 expect(()=>gradient('linear',20,stops.slice(0,1))).toThrow()
})
it('formats box shadow with validated opacity and geometry',()=>{
 expect(shadow(-3,5,9,-1,'#abc',25,true)).toBe('inset -3px 5px 9px -1px rgb(170 187 204 / 25%)')
 expect(()=>shadow(0,0,-1,0,'#abc',100,false)).toThrow()
})
it('applies documented deficiency matrices without altering neutrals',()=>{
 expect(simulate('#ff0000','protan')).toBe('#6d5f00')
 expect(simulate('#808080','deutan')).toBe('#808080')
 expect(simulate('#ffffff','tritan')).toBe('#ffffff')
})
it('computes a finite font-size slope and clamps endpoints',()=>{
 expect(fluidType(12,24,400,1000)).toBe('clamp(12px, calc(2vw + 4px), 24px)')
 expect(()=>fluidType(12,24,400,400)).toThrow()
})
it('serializes radius in clockwise corner order',()=>{
 expect(radius([5,10,15,20],'%')).toBe('5% 10% 15% 20%')
 expect(()=>radius([0,120,0,0],'%')).toThrow()
})
it('reduces and scales aspect ratio in both directions',()=>{
 expect(aspect(1920,1080,720,'height')).toEqual({ratio:'16:9',width:1280,height:720})
 expect(aspect(16,9,1280,'width').height).toBe(720)
 expect(()=>aspect(16,0,1,'width')).toThrow()
})
it('generates only constrained SVG attributes and stock geometry',()=>{
 expect(svgShape('star',200,'#000','#fff',3)).toContain('<polygon points=')
 expect(svgShape('circle',200,'#000','#fff',3)).toContain('<circle')
 expect(svgShape('rectangle',200,'#000','#fff',3)).toContain('<rect')
 expect(()=>svgShape('star',200,'outside the color domain','#fff',3)).toThrow()
})
