import { describe, expect, it } from 'vitest'
import { parseCsv } from '../data/data-core'
import { chartCsv, cleanCsv, openCsv, type Rule } from './core'

const load = (source: string) => openCsv(source,{header:true,delimiter:'auto'})
const op = (kind: Rule['kind'], column=-1, find='', value=''):Rule => ({kind,column,find,value})

describe('CSV cleaner',()=>{
  it('applies ordered column and row operations and preserves quoting',()=>{
    const table = load('Name;Office;Notes\n ada ;North|Shift, A;"one\ntwo"\n ada ;North|Shift, A;"one\ntwo"\n;;')
    const result = cleanCsv(table,[op('trim',0),op('case',0,'','upper'),op('split',1,'|'),op('rename',0,'','Staff'),op('dedupe'),op('drop-empty')],true)
    expect(result.removed).toBe(2)
    expect(parseCsv(result.csv,';')).toEqual([['Staff','Office','Notes','Office (right)'],['ADA','North','one\ntwo','Shift, A']])
    expect(table.rows[0][0]).toBe(' ada ')
  })
  it('replaces literal text, protects CSV cells by default when asked, and can export exact bytes',()=>{
    const t=load('Value\n=x.x\n_x_x')
    const change=[op('replace',0,'.',' ')]
    expect(parseCsv(cleanCsv(t,change,true).csv)).toEqual([['Value'],["'=x x"],['_x_x']])
    expect(parseCsv(cleanCsv(t,change,false).csv)[1]).toEqual(['=x x'])
  })
  it('enforces parser and output limits',()=>{
    expect(()=>load('Name\n"truncated')).toThrow('Unclosed quoted field')
    expect(()=>load('🙂'.repeat(530_000))).toThrow('2 MiB')
    expect(()=>cleanCsv(load('Name\n'+'a'.repeat(40_000)),[op('replace',0,'a','b'.repeat(256))],true)).toThrow('export size')
    expect(()=>cleanCsv(load('Name\nA'),[op('rename',0,'','')],true)).toThrow('new name')
  })
})

describe('CSV charts',()=>{
  const table=load('Market,Value,Cost\nNorth,10,4\nEast,20,8\nNorth,30,6\nWest,,7\nSouth,0,0')
  it('keeps input order for bars and lines, including zero and reporting blanks',()=>{
    for (const kind of ['bar','line'] as const) {
      const out=chartCsv(table,{kind,x:0,y:1,bins:8})
      expect(out.points.map(p=>p.y)).toEqual([10,20,30,0])
      expect(out.skipped).toBe(1)
      expect(out.svg).toContain(kind==='line'?'<polyline':'fill="#254cb9"')
    }
  })
  it('groups pie categories, rejects negative values and draws a complete single slice',()=>{
    const out=chartCsv(table,{kind:'pie',x:0,y:1,bins:8})
    expect(out.points.map(p=>[p.label,p.y])).toEqual([['North',40],['East',20]])
    expect(out.zero).toBe(1)
    expect(chartCsv(load('x,y\nA,7'),{kind:'pie',x:0,y:1,bins:8}).svg).toContain('<circle')
    expect(()=>chartCsv(load('x,y\nA,-7'),{kind:'pie',x:0,y:1,bins:8})).toThrow('non-negative')
  })
  it('produces real scatter coordinates and known histogram counts on bin boundaries',()=>{
    expect(chartCsv(table,{kind:'scatter',x:2,y:1,bins:8}).points.map(p=>[p.x,p.y])).toEqual([[4,10],[8,20],[6,30],[0,0]])
    const hist=chartCsv(table,{kind:'histogram',x:0,y:1,bins:3})
    expect(hist.points.map(p=>[p.x,p.end,p.y])).toEqual([[0,10,1],[10,20,1],[20,30,2]])
    expect(chartCsv(load('x\n7\n7'),{kind:'histogram',x:0,y:0,bins:2}).points).toEqual([{label:'7',x:7,end:7,y:2}])
    expect(()=>chartCsv(table,{kind:'histogram',x:0,y:1,bins:NaN})).toThrow('bins')
  })
  it('writes literal SVG labels without embedding active elements',()=>{
    const chart=chartCsv(load('x,<script>\n<script>,10'),{kind:'bar',x:0,y:1,bins:8})
    expect(chart.svg).toContain('&lt;script&gt;')
    expect(chart.svg).not.toContain('<script>')
    expect(()=>chartCsv(load('x,y\nA,0xFF\nB,Infinity'),{kind:'bar',x:0,y:1,bins:8})).toThrow('No plottable')
  })
})
