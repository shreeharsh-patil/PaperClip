import { expect,it } from 'vitest'
import { degrees,PDFArray,PDFDocument } from 'pdf-lib'
import { addPageNumbers,defaults,label,placement,plan } from './number'

it('numbers chosen pages consecutively in document order',()=>{
  expect(plan(6,{...defaults,range:'6, 1-2',start:'7',format:'page'})).toEqual([{index:0,text:'Page 7'},{index:1,text:'Page 8'},{index:5,text:'Page 9'}])
  expect(plan(2,defaults)).toEqual([{index:0,text:'1'},{index:1,text:'2'}])
})
it('rejects out-of-range, repeated, and invalid inputs',()=>{
  for(const range of ['2-1','1,1','0','2-4','1,'])expect(()=>plan(3,{...defaults,range})).toThrow()
  for(const start of ['-2','0','1.4','1e2','100000',''])expect(()=>plan(3,{...defaults,start})).toThrow()
  expect(()=>plan(3,{...defaults,start:'99999'})).toThrow('final')
  expect(()=>plan(3,{...defaults,start:'3998',format:'roman'})).toThrow('3,999')
  expect(label(1994,'roman')).toBe('MCMXCIV')
})
it('keeps the number inside cropped and rotated pages',()=>{
  const box={x:10,y:20,width:200,height:300}
  expect(placement(box,0,'bottom-center',12,20)).toEqual({x:100,y:35})
  expect(placement(box,90,'top-right',12,20)).toEqual({x:37,y:285})
  expect(()=>placement(box,270,'top-left',12,200)).not.toThrow()
  expect(()=>placement(box,270,'top-left',12,300)).toThrow('too large')
})
it('preserves pages, metadata and rotation while adding streams only to selected pages',async()=>{
  const doc=await PDFDocument.create();doc.setTitle('Original title')
  for(const w of [220,360,410])doc.addPage([w,600]).drawText('Source')
  doc.getPage(2).setRotation(degrees(90))
  const source=new File([new Uint8Array(await doc.save())],'original.pdf',{type:'application/pdf'})
  const {file,count}=await addPageNumbers(source,{...defaults,range:'1,3',start:'38'})
  const result=await PDFDocument.load(await file.arrayBuffer())
  expect(count).toBe(2);expect(file.name).toBe('original-numbered.pdf')
  expect(result.getTitle()).toBe('Original title')
  expect(result.getPages().map(p=>[p.getWidth(),p.getRotation().angle])).toEqual([[220,0],[360,0],[410,90]])
  const counts=result.getPages().map(p=>{const contents=p.node.Contents();return contents instanceof PDFArray?contents.size():1})
  expect(counts[0]).toBeGreaterThan(counts[1]);expect(counts[2]).toBeGreaterThan(counts[1])
})
