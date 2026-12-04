import { describe, expect, it } from 'vitest'
import { parseCsv } from '../data/data-core'
import { inspectCsv, type QualityOptions } from './quality-core'

const base = { mode:'profile',header:true,delimiter:'auto',missing:'whitespace',keep:'first',protect:true } satisfies QualityOptions
const run = (source:string,opts:Partial<QualityOptions>={})=>inspectCsv(source,{...base,...opts})

describe('local CSV workflows',()=>{
  it('calculates known statistics, histogram and Tukey outlier counts',()=>{
    const output=run('Score,Sent\n1,true\n2,true\n3,false\n4,false\n100,false\n ,true')
    expect(output.matches).toBe(1)
    const [,score,flag]=parseCsv(output.csv)
    expect(score.slice(0,11)).toEqual(['1','Score','Number','1','5','1','100','22','3','39.012818406262','1'])
    expect(JSON.parse(score[11]).map((bin:{count:number})=>bin.count)).toEqual([4,0,0,0,1])
    expect(JSON.parse(score[13]).map((x:{value:string})=>x.value)).toEqual(['1','2','3','4','100'])
    expect(flag.slice(0,5)).toEqual(['2','Sent','Boolean','0','2'])
  })
  it('preserves small numeric spread and produces exportable negative exponents',()=>{
    const [,row]=parseCsv(run('=Source\n-1e-150\n-3e-150').csv)
    expect(row[1]).toBe("'=Source")
    expect(Number(row[9])).toBeCloseTo(1e-150,160)
    expect(row[5]).toBe('-3e-150')
  })
  it('explicitly separates absent, blank and marked values even with ragged rows',()=>{
    const source='\uFEFFName;Stock;Date\n"Rin; May";N/A;\nMin; ;;small\nZoe;0'
    const result=run(source,{mode:'missing',missing:'markers'})
    expect(result.rowCount).toBe(3)
    expect(result.columnCount).toBe(4)
    expect(result.matches).toBe(7)
    expect(parseCsv(result.csv).slice(2)).toEqual([
      ['2','Stock','2','66.666666666667','1','0','1','1'],
      ['3','Date','3','100','0','1','2','0'],
      ['4','Column 4','2','66.666666666667','1','2','0','0'],
    ])
    expect(run(source,{mode:'missing',missing:'empty'}).matches).toBe(5)
  })
  it('keeps first or last occurrences in order and treats absent fields as distinct',()=>{
    const source='Name,Stock\nClip,\n"Clip"\nTape,2\n"Clip",\nclip,\n"=SUM(A1)",2'
    const first=run(source,{mode:'duplicates'})
    expect([first.matches,first.groupCount]).toEqual([1,1])
    expect(parseCsv(first.csv)).toEqual([['Name','Stock'],['Clip',''],['Clip'],['Tape','2'],['clip',''],["'=SUM(A1)",'2']])
    const last=run(source,{mode:'duplicates',keep:'last',protect:false})
    expect(parseCsv(last.csv)).toEqual([['Name','Stock'],['Clip'],['Tape','2'],['Clip',''],['clip',''],['=SUM(A1)','2']])
  })
  it('does not infer or stringify unusable numbers',()=>{
    const result=run('A,B,C\n1e500,1,1e-500\n1e200,broken,2')
    expect(result.preview.map(row=>row[2])).toEqual(['Text','Mixed','Mixed'])
    expect(result.csv).not.toMatch(/Infinity/)
  })
  it('keeps all report rows while clipping the preview and handles header-only data',()=>{
    const result=run(Array.from({length: 32},(_,i)=>'Column '+i).join(','))
    expect(result.preview).toHaveLength(24)
    expect(parseCsv(result.csv)).toHaveLength(33)
    expect(result.matches).toBe(0)
    expect(run('Name,Stock\n',{mode:'duplicates'}).csv).toBe('Name,Stock')
  })
  it('rejects unclosed quotes and oversized inputs',()=>{
    expect(()=>run('A,B\n"unfinished,8')).toThrow(/unclosed quoted field/i)
    expect(()=>run('x'.repeat(2*1024*1024+1))).toThrow(/too large/i)
  })
})
