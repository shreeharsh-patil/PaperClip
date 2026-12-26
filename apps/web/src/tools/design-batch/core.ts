export type RGB = readonly [number, number, number]
export type HSL = readonly [number, number, number]
export type Harmony = 'analogous' | 'complementary' | 'triadic' | 'monochrome'
export type Deficiency = 'protan' | 'deutan' | 'tritan'
export type Shape = 'rectangle' | 'circle' | 'star'
const bound = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
const wrap = (x: number) => ((x % 360) + 360) % 360
const r2 = (x: number) => Number(x.toFixed(2))
const finite = (x: number) => { if (!Number.isFinite(x)) throw Error('Enter finite numbers.'); return x }
const range = (x: number, min: number, max: number) => {
  if (finite(x) < min || x > max) throw Error(`Enter a value from ${min} to ${max}.`)
  return x
}
export function parseHex(text: string): RGB {
  let s = text.trim().replace(/^#/, '')
  if (!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(s)) throw Error('Use a 3- or 6-digit hex color.')
  if (s.length === 3) s = Array.from(s, ch => ch.repeat(2)).join('')
  return [0, 2, 4].map(i => Number.parseInt(s.slice(i,i+2), 16)) as unknown as RGB
}
export function hex(channels: RGB) {
  return '#' + channels.map(x => Math.round(range(x,0,255)).toString(16).padStart(2,'0')).join('')
}
export function hslToRgb([rawH, rawS, rawL]: HSL): RGB {
  const h = wrap(finite(rawH)) / 30
  const s = range(rawS,0,100) / 100
  const l = range(rawL,0,100) / 100
  const a = s * Math.min(l, 1-l)
  const f = (n: number) => {
    const k = (n + h) % 12
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255
  }
  return [f(0),f(8),f(4)]
}
export function rgbToHsl([red,green,blue]: RGB): HSL {
  const r = range(red,0,255)/255, g = range(green,0,255)/255, b = range(blue,0,255)/255
  const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min
  const l = (max+min)/2
  if (d === 0) return [0,0,l*100]
  const h = max === r ? (g-b)/d : max === g ? (b-r)/d+2 : (r-g)/d+4
  return [wrap(h*60),d/(1-Math.abs(2*l-1))*100,l*100]
}
export function parseColor(text: string, mode: 'hex' | 'rgb' | 'hsl'): RGB {
  if (mode === 'hex') return parseHex(text)
  const expression = text.trim().replace(/^(?:rgb|hsl)\(([^()]*)\)$/i, '$1')
  const parts = expression.trim().replace(/^(-?[\d.]+)deg\b/i, mode === 'hsl' ? '$1' : '$&').split(/(?:\s*,\s*|\s+)/)
  if (parts.length !== 3 || parts.some((v, i) => !(mode === 'hsl' && i > 0 ? /^-?(?:\d+(?:\.\d*)?|\.\d+)%?$/ : /^-?(?:\d+(?:\.\d*)?|\.\d+)$/).test(v))) throw Error('Enter three numeric channels.')
  const values = parts.map(v => Number(v.replace(/%$/, ''))) as unknown as RGB
  return mode === 'rgb' ? values.map(x => range(x,0,255)) as unknown as RGB : hslToRgb(values)
}
export function colorNotations(rgb: RGB) {
  const [h,s,l] = rgbToHsl(rgb).map(r2)
  return { hex: hex(rgb), rgb: `rgb(${rgb.map(x=>Math.round(x)).join(' ')})`, hsl: `hsl(${h} ${s}% ${l}%)` }
}
export function palette(base: string, harmony: Harmony) {
  const [h,s,l] = rgbToHsl(parseHex(base))
  const recipe: readonly [number, number][] = {
    analogous: [[-48,10],[-24,4],[0,0],[24,-4],[48,-10]],
    complementary: [[0,19],[0,0],[0,-17],[180,6],[180,-12]],
    triadic: [[0,0],[120,8],[120,-10],[240,8],[240,-10]],
    monochrome: [[0,32],[0,16],[0,0],[0,-16],[0,-32]],
  }[harmony] as [number, number][]
  const colors: string[] = []
  for (const [hue,light] of recipe) {
    // The unshifted entry is the base color itself, even for pure black or white.
    if (!hue && !light) { colors.push(hex(parseHex(base))); continue }
    // Near black or white a shift can run off the scale; reflect it so variants stay distinct.
    const target = l+light
    let shifted = bound(target > 98 ? l-light : target < 2 ? l-light : target,2,98)
    let color = hex(hslToRgb([h+hue,s,shifted]))
    for (let i=0; i<12 && (colors.includes(color) || color===hex(parseHex(base))); i++) { shifted = shifted > 50 ? shifted-7 : shifted+7; color = hex(hslToRgb([h+hue,s,shifted])) }
    colors.push(color)
  }
  return colors
}
const linear = (x: number) => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4
const encode = (x: number) => 255*(x <= .0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055)
// Machado, Oliveira & Fernandes, IEEE TVCG 2009, full-severity linear-sRGB matrices.
const matrices: Record<Deficiency, readonly RGB[]> = {
  protan: [[.152286,1.052583,-.204868],[.114503,.786281,.099216],[-.003882,-.048116,1.051998]],
  deutan: [[.367322,.860646,-.227968],[.280085,.672501,.047413],[-.011820,.042940,.968881]],
  tritan: [[1.255528,-.076749,-.178779],[-.078411,.930809,.147602],[.004733,.691367,.303900]],
}
export function simulate(color: string, type: Deficiency) {
  const [r,g,b] = parseHex(color).map(c => linear(c/255))
  return hex(matrices[type].map(([x,y,z])=>bound(encode(bound(r*x+g*y+b*z,0,1)),0,255)) as unknown as RGB)
}
export function gradient(mode: 'linear' | 'radial', angle: number, stops: readonly {color:string; position:number}[]) {
  if (stops.length < 2 || stops.length > 6) throw Error('Choose two to six color stops.')
  const entries = stops.map(({color,position}) => ({color:hex(parseHex(color)),position:range(position,0,100)})).sort((a,b)=>a.position-b.position)
  const direction = mode === 'linear' ? `${r2(wrap(finite(angle)))}deg` : 'circle'
  return `${mode}-gradient(${direction}, ${entries.map(c=>`${c.color} ${c.position}%`).join(', ')})`
}
export function shadow(x:number,y:number,blur:number,spread:number,color:string,opacity:number,inset:boolean) {
  const [r,g,b] = parseHex(color)
  return `${inset ? 'inset ' : ''}${range(x,-200,200)}px ${range(y,-200,200)}px ${range(blur,0,200)}px ${range(spread,-100,100)}px rgb(${r} ${g} ${b} / ${range(opacity,0,100)}%)`
}
export function fluidType(min:number,max:number,minWidth:number,maxWidth:number) {
  range(min,1,250); range(max,min,250); range(minWidth,100,4000); range(maxWidth,minWidth+1,6000)
  const slope = (max-min)/(maxWidth-minWidth)
  const base = Number((min-slope*minWidth).toFixed(4))
  return `clamp(${min}px, calc(${Number((100*slope).toFixed(4))}vw ${base < 0 ? '-' : '+'} ${Math.abs(base)}px), ${max}px)`
}
export function radius(values: readonly [number,number,number,number], unit:'px'|'%') {
  return values.map(v=>`${range(v,0,unit === '%' ? 100 : 400)}${unit}`).join(' ')
}
export function aspect(width:number,height:number,fixed:number,axis:'width'|'height') {
  for (const n of [width,height,fixed]) if (!Number.isInteger(range(n,1,100000))) throw Error('Use whole positive pixels.')
  let a=width,b=height
  while (b) [a,b]=[b,a%b]
  return { ratio:`${width/a}:${height/a}`, width:axis==='width' ? fixed : Math.max(1,Math.round(fixed*width/height)),height:axis==='height' ? fixed : Math.max(1,Math.round(fixed*height/width)) }
}
export function svgShape(shape:Shape,size:number,fill:string,stroke:string,strokeWidth:number) {
  const side=range(size,16,2048), f=hex(parseHex(fill)), s=hex(parseHex(stroke)), sw=range(strokeWidth,0,48)
  const shapeMarkup = shape === 'circle' ? '<circle cx="50" cy="50" r="40"/>' :
    shape === 'rectangle' ? '<rect x="10" y="22" width="80" height="56" rx="9"/>' :
    '<polygon points="'+Array.from({length:10},(_,i)=>{
      const angle = (-90+i*36)*Math.PI/180, r=i%2 ? 18 : 39
      return `${r2(50+r*Math.cos(angle))},${r2(50+r*Math.sin(angle))}`
    }).join(' ')+'"/>'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="-20 -20 140 140"><g fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round">${shapeMarkup}</g></svg>`
}
