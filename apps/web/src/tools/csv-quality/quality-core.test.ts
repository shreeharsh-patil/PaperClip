import { describe, expect, it } from 'vitest'
import { parseCsv } from '../data/data-core'
import { chartCsv, cleanCsv, getChartColumns, inspectCsv, type QualityOptions } from './quality-core'

const base = {
  mode:'profile', header:true, delimiter:'auto', missing:'whitespace', keep:'first', protect:true,
  trimCells:true, dropBlankRows:true, dropBlankColumns:true, normalizeHeadings:false,
  removeDuplicates:false, renameColumn:0, renameHeadings:[], splitColumn:-1, splitSeparator:',',
  convertColumn:-1, convertType:'number', chartCategory:0, chartValue:-1,
  chartType:'bar', chartAggregation:'sum',
} satisfies QualityOptions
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

describe('CSV cleaning and charts', () => {
  const clean = (source: string, opts: Partial<QualityOptions> = {}) => cleanCsv(source, { ...base, mode: 'clean', ...opts })
  const chart = (source: string, opts: Partial<QualityOptions> = {}) => chartCsv(source, { ...base, mode: 'chart', ...opts })

  it('combines trimming, renaming, splitting and deduplication without losing values', () => {
    const output = clean('Product,Location,Count\n A ,North-East,2\n A ,North-East,2\n B ,South-West,3', {
      renameColumn: 0, renameHeadings: ['Item'], splitColumn: 1, splitSeparator: '-', removeDuplicates: true,
    })
    expect(output.duplicatesRemoved).toBe(1)
    expect(parseCsv(output.csv)).toEqual([
      ['Item', 'Location_1', 'Location_2', 'Count'], ['A', 'North', 'East', '2'], ['B', 'South', 'West', '3'],
    ])
  })
  it('splits long, narrow datasets without exceeding the JavaScript argument limit', () => {
    const output = clean('Value\n' + 'a\n'.repeat(140_000), { splitColumn: 0, splitSeparator: '-' })
    expect(output.itemCount).toBe(140_000)
  })
  it('keeps numeric precision and rejects invalid calendar dates', () => {
    expect(parseCsv(clean('N\n123456789012345', { convertColumn: 0 }).csv)[1][0]).toBe('123456789012345')
    expect(() => clean('Date\n2024-02-30', { convertColumn: 0, convertType: 'date' })).toThrow(/valid date/i)
    expect(parseCsv(clean('Date\n2024-02-29', { convertColumn: 0, convertType: 'date' }).csv)[1][0]).toBe('2024-02-29T00:00:00.000Z')
  })
  it('keeps calendar dates in any time zone and refuses rolled-over or non-date text', () => {
    const date = (value: string) => parseCsv(clean('D\n"' + value + '"', { convertColumn: 0, convertType: 'date' }).csv)[1][0]
    expect(date('01/02/2026')).toBe('2026-01-02T00:00:00.000Z')
    expect(date('March 5, 2026')).toBe('2026-03-05T00:00:00.000Z')
    expect(date('2026-01-02 10:30')).toBe('2026-01-02T10:30:00.000Z')
    expect(date('2026-01-02T10:30:00+05:30')).toBe('2026-01-02T05:00:00.000Z')
    for (const bad of ['02/30/2026', '31/12/2026', 'Feb 30, 2026', 'Room 12', '12']) expect(() => date(bad), bad).toThrow(/valid date/)
  })
  it('accepts grouped thousands but does not turn a decimal comma into an integer', () => {
    const number = (value: string) => parseCsv(clean('N\n"' + value + '"', { delimiter: ',', convertColumn: 0 }).csv)[1][0]
    expect(number('1,234,567.50')).toBe('1234567.50')
    for (const bad of ['1,5', '12,34', '1,2345']) expect(() => number(bad), bad).toThrow(/valid number/)
  })
  it('trims headings with cells and hides floating-point noise in chart totals', () => {
    expect(clean(' Name ,Qty\nA,1').headings).toEqual(['Name', 'Qty'])
    expect(chart('G,N\nA,0.1\nA,0.2', { chartValue: 1 }).chart?.values).toEqual([0.3])
  })
  it('discovers columns before a chart type and its numeric inputs are selected', () => {
    expect(getChartColumns('Label,X,Y\nA,1,2\nB,,3\nC,N/A,4', base)).toEqual({ columns: ['Label', 'X', 'Y'], valueColumns: [1, 2] })
  })
  it('counts, sums, averages and plots only present numeric pairs', () => {
    const source = 'Group,X,Y\nA,1,2\nA,,4\nB,3,6\nB,N/A,8'
    expect(chart(source).chart?.values).toEqual([2, 2])
    expect(chart(source, { chartValue: 2 }).chart?.values).toEqual([6, 14])
    expect(chart(source, { chartValue: 2, chartAggregation: 'average' }).chart?.values).toEqual([3, 7])
    const scatter = chart(source, { chartType: 'scatter', chartCategory: 1, chartValue: 2 })
    expect(scatter.chart?.xValues).toEqual([1, 3])
    expect(scatter.chart?.values).toEqual([2, 6])
    expect(scatter.matches).toBe(2)
  })
  it('keeps histogram bins finite for very large values and rejects overflowed sums', () => {
    const histogram = chart('N\n-1e308\n1e308', { chartType: 'histogram', chartValue: 0 })
    expect(histogram.chart?.values.reduce((a, b) => a + b, 0)).toBe(2)
    expect(histogram.chart?.labels.join(' ')).not.toMatch(/NaN|Infinity/)
    expect(() => chart('G,N\nA,1e308\nA,1e308', { chartValue: 1 })).toThrow(/too large/i)
    expect(chart('G,N\nA,1e308\nA,1e308', { chartValue: 1, chartAggregation: 'average' }).chart?.values).toEqual([1e308])
  })
})
