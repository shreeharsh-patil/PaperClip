import { MB,assertImageSize,openImage,stem,type Result } from '../media/engine'

export const ids=['add-caption','meme-generator','contact-sheet','profile-picture-maker','og-image-maker','code-to-image'] as const
export type Id=typeof ids[number]
export type Config={ title:string; detail:string; position:'top'|'bottom'; theme:'ink'|'paper'; circle:boolean; x:number; y:number; columns:number; labels:boolean }
export const defaults:Config={title:'',detail:'',position:'bottom',theme:'ink',circle:true,x:50,y:50,columns:3,labels:true}
export function focalSquare(w:number,h:number,x:number,y:number):[number,number,number,number] {
  assertImageSize(w,h)
  if (![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=100)) throw new Error('Focal position must be from 0 to 100.')
  const size=Math.min(w,h)
  return [Math.round((w-size)*x/100),Math.round((h-size)*y/100),size,size]
}
export function fit(w:number,h:number,bw:number,bh:number,upscale=true) {
  const scale=Math.min(bw/w,bh/h,upscale?Infinity:1)
  return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))] as const
}
export function wrap(text:string,width:number,measure:(s:string)=>number,max:number) {
  const lines:string[]=[]
  const push=(line:string)=>{if(lines.length>=max) throw new Error('Text does not fit. Try a shorter caption.');lines.push(line)}
  for(const row of text.trim().split(/\r?\n/u)){
    let line=''
    for(const word of row.trim().split(/\s+/u)){
      if(line&&measure(line+' '+word)>width){push(line);line=''}
      if(measure(word)>width) {
        let part=''
        for(const grapheme of Array.from(word)){
          if(part&&measure(part+grapheme)>width){push(part);part=''}
          part+=grapheme
        }
        line=part
      }else line+=(line?' ':'')+word
    }
    push(line)
  }
  return lines
}
export function contactLayout(count:number,columns:number,labels:boolean) {
  if(!Number.isInteger(count)||count<2||count>12) throw new Error('Choose two to twelve images.')
  if(!Number.isInteger(columns)||columns<2||columns>4) throw new Error('Choose two to four columns.')
  const gap=16, cols=Math.min(count,columns), rows=Math.ceil(count/cols), cardWidth=280, cardHeight=200+(labels?30:0)
  return {gap,cols,rows,cardWidth,cardHeight,width:gap+cols*(cardWidth+gap),height:gap+rows*(cardHeight+gap)}
}
export type Token={text:string;kind:'plain'|'comment'|'string'|'number'|'keyword'}
export function tokenize(line:string):Token[] {
  const re=/(?:\/\/|#).*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:\d+(?:\.\d+)?)\b|\b[A-Za-z_$][\w$]*\b/g
  const keywords=new Set('async await break case class const def else enum export false fn for from function if import in let new none null pass pub return self static struct throw true try undefined var void while yield'.split(' '))
  const tokens:Token[]=[]
  let pos=0
  for(const match of line.matchAll(re)) {
    const i=match.index,text=match[0]
    if(i>pos) tokens.push({text:line.slice(pos,i),kind:'plain'})
    const kind=text.startsWith('//')||text.startsWith('#')?'comment':/^[`"']/.test(text)?'string':/^\d/.test(text)?'number':keywords.has(text.toLowerCase())?'keyword':'plain'
    tokens.push({text,kind});pos=i+text.length
  }
  if(pos<line.length)tokens.push({text:line.slice(pos),kind:'plain'})
  return tokens
}
export const normalizeMemeText=(value:string)=>value.trim().toUpperCase()
export function codeLines(value:string) {
  if(!value.trim()||value.length>3500) throw new Error('Paste a code snippet up to 3,500 characters.')
  const lines=value.replace(/\r\n?/g,'\n').replace(/\t/g,'  ').trimEnd().split('\n')
  if(lines.length>32||lines.some(x=>Array.from(x).length>100)) throw new Error('Use at most 32 lines and 100 characters per line.')
  return lines
}
const palettes={ink:{bg:'#101923',paper:'#1c2935',ink:'#f3eee5',sub:'#a8bbc8',accent:'#88e1ac'},paper:{bg:'#e9e1d1',paper:'#faf6ea',ink:'#182633',sub:'#435763',accent:'#126b56'}}
const family='system-ui, sans-serif'
const font=(size:number,weight=600)=>`${weight} ${size}px ${family}`
export async function run(id:Id,files:File[],opts:Config):Promise<Result> {
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  if(!ctx) throw new Error('Canvas rendering is unavailable.')
  const colors=palettes[opts.theme]
  const size=(w:number,h:number)=>{assertImageSize(w,h);canvas.width=w;canvas.height=h;ctx.textBaseline='top';ctx.imageSmoothingQuality='high'}
  const rect=(color:string,x:number,y:number,w:number,h:number)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
  const write=(lines:string[],x:number,y:number,leading:number,color:string)=>{ctx.fillStyle=color;lines.forEach((line,i)=>ctx.fillText(line,x,y+i*leading))}
  const content=(s:string,min:number,max:number,message:string)=>{const t=s.trim();if(t.length<min||t.length>max)throw new Error(message);return t}
  const measure=(s:string)=>ctx.measureText(s).width
  if(files.length>12||files.reduce((n,f)=>n+f.size,0)>75*MB) throw new Error('Choose up to 12 images totaling at most 75 MiB.')
  const imageTool=id==='add-caption'||id==='meme-generator'||id==='profile-picture-maker'
  if(imageTool&&files.length!==1) throw new Error('Choose one PNG, JPEG or WebP image.')
  try {
    if(id==='contact-sheet'){
      const layout=contactLayout(files.length,opts.columns,opts.labels)
      const {gap,cols,cardWidth,cardHeight,width,height}=layout
      size(width,height);rect(colors.bg,0,0,width,height)
      for(const [i,file] of files.entries()) {
        const image=await openImage(file)
        try{
          const x=gap+(i%cols)*(cardWidth+gap),y=gap+Math.floor(i/cols)*(cardHeight+gap)
          rect(colors.paper,x,y,cardWidth,cardHeight)
          const [w,h]=fit(image.width,image.height,cardWidth-16,184)
          ctx.drawImage(image,x+(cardWidth-w)/2,y+(200-h)/2,w,h)
          if(opts.labels){
            ctx.font=font(13)
            const name=file.name.replace(/[\r\n]/g,' ')
            let short=Array.from(name).slice(0,80).join('')
            while(short&&measure(short+'…')>cardWidth-20) short=Array.from(short).slice(0,-1).join('')
            write([short===name?short:short+'…'],x+10,y+205,16,colors.ink)
          }
        }finally{image.close()}
      }
    }else if(imageTool){
      const image=await openImage(files[0])
      try {
        if(id==='profile-picture-maker'){
          const src=focalSquare(image.width,image.height,opts.x,opts.y)
          size(512,512)
          if(opts.circle){ctx.beginPath();ctx.arc(256,256,256,0,Math.PI*2);ctx.clip()}
          ctx.drawImage(image,...src,0,0,512,512)
        }else if(id==='add-caption'){
          const text=content(opts.title,1,350,'Enter a caption up to 350 characters.')
          const [w,h]=fit(image.width,image.height,1800,1800,false),width=Math.max(320,w)
          const pad=Math.round(width*.065),type=Math.min(48,Math.round(width*.052)),leading=Math.ceil(type*1.34)
          ctx.font=font(type);const lines=wrap(text,width-pad*2,measure,8),band=pad*2+leading*lines.length
          size(width,h+band);rect(colors.paper,0,0,width,h+band)
          const top=opts.position==='top'
          ctx.drawImage(image,(width-w)/2,top?band:0,w,h)
          ctx.font=font(type);write(lines,pad,(top?0:h)+pad,leading,colors.ink)
        }else{
          const top=content(opts.title,0,120,'Top line must not exceed 120 characters.'),bottom=content(opts.detail,0,120,'Bottom line must not exceed 120 characters.')
          if(!top&&!bottom)throw new Error('Enter top or bottom text.')
          const [w,h]=fit(image.width,image.height,1800,1800,false)
          const type=Math.round(Math.min(w,h)*.105),pad=Math.round(Math.min(w,h)*.045),leading=Math.ceil(type*1.2)
          if(type<9) throw new Error('Choose an image at least 82 pixels across its shortest side.')
          size(w,h);ctx.drawImage(image,0,0,w,h);ctx.font=font(type,900);ctx.textAlign='center';ctx.lineJoin='round';ctx.lineWidth=type*.10;ctx.strokeStyle='#000';ctx.fillStyle='#fff'
          const topLines=top?wrap(normalizeMemeText(top),w-2*pad,measure,4):[],bottomLines=bottom?wrap(normalizeMemeText(bottom),w-2*pad,measure,4):[]
          if((topLines.length+bottomLines.length)*leading+2*pad>h)throw new Error('Use less text on this image.')
          for(const [lines,y] of [[topLines,pad],[bottomLines,h-pad-bottomLines.length*leading]] as const) lines.forEach((line,i)=>{ctx.strokeText(line,w/2,y+i*leading);ctx.fillText(line,w/2,y+i*leading)})
        }
      }finally{image.close()}
    }else if(id==='og-image-maker'){
      const title=content(opts.title,1,150,'Enter a headline up to 150 characters.'),subtitle=content(opts.detail,0,140,'The subtitle must not exceed 140 characters.')
      size(1200,630)
      rect(colors.bg,0,0,1200,630);rect(colors.paper,52,52,1096,526);rect(colors.accent,105,109,64,7)
      ctx.font=font(66,800);write(wrap(title,980,measure,3),105,170,76,colors.ink)
      if(subtitle){ctx.font=font(30,500);write(wrap(subtitle,980,measure,2),105,452,40,colors.sub)}
    }else{
      const lines=codeLines(opts.title), name=content(opts.detail,0,60,'The snippet title must not exceed 60 characters.')
      const codefont='20px ui-monospace, monospace'
      ctx.font=codefont
      const width=Math.max(530,Math.ceil(Math.max(...lines.map(measure))+136))
      if(width>1550) throw new Error('Some code lines are too wide for the card.')
      size(width,112+30*lines.length);rect(colors.bg,0,0,width,112+30*lines.length);rect(colors.paper,16,16,width-32,80+30*lines.length)
      ctx.font=font(18,720);write([name||'Code snippet'],42,39,24,colors.ink)
      const tint={plain:colors.ink,comment:colors.sub,keyword:opts.theme==='ink'?'#9fc6ff':'#254e90',string:colors.accent,number:opts.theme==='ink'?'#f7ba87':'#954817'}
      for(const [i,line] of lines.entries()){
        const y=79+i*30
        ctx.font=codefont;write([String(i+1)],42,y,30,colors.sub)
        let x=90
        for(const token of tokenize(line)){write([token.text],x,y,30,tint[token.kind]);x+=measure(token.text)}
      }
    }
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(result=>result?resolve(result):reject(new Error('PNG export failed.')),'image/png'))
    return {name:`${imageTool?stem(files[0].name)+'-':''}${id}.png`,blob}
  }finally{canvas.width=0;canvas.height=0}
}
