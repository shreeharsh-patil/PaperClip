export const maxPdfBytes = 48 * 1024 * 1024
export const maxPdfPages = 500
export const maxRasterPixels = 12_000_000
export function rasterDimensions(width:number,height:number,scale:number) {
  if(![width,height,scale].every(n=>Number.isFinite(n)&&n>0))throw new Error('This document contains an invalid page size.')
  const w=Math.ceil(width*scale),h=Math.ceil(height*scale)
  if(w>8192||h>8192||w*h>maxRasterPixels)throw new Error('That scale exceeds the safe image size. Use a smaller scale.')
  return {w,h}
}
export function selectedPages(s:string,count:number,limit:number){
  if(!Number.isInteger(count)||count<1||count>maxPdfPages||s.length>1500)throw new Error('The requested page selection is not supported.')
  if(!s.trim()){
    if(count>limit)throw new Error(`Select up to ${limit} pages per export.`)
    return Array.from({length:count},(_,i)=>i+1)
  }
  const result=new Set<number>()
  for(const part of s.split(',')){
    const fields=part.match(/^\s*([1-9]\d{0,3})(?:\s*-\s*([1-9]\d{0,3}))?\s*$/)
    if(!fields)throw new Error('Enter page numbers and ranges, such as 1, 3–5, using a hyphen.'.replace('3–5','3-5'))
    const a=Number(fields[1]),b=Number(fields[2]??a)
    if(a>b||b>count)throw new Error(`Choose pages within 1–${count} in ascending ranges.`)
    for(let page=a;page<=b;page++){result.add(page);if(result.size>limit)throw new Error(`Select up to ${limit} pages per export.`)}
  }
  return [...result]
}
export function joinText(items:ReadonlyArray<unknown>){
  // PDF.js reports the gaps between words as items of their own, so adding
  // spaces here would split words that change font or kerning part-way.
  return items.map(item=>item&&typeof item==='object'&&'str' in item&&typeof item.str==='string'?item.str+('hasEOL' in item&&item.hasEOL?'\n':''):'').join('').replace(/ +\n/g,'\n').trim()
}
export function fileStem(name:string){return name.replace(/\.pdf$/i,'').replace(/[^\p{L}\p{N}\p{M}._-]+/gu,'-').replace(/^[.-]+/,'').slice(0,60)||'paperclip'}
