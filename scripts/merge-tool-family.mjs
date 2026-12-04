import {readFile,writeFile} from 'node:fs/promises'
const groups=['pdf-reader','image-batch','text-batch','design-batch','math-batch','audio-batch','developer-batch','data-conversion-batch','social-batch','more-utilities','security-batch']
const selected=process.argv.slice(2)
if(!selected.length || selected.some(g=>!groups.includes(g)))throw new Error('Choose one or more registered tool families.')
const root='apps/web/src';const registry=JSON.parse(await readFile(root+'/tools.json','utf8'))
const next=registry.filter(t=>!selected.includes(t.engine)), ids=new Set(next.map(t=>t.id))
for(const engine of selected){
 const inputs=JSON.parse(await readFile(root+'/tools/'+engine+'/tools.json','utf8'))
 if(!Array.isArray(inputs))throw new Error('Manifest must be an array: '+engine)
 for(const tool of inputs){
   const category=tool.category==='Image'?'Images':tool.category
   if(!/^[a-z\d]+(?:-[a-z\d]+)*$/.test(tool.id)||ids.has(tool.id)||!tool.name||!category||!tool.desc||!Array.isArray(tool.formats))throw new Error('Invalid or duplicate tool: '+JSON.stringify(tool))
   const {id,name,desc,reference,featured}=tool;const formats=tool.formats.includes('jpeg')?Array.from(new Set([...tool.formats,'jpg'])):tool.formats
   next.push({id,name,category,desc,engine,formats,...(reference?{reference}:{}),...(featured?{featured:true}:{})});ids.add(id)
 }
}
await writeFile(root+'/tools.json',JSON.stringify(next,null,2)+'\n')
console.log(next.length+' active tool routes.')
