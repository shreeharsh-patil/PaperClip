export const maxTextSize = 2 * 1024 * 1024
export function suffix(name:string) { return name.toLowerCase().match(/\.([a-z\d]+)$/)?.[1] ?? '' }
export async function readText(file:File) {
  if(file.size > maxTextSize) throw new Error('This tool accepts text files up to 2 MiB.')
  const area=await file.arrayBuffer()
  return new TextDecoder('utf-8',{fatal:true}).decode(area)
}
export async function identify(file:File) {
  const signature = new Uint8Array(await file.slice(0,16).arrayBuffer())
  const at = (n:number,len:number)=>String.fromCharCode(...signature.slice(n,n+len))
  let type = ''
  if(at(0,5)==='%PDF-') type='pdf'
  else if(signature[0]===137&&at(1,3)==='PNG') type='png'
  else if(signature[0]===255&&signature[1]===216&&signature[2]===255) type='jpg'
  else if(at(0,4)==='GIF8') type='gif'
  else if(at(0,4)==='RIFF'&&at(8,4)==='WEBP') type='webp'
  else if(at(0,4)==='RIFF'&&at(8,4)==='WAVE') type='wav'
  else if(at(0,3)==='ID3') type='mp3'
  else if(at(4,4)==='ftyp') type='isobmff'
  else if(at(0,2)==='PK'&&[3,5,7].includes(signature[2])&&signature[3]===signature[2]+1) type='zip'
  else if(at(0,4)==='wOFF'||at(0,4)==='wOF2') type='woff'
  else if(at(0,4)==='OTTO') type='otf'
  return {extension:suffix(file.name), declaredType:file.type||'Not declared', signature:type||null}
}
export function downloadText(content:string, filename:string) {
  const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=> URL.revokeObjectURL(url),3000)
}
