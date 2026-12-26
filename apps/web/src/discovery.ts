export type Discoverable={id:string;name:string;category:string;categories?:string[];desc:string;formats:string[];featured?:boolean}
const normalize=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const aliases:Record<string,string>={
 'merge-pdf':'join combine concatenate portable document without registration',
 'split-pdf':'separate divide pages',
 'pdf-compress':'compress pdf 100 kb shrink reduce size',
 'pdf-viewer':'read open preview document',
 'pdf-to-images':'raster export jpeg jpg png',
 'images-to-pdf':'photos picture pictures screenshot jpg jpeg png webp convert combine scan without uploading',
 'pdf-page-numbers':'paginate pagination footer roman bates',
 'pdf-studio':'organize editor page layout duplicate delete stamp watermark',
 'pdf-to-word':'docx microsoft word export convert',
 'pdf-to-excel':'xlsx csv spreadsheet table export convert',
 'excel-to-pdf':'xlsx csv spreadsheet table convert',
 'pdf-to-powerpoint':'pptx slides deck presentation convert',
 'resize-image':'photo picture resolution dimensions exam form passport',
 'compress-image':'photo optimize reduce image size 100 kb',
 'remove-metadata':'exif strip privacy camera location remove image metadata',
 'rich-text-editor':'word processing writing document formatted wysiwyg',
 'document-viewer':'read open render prose text file',
 'csv-studio':'spreadsheet table rows columns tabular dataset',
 'json-studio':'structured data tree format validate prettify',
 'zip-extract':'unzip uncompress archives',
 'word-counter':'words letters length reading count',
 'cgpa-calculator':'cgpa percentage semester grades college free',
 'gpa-calculator':'gpa grades credits college university',
}
type Entry<T>={tool:T;name:string;id:string;category:string;extra:string;words:string[]}
export function makeIndex<T extends Discoverable>(catalog:readonly T[]):Entry<T>[]{
 return catalog.map(tool=>{
   const name=normalize(tool.name),id=normalize(tool.id),category=normalize([tool.category,...(tool.categories??[])].join(' '))
   const extra=normalize([tool.desc,tool.formats.join(' '),aliases[tool.id]??''].join(' '))
   return {tool,name,id,category,extra,words:[...new Set([name,id].join(' ').split(' '))]}
 })
}
function closeTo(a:string,b:string){
 if(a.length<3||Math.abs(a.length-b.length)>1)return false
 if(a.length===3&&b.length!==3)return false
 if(a.length===b.length){
  const diff=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])diff.push(i)
  return (a.length>3&&diff.length<=1)||diff.length===2&&diff[1]===diff[0]+1&&a[diff[0]]===b[diff[1]]&&a[diff[1]]===b[diff[0]]
 }
 if(a.length>b.length)[a,b]=[b,a]
 let i=0;while(i<a.length&&a[i]===b[i])i++
 return a.slice(i)===b.slice(i+1)
}
export function rank<T extends Discoverable>(index:readonly Entry<T>[],text:string,category?:string):T[]{
 const phrase=normalize(text)
 return index.flatMap(x=>{
   if(category&&x.tool.category!==category&&!(x.tool.categories?.includes(category)))return []
   if(!phrase)return [{tool:x.tool,score:x.tool.featured?1:0}]
   let score=x.name===phrase?240:x.id===phrase?210:x.name.startsWith(phrase)?45:0
   for(const word of phrase.split(' ').slice(0,14)){
     if(x.words.includes(word))score+=30
     else if(x.words.some(p=>p.startsWith(word)))score+=23
     else if(x.category.includes(word))score+=13
     else if(x.extra.includes(word))score+=10
     else if(x.words.some(p=>closeTo(word,p)))score+=6
     else return []
   }
   return [{tool:x.tool,score}]
 }).sort((a,b)=>b.score-a.score).map(i=>i.tool)
}
const recommendations:Record<string,string[]>={
 pdf:['pdf-viewer','split-pdf','pdf-studio','pdf-page-numbers','pdf-to-images','pdf-to-text'],
 jpg:['resize-image','compress-image','convert-image','crop-image','images-to-pdf'],
 png:['resize-image','compress-image','convert-image','crop-image','images-to-pdf'],
 webp:['resize-image','convert-image','compress-image','crop-image','images-to-pdf'],
 csv:['csv-studio','csv-to-tsv'],tsv:['tsv-to-csv','csv-studio'],json:['json-studio','json-formatter'],
 zip:['zip-inspect','zip-extract'],
 md:['markdown-editor','document-viewer','word-counter'],markdown:['markdown-editor','document-viewer'],
 html:['document-viewer','rich-text-editor','html-formatter'],htm:['document-viewer','rich-text-editor'],
 txt:['word-counter','text-cleaner','document-viewer'],
 wav:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
 mp3:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
 m4a:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
 aac:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
 ogg:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
 opus:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
 flac:['audio-inspector','audio-trimmer','audio-volume','reverse-audio'],
}
export function recommend<T extends Discoverable>(catalog:readonly T[],files:readonly {signature:string|null;extension:string}[]):T[]{
 if(!files.length)return []
 const kind=files[0].signature||files[0].extension
 const ids=files.length>1&&kind==='pdf'?['merge-pdf','pdf-studio','pdf-viewer','split-pdf']:recommendations[kind]??[]
 return catalog.filter(t=>t.formats.some(x=>x!=='*')&&files.every(f=>t.formats.includes(f.signature||f.extension)||(f.signature==='jpg'&&t.formats.includes('jpeg'))))
  .sort((a,b)=>(ids.indexOf(a.id)<0?999:ids.indexOf(a.id))-(ids.indexOf(b.id)<0?999:ids.indexOf(b.id)))
}
