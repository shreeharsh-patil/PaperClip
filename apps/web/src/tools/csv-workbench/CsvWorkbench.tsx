import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Download, FileUp, Undo2 } from 'lucide-react'
import { serializeCsv, type Delimiter } from '../data/data-core'
import type { ChartKind, ChartOptions, Rule, RuleKind, Settings } from './core'
import type { Request, Result } from './local.worker'
import '../data/data.css'
import './workbench.css'

type Parsed = Extract<Result, {action:'open'}>['data']
const example = 'Region,Revenue,Orders\nNorth,120,4\nSouth,85,3\nEast,140,6\nWest,110,5\nNorth,45,2'
const ruleset: Record<RuleKind,string> = {
  trim:'Trim whitespace', case:'Change letter case', replace:'Find and replace', rename:'Rename column',
  'drop-empty':'Remove empty rows', dedupe:'Remove repeated rows', split:'Split column',
}
const types: Record<ChartKind,string> = { bar:'Bar', line:'Line', histogram:'Histogram', scatter:'Scatter', pie:'Pie' }
const chartTips: Record<ChartKind,string> = {
  bar:'One bar per row, in file order. Up to 100 numeric rows.',
  line:'Plot numeric values in file order. Missing values are skipped. Up to 100 numeric rows.',
  histogram:'Count numeric values in equal-width bins. The largest value belongs to the last bin.',
  scatter:'Use two numeric columns. Up to 2,000 valid pairs.',
  pie:'Sum non-negative values by category. Zero values are excluded. Up to 12 categories.',
}
const newRule = (kind: RuleKind): Rule => ({kind, column:kind === 'rename' || kind === 'split' ? 0 : -1, find:'', value:kind === 'case' ? 'lower' : ''})
const initial: Settings = { delimiter:'auto', header:true }
const limit = 2 * 1024 * 1024

export default function CsvWorkbench({toolId, files, onOutput}: {toolId:string;files?:File[];onOutput?:(file:File)=>void}) {
  const clean = toolId === 'csv-cleaner'
  const id = useId()
  const picker = useRef<HTMLInputElement>(null)
  const worker = useRef<Worker|null>(null)
  const [source,setSource] = useState<string|File>('')
  const [settings,setSettings] = useState<Settings>(initial)
  const [dataset,setDataset] = useState<Parsed|null>(null)
  const [result,setResult] = useState<Result|null>(null)
  const [rules,setRules] = useState<Rule[]>([])
  const [undone,setUndone] = useState<Rule[]>([])
  const [rule,setRule] = useState<Rule>(newRule('trim'))
  const [protect,setProtect] = useState(true)
  const [chart,setChart] = useState<ChartOptions>({kind:'bar',x:0,y:1,bins:8})
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const incoming = files?.[0]

  function stop() { worker.current?.terminate(); worker.current = null; setBusy(false) }
  function clearResult() { stop(); setResult(null); setError(''); setNotice('') }
  function run(request: Request) {
    clearResult()
    let job: Worker
    try { job = new Worker(new URL('./local.worker.ts', import.meta.url), { type:'module' }) }
    catch { setError('Could not start the local processor. Reload the page and try again.'); return }
    worker.current = job
    setBusy(true)
    const finish = (data: {result?:Result;error?:string}) => {
      if (worker.current !== job) return
      stop()
      if (data.error) { setError(data.error); return }
      if (!data.result) return
      if (data.result.action === 'open') {
        const columns = data.result.data.columns
        setDataset(data.result.data)
        setChart(prev=>({...prev,x:0,y:Math.min(columns.length - 1,1)}))
        setNotice('Data ready.')
      } else {
        setResult(data.result)
        setNotice(data.result.action === 'clean' ? 'Cleaned CSV ready.' : 'Chart ready.')
      }
    }
    job.onmessage = e => finish(e.data)
    job.onerror = () => finish({error:'Local processing failed. Reload or try a smaller file.'})
    job.onmessageerror = () => finish({error:'Could not read the result.'})
    try { job.postMessage(request) } catch { finish({error:'Could not open the input in the local worker.'}) }
  }
  function reset(next: string|File) {
    clearResult(); setSource(next); setDataset(null); setRules([]); setUndone([]); setRule(newRule('trim'))
  }
  function open(next: File|string) {
    reset(next); run({action:'open',source:next,settings})
  }
  useEffect(()=>{
    if (incoming) open(incoming)
    return ()=>{worker.current?.terminate(); worker.current = null}
    // Replacing or handing off a file starts a fresh job only when its identity changes.
  },[incoming])

  function changeSettings(next: Settings) { reset(source); setSettings(next) }
  function addRule() {
    if (rules.length >= 16) { setError('Use up to 16 operations.'); return }
    if ((rule.kind === 'split' || rule.kind === 'replace') && !rule.find) { setError('Enter the text to find or split on.'); return }
    if (rule.kind === 'rename' && !rule.value.trim()) { setError('Enter a new column name.'); return }
    clearResult(); setRules([...rules,rule]); setUndone([])
  }
  function editChart(next: Partial<ChartOptions>) { clearResult(); setChart({...chart,...next}) }
  const chartSvg = result?.action === 'chart' ? result.data.svg : ''
  const [chartUrl,setChartUrl] = useState('')
  useEffect(()=>{
    if (!chartSvg) { setChartUrl(''); return }
    const url = URL.createObjectURL(new Blob([chartSvg],{type:'image/svg+xml'}))
    setChartUrl(url)
    return ()=>URL.revokeObjectURL(url)
  },[chartSvg])
  function exportFile(kind:'clean'|'chart'|'points',handoff=false) {
    let file: File
    if (kind === 'clean' && result?.action === 'clean') {
      const tab = result.data.delimiter === '\t'
      file = new File([result.data.csv],tab?'paperclip-cleaned.tsv':'paperclip-cleaned.csv',
        {type:tab?'text/tab-separated-values;charset=utf-8':'text/csv;charset=utf-8'})
    } else if (kind === 'chart' && result?.action === 'chart') {
      file = new File([result.data.svg],'paperclip-chart.svg',{type:'image/svg+xml'})
    } else if (kind === 'points' && result?.action === 'chart') {
      const data = result.data.points
      const pairs = chart.kind === 'scatter', histogram = chart.kind === 'histogram'
      const columns = pairs ? ['X','Y'] : histogram ? ['Lower bound','Upper bound','Count'] : ['Label','Value']
      file = new File([serializeCsv([columns,...data.map(p=>histogram ? [String(p.x),String(p.end),String(p.y)] : [pairs ? String(p.x) : p.label,String(p.y)])],',',true)],
        'paperclip-chart-data.csv',{type:'text/csv;charset=utf-8'})
    } else return
    if (handoff) { onOutput?.(file); return }
    const url = URL.createObjectURL(file), a = document.createElement('a')
    a.href = url; a.download = file.name; document.body.append(a)
    try { a.click(); setNotice('Export ready: '+file.name) }
    finally { a.remove(); window.setTimeout(()=>URL.revokeObjectURL(url),1000) }
  }

  const columns = dataset?.columns.map((label,i)=><option key={i} value={i}>{i+1}. {label}</option>)
  const table = result?.action === 'clean' ? result.data : dataset
  const needColumn = !['drop-empty','dedupe'].includes(rule.kind)
  const oneColumn = rule.kind === 'rename' || rule.kind === 'split'
  const pointTable = result?.action === 'chart' ? result.data : null
  return <div className="data-tool csv-workbench">
    <section className="tool-panel data-source" aria-label="CSV input">
      <div className="data-bar">
        {typeof source === 'string' ? <label className="data-label" htmlFor={id}>CSV source</label> : <span className="data-label">CSV source</span>}
        <div className="button-row">
          <input type="file" hidden ref={picker} accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onChange={e=>{
            const file = e.currentTarget.files?.[0]; e.currentTarget.value=''; if (file) open(file)
          }}/>
          <button className="button" type="button" onClick={()=>picker.current?.click()}><FileUp aria-hidden/>Open file</button>
          <button className="button" type="button" onClick={()=>open(example)}>Load example</button>
          <button className="button button-ghost" type="button" disabled={!source} onClick={()=>reset('')}>Clear</button>
        </div>
      </div>
      {typeof source === 'string' ? <textarea id={id} className="data-editor" spellCheck={false} autoCapitalize="off"
        maxLength={limit} value={source} onChange={e=>reset(e.currentTarget.value)} placeholder="Paste tabular data, or choose a file."/> :
        <p className="data-muted csv-workbench-file"><strong>{source.name}</strong> · {Math.ceil(source.size/1024)} KiB</p>}
      <div className="data-options">
        <label className="data-label">Delimiter <select value={settings.delimiter} onChange={e=>changeSettings({...settings,delimiter:e.currentTarget.value as Delimiter|'auto'})}>
          <option value="auto">Auto-detect</option><option value=",">Comma</option><option value=";">Semicolon</option><option value={'\t'}>Tab</option><option value="|">Pipe</option>
        </select></label>
        <label className="data-check"><input type="checkbox" checked={settings.header} onChange={e=>changeSettings({...settings,header:e.currentTarget.checked})}/> First row contains headings</label>
      </div>
      <div className="button-row">
        {!dataset && <button className="button button-primary" type="button" disabled={!source || busy} onClick={()=>open(source)}>Read data</button>}
        {busy && <button className="button" type="button" onClick={()=>{stop();setNotice('Processing cancelled.')}}>Cancel processing</button>}
      </div>
      <p className="data-muted">UTF-8 · Maximum 2 MiB · Files are processed in this tab</p>
    </section>
    {dataset && <section className="tool-panel data-results" aria-label={clean?'Cleaning operations':'Chart setup'}>
      <div className="data-bar"><h2>{clean?'Cleaning operations':'Chart setup'}</h2></div>
      {clean ? <>
        <div className="data-options">
          <div className="data-label"><label htmlFor={id+"-operation"}>Operation</label> <select id={id+"-operation"} value={rule.kind} onChange={e=>setRule(newRule(e.currentTarget.value as RuleKind))}>
            {Object.entries(ruleset).filter(([key])=>settings.header || key!=='rename').map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></div>
          {needColumn && <label className="data-label">Source column <select value={rule.column} onChange={e=>setRule({...rule,column:Number(e.currentTarget.value)})}>
            {!oneColumn && <option value={-1}>All columns</option>}{columns}
          </select></label>}
          {rule.kind === 'case' && <label className="data-label">Letter case <select value={rule.value} onChange={e=>setRule({...rule,value:e.currentTarget.value})}>
            <option value="lower">Lowercase</option><option value="upper">Uppercase</option>
          </select></label>}
          {(rule.kind === 'replace' || rule.kind === 'split') && <label className="data-label">{rule.kind==='split'?'Split separator':'Find text'} <input value={rule.find} maxLength={256}
            onChange={e=>setRule({...rule,find:e.currentTarget.value})}/></label>}
          {(rule.kind === 'replace' || rule.kind === 'rename') && <label className="data-label">{rule.kind==='rename'?'New column name':'Replace with'} <input value={rule.value} maxLength={256}
            onChange={e=>setRule({...rule,value:e.currentTarget.value})}/></label>}
          <button className="button" type="button" onClick={addRule} disabled={busy || rules.length>=16}>Add operation</button>
        </div>
        {rule.kind==='split' && <p className="data-muted">Split at the first separator. The right-hand value goes into a new final column.</p>}
        <p className="data-muted">Rules run in order. A rule always targets an original source column.</p>
        {rules.length>0 && <ol className="csv-operation-list">{rules.map((op, i)=>
          <li key={i}><strong>{ruleset[op.kind]}</strong>{op.column>=0 && <> · Column {op.column+1}</>}
            {op.find && <> · “{op.find}”</>}{op.value && <> → “{op.value}”</>}</li>)}</ol>}
        <div className="button-row">
          <button className="button" type="button" disabled={!rules.length || busy} onClick={()=>{
            clearResult(); setUndone([rules.at(-1)!,...undone]); setRules(rules.slice(0,-1))
          }}><Undo2 aria-hidden/>Undo last operation</button>
          <button className="button" type="button" disabled={!undone.length || busy} onClick={()=>{
            clearResult(); setRules([...rules,undone[0]]);setUndone(undone.slice(1))
          }}>Redo operation</button>
        </div>
        <label className="data-check"><input type="checkbox" checked={protect} onChange={e=>{clearResult();setProtect(e.currentTarget.checked)}}/> Escape formula-like cells in the downloaded file</label>
        <div><button className="button button-primary" type="button" disabled={!rules.length || busy}
          onClick={()=>run({action:'clean',source,settings,rules,protect})}>Apply operations</button></div>
      </> : <>
        <div className="data-options">
          <label className="data-label">Chart type <select value={chart.kind} onChange={e=>editChart({kind:e.currentTarget.value as ChartKind})}>
            {Object.entries(types).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          {chart.kind!=='histogram' && <label className="data-label">{chart.kind==='scatter'?'X column':'Label column'} <select value={chart.x} onChange={e=>editChart({x:Number(e.currentTarget.value)})}>{columns}</select></label>}
          <label className="data-label">{chart.kind==='scatter'?'Y column':'Value column'} <select value={chart.y} onChange={e=>editChart({y:Number(e.currentTarget.value)})}>{columns}</select></label>
          {chart.kind==='histogram' && <label className="data-label">Bins <input type="number" min={2} max={30} value={Number.isNaN(chart.bins)?'':chart.bins} onChange={e=>editChart({bins:e.currentTarget.valueAsNumber})}/></label>}
        </div>
        <p className="data-muted">{chartTips[chart.kind]}</p>
        <div><button className="button button-primary" type="button" disabled={busy}
          onClick={()=>run({action:'chart',source,settings,chart})}>Build chart</button></div>
      </>}
    </section>}
    <p className="data-message" role="status">{busy?'Processing locally…':notice}</p>
    {error && <p className="data-error" role="alert">{error}</p>}
    {table && <section className="tool-panel data-results" aria-label={clean?'CSV preview':'Chart results'}>
      <div className="data-bar"><h2>{result?.action==='clean'?'Cleaned preview':pointTable?'Chart results':'Source preview'}</h2></div>
      {pointTable ? <>
        {chartUrl && <img className="csv-chart-image" src={chartUrl} alt={types[chart.kind]+' chart: '+pointTable.title} width={720} height={390}/>}
        <p className="data-muted">{pointTable.used.toLocaleString()} rows used · {pointTable.skipped.toLocaleString()} missing or non-numeric rows skipped{pointTable.zero ? ` · ${pointTable.zero} zero rows excluded`:''}</p>
        <details>
          <summary>View chart values</summary>
          <CsvTable label="Chart values" headings={chart.kind==='scatter'?['X','Y']:chart.kind==='histogram'?['Range','Count']:['Label','Value']}
            rows={pointTable.points.slice(0,18).map(p=>[chart.kind==='scatter'?String(p.x):p.label.length > 130 ? p.label.slice(0,129)+'…' : p.label,String(p.y)])}/>
          <p className="data-muted">Showing {Math.min(18,pointTable.points.length)} of {pointTable.points.length} plotted values. Download chart data for the full table.</p>
        </details>
        <div className="button-row">
          <button className="button button-primary" type="button" onClick={()=>exportFile('chart')}><Download aria-hidden/>Download SVG chart</button>
          <button className="button" type="button" onClick={()=>exportFile('points')}>Download chart data</button>
        </div>
      </> : <>
        <p className="data-muted">Showing {table.preview.length} of {table.rowCount.toLocaleString()} rows and {Math.min(18,table.columns.length)} of {table.columns.length} columns. Long values are shortened in the preview only.</p>
        <CsvTable label="CSV preview table" headings={table.columns.slice(0,18)} rows={table.preview}/>
        {result?.action === 'clean' && <>
          <p className="data-muted">{result.data.removed.toLocaleString()} {result.data.removed===1?"row":"rows"} removed. The source is unchanged.</p>
          <div className="button-row">
            <button className="button button-primary" type="button" onClick={()=>exportFile('clean')}><Download aria-hidden/>{result.data.delimiter==='\t'?'Download cleaned TSV':'Download cleaned CSV'}</button>
            {onOutput && <button className="button" type="button" onClick={()=>exportFile('clean',true)}><ArrowUpRight aria-hidden/>Open result in another tool</button>}
          </div>
        </>}
      </>}
    </section>}
  </div>
}

function CsvTable({label,headings,rows}: {label:string;headings:string[];rows:ReactNode[][]}) {
  return <div className="data-table-frame" tabIndex={0} role="region" aria-label={label}>
    <table className="data-table"><thead><tr>{headings.map((name,i)=><th scope="col" key={i}>{name}</th>)}</tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}>{headings.map((_,j)=><td key={j}>{row[j] ?? '—'}</td>)}</tr>)}</tbody>
    </table>
  </div>
}
