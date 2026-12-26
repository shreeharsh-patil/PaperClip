import {expect,it} from 'vitest'
import tools from './tools.json'
import {acceptsIntake,clipboardTextFile,inspectIntakeFile,suggestIntake} from './intake'

it('detects supported clipboard types without rewriting the bytes',async()=>{
 for(const [input,name] of [['Label,Count\nSample,1\n','pasted.csv'],['name\tcount\nAlpha\t1','pasted.tsv'],['{"x":9007199254740993}','pasted.json'],['Hello, world.','pasted.txt']]){
  const result=clipboardTextFile(input)
  expect(result?.name).toBe(name)
  expect(await result?.text()).toBe(input)
 }
 expect(clipboardTextFile('  ')).toBeNull()
 expect(()=>clipboardTextFile('x'.repeat(2*1024*1024+1))).toThrow(/2 MiB/)
})
it('prefers the file signature and only recommends tools that accept the batch',async()=>{
 const one=await inspectIntakeFile(new File(['%PDF-1.7\n'], 'mistaken.png',{type:'image/png'}),1)
 const two=await inspectIntakeFile(new File(['%PDF-1.7\n'], 'two.pdf'),2)
 expect(one.detection).toBe('signature')
 expect(suggestIntake(tools,[one]).map(t=>t.id)).not.toContain('merge-pdf')
 expect(suggestIntake(tools,[one,two])[0]?.id).toBe('merge-pdf')
 expect(acceptsIntake(tools.find(t=>t.id==='pdf-viewer')!,[one,two])).toBe(false)
 expect(acceptsIntake(tools.find(t=>t.id==='resize-image')!,[one])).toBe(false)
})
it('offers exact type guidance and generic fallbacks for mixed or unknown files',async()=>{
 const csv=await inspectIntakeFile(new File(['a,b\n1,2'], 'unnamed',{type:'text/csv'}),1)
 const png=await inspectIntakeFile(new File(['\u0089PNG'], 'photo.png'),2)
 expect(csv.detection).toBe('mime')
 expect(suggestIntake(tools,[csv])[0]?.id).toBe('csv-studio')
 expect(suggestIntake(tools,[csv,png]).map(t=>t.id)).toEqual(['file-inspector','zip-create'])
})
it('offers audio tools for supported MP3 and ISO media containers',async()=>{
 const m4a=await inspectIntakeFile(new File([new Uint8Array([0,0,0,20,102,116,121,112,77,52,65,32])], 'sample.m4a',{type:'audio/mp4'}),1)
 const mp3=await inspectIntakeFile(new File(['ID3sample'], 'sample.mp3',{type:'audio/mpeg'}),2)
 const trimmer=tools.find(t=>t.id==='audio-trimmer')!
 expect(m4a.detectedFormat).toBe('m4a')
 expect(acceptsIntake(trimmer,[m4a])).toBe(true)
 expect(suggestIntake(tools,[mp3]).map(t=>t.id)).toContain('audio-trimmer')
})
