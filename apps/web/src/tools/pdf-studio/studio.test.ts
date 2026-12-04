import { expect,it } from 'vitest'
import { PDFArray,PDFDocument,degrees } from 'pdf-lib'
import { angle,dimensions,exportStudio,fontFor,move,readSource,stampLayout,toPdf,validateStamp,type Entry,type Stamp } from './studio'

it('maps each visual orientation into the cropped PDF coordinates',()=>{
  const box={x:11,y:15,width:200,height:300}
  expect(toPdf(box,0,25,30)).toEqual({x:36,y:285})
  expect(toPdf(box,90,25,30)).toEqual({x:41,y:40})
  expect(toPdf(box,180,25,30)).toEqual({x:186,y:45})
  expect(toPdf(box,270,25,30)).toEqual({x:181,y:290})
  expect(dimensions(box,270)).toEqual([300,200])
  expect(stampLayout(box,0,'bottom-right',10,55)).toMatchObject({left:133,baseline:288,x:144,y:27})
  expect(angle(-90)).toBe(270)
  expect(()=>angle(45)).toThrow()
})
it('moves pages without mutating original order or crossing endpoints',()=>{
  const ordered=['one','two','three']
  expect(move(ordered,1,-1)).toEqual(['two','one','three'])
  expect(move(ordered,2,1)).toBe(ordered)
  expect(ordered).toEqual(['one','two','three'])
})
it('reports malformed input and invalid mark text',async()=>{
  await expect(readSource(new File(['neither PDF nor HTML'],'bad.pdf'),1)).rejects.toThrow('valid PDF')
  await expect(readSource(new File(['%PDF-1.7 truncated'],'bad.pdf'),1)).rejects.toThrow('damaged PDFs')
  const stamp:Stamp={text:'',position:'center',kind:'watermark'}
  const font=await fontFor(stamp)
  expect(validateStamp('  Draft  ',font)).toBe('Draft')
  expect(()=>validateStamp('car\nriage',font)).toThrow()
  expect(()=>validateStamp('🚀',font)).toThrow('emoji')
})
it('exports selected duplicates and rotation independently without changing either source file',async()=>{
  const a=await PDFDocument.create();a.addPage([230,360]);const rotated=a.addPage([470,600]);rotated.setRotation(degrees(90));rotated.drawText('ORIGINAL')
  const b=await PDFDocument.create();b.addPage([310,400])
  const f=(bytes:Uint8Array,name:string)=>new File([new Uint8Array(bytes)],name)
  const source=[await readSource(f(await a.save(),'first.pdf'),1),await readSource(f(await b.save(),'second.pdf'),2)]
  const pages:Entry[]=[
    {id:7,source:2,index:0,rotation:0},
    {id:2,source:1,index:1,rotation:90,stamp:{text:'DRAFT',position:'center',kind:'watermark'}},
    {id:3,source:1,index:1,rotation:0},
  ]
  const blob=await exportStudio(source,pages)
  expect(blob.type).toBe('application/pdf')
  const doc=await PDFDocument.load(await blob.arrayBuffer())
  expect(doc.getPages().map(p=>[p.getWidth(),p.getRotation().angle])).toEqual([[310,0],[470,180],[470,90]])
  const [,marked,untouched]=doc.getPages().map(page=>page.node.Contents())
  expect(marked instanceof PDFArray&&untouched instanceof PDFArray&&marked.size()>untouched.size()).toBe(true)
  expect(source[0].document.getPage(1).getRotation().angle).toBe(90)
  await expect(exportStudio(source,[])).rejects.toThrow('1 and 150')
})
