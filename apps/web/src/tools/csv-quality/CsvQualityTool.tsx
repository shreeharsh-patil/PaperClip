import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, Download, FileUp } from 'lucide-react'
import type { Mode, QualityOptions, QualityResult } from './quality-core'
import '../data/data.css'
import './quality.css'

const example = 'Product,Warehouse,Stock\nClips,North,12\nTape,East,2\nClips,North,12\nBox,West,\nFolder,South,N/A\nLabels,East,90'
const modes: Record<string,Mode> = {'csv-analyzer':'profile','csv-missing':'missing','csv-duplicates':'duplicates'}
const intro: Record<Mode,string> = {
  profile:'Infer column types and measure spread. Numeric columns include five-bin distributions and Tukey outlier counts.',
  missing:'Count empty cells, absent fields and optional missing markers by column. Export a completeness report.',
  duplicates:'Find exact row repeats without changing values, then export one copy of each row.',
}
const defaults = {header:true, delimiter:'auto', missing:'whitespace', keep:'first',protect:true} satisfies Omit<QualityOptions,'mode'>

export default function CsvQualityTool({toolId,files,onOutput}: {toolId:string;files?:File[];onOutput?:(file:File)=>void}) {
  const id = useId()
  const mode = modes[toolId]
  const [options,setOptions] = useState<Omit<QualityOptions,'mode'>>(defaults)
  const [source,setSource] = useState<string|File>('')
  const [result,setResult] = useState<QualityResult|null>(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const worker = useRef<Worker|null>(null)
  const incoming = files?.[0]

  function invalidate() {
    worker.current?.terminate(); worker.current = null
    setBusy(false); setResult(null); setError(''); setNotice('')
  }
  function replace(value:string|File) { invalidate(); setSource(value) }
  function adjust<K extends keyof typeof options>(key:K,value:(typeof options)[K]) {
    invalidate(); setOptions(previous=>({...previous,[key]:value}))
  }
  useEffect(()=>{
    if (incoming) replace(incoming)
    // File handoff keeps the source mounted while staging its output.
    return ()=>{worker.current?.terminate();worker.current=null}
  },[incoming])

  function run() {
    invalidate()
    let job: Worker
    try { job = new Worker(new URL('./quality.worker.ts', import.meta.url), {type:'module'}) }
    catch { setError('This browser could not start local CSV processing. Try reloading and running it again.'); return }
    worker.current = job
    setBusy(true)
    const finish = ({result,error}:{result?:QualityResult;error?:string}) => {
      if (worker.current !== job) return
      job.terminate();worker.current = null;setBusy(false)
      setResult(result ?? null);setError(error ?? '')
    }
    job.onmessage = (event: MessageEvent<{result?:QualityResult;error?:string}>) => finish(event.data)
    job.onerror = () => finish({error:'Local CSV processing failed. Try a smaller file or reload the page.'})
    job.onmessageerror = () => finish({error:'The browser could not read the local result.'})
    try { job.postMessage({source,options:{...options,mode}}) }
    catch { finish({error:'Could not send the file to the local processor.'}) }
  }

  function output(transfer:boolean) {
    if (!result) return
    const filename = mode === 'profile' ? 'paperclip-column-profile.csv' : mode === 'missing' ? 'paperclip-missing-values.csv' : 'paperclip-unique-rows.csv'
    const file = new File([result.csv],filename,{type:'text/csv;charset=utf-8'})
    if (transfer) { onOutput?.(file); return }
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href=url; a.download=filename; document.body.append(a)
    try { a.click(); setNotice('Export ready: '+filename) }
    finally { a.remove(); window.setTimeout(()=>URL.revokeObjectURL(url),1000) }
  }

  return <div className="data-tool csv-quality">
    <section className="tool-panel data-source" aria-label="CSV input">
      <div className="data-bar">
        {typeof source === 'string' ? <label className="data-label" htmlFor={id}>CSV source</label> : <span className="data-label">CSV source</span>}
        <div className="button-row">
          <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" hidden onChange={e=>{
            const selected = e.currentTarget.files?.[0]
            if (selected) replace(selected)
            e.currentTarget.value=''
          }} />
          <button type="button" className="button" onClick={()=>input.current?.click()}><FileUp aria-hidden/> Open file</button>
          <button type="button" className="button" onClick={()=>replace(example)}>Load example</button>
          <button type="button" className="button button-ghost" onClick={()=>replace('')} disabled={!source}>Clear</button>
        </div>
      </div>
      {typeof source === 'string' ? <textarea id={id} className="data-editor" spellCheck={false} autoCapitalize="off"
        value={source} onChange={e=>replace(e.currentTarget.value)} placeholder="Paste tabular data, or choose a file." /> :
        <p className="csv-file"><strong>{source.name}</strong><span>{Math.ceil(source.size/1024)} KiB · File staged in this tab</span></p>}
      <p className="data-muted">UTF-8 · Up to 2 MiB · CSV, TSV, semicolon or pipe-separated · Nothing uploads</p>
      <div className="data-options">
        <label className="data-label">Delimiter <select value={options.delimiter} onChange={e=>adjust('delimiter',e.currentTarget.value as QualityOptions['delimiter'])}>
          <option value="auto">Auto-detect</option><option value=",">Comma</option><option value=";">Semicolon</option><option value={'\t'}>Tab</option><option value="|">Pipe</option>
        </select></label>
        <label className="data-check"><input type="checkbox" checked={options.header} onChange={e=>adjust('header',e.currentTarget.checked)}/> First row contains headings</label>
        {mode === 'duplicates' ? <label className="data-label">Keep <select value={options.keep} onChange={e=>adjust('keep',e.currentTarget.value as QualityOptions['keep'])}>
          <option value="first">First occurrence</option><option value="last">Last occurrence</option>
        </select></label> : <label className="data-label">Count as missing <select value={options.missing} onChange={e=>adjust('missing',e.currentTarget.value as QualityOptions['missing'])}>
          <option value="empty">Empty or absent only</option><option value="whitespace">Include whitespace-only</option><option value="markers">Include N/A and null markers</option>
        </select></label>}
      </div>
      <label className="data-check"><input type="checkbox" checked={options.protect} onChange={e=>adjust('protect',e.currentTarget.checked)}/> Escape formula-like cells in exported CSV</label>
      <div className="button-row">
        <button className="button button-primary" type="button" disabled={!source || busy} onClick={run}>{mode==='duplicates'?'Find duplicates':mode==='missing'?'Find missing values':'Analyze columns'}</button>
        {busy && <button className="button" type="button" onClick={()=>{invalidate();setNotice('Analysis cancelled.')}}>Cancel</button>}
      </div>
      {error && <p className="data-error" role="alert">{error}</p>}
    </section>
    <section className="tool-panel data-results" aria-label="CSV results">
      <div className="data-bar"><h2>Results</h2></div>
      <p className="data-muted">{intro[mode]}</p>
      <p className="data-message" role="status">{busy?'Processing locally…':notice || (result?'Analysis complete.':'')}</p>
      {result ? <>
        <dl className="csv-metrics" data-count={result.groupCount === undefined ? 3 : 4}>
          <div><dt>Data rows</dt><dd>{result.rowCount.toLocaleString()}</dd></div>
          <div><dt>Columns</dt><dd>{result.columnCount.toLocaleString()}</dd></div>
          <div><dt>{mode==='duplicates'?'Repeated rows':'Missing cells'}</dt><dd>{result.matches.toLocaleString()}</dd></div>
          {result.groupCount !== undefined && <div><dt>Repeated groups</dt><dd>{result.groupCount.toLocaleString()}</dd></div>}
        </dl>
        {mode === 'duplicates' && <p className="data-muted">Preview shows the rows that will be kept. Matches are case-sensitive. Absent fields differ from explicit empty fields.</p>}
        {mode === 'profile' && <p className="data-muted">Mean and population standard deviation use floating-point arithmetic. Numeric stats apply only to fully numeric columns; non-finite or out-of-range values are not coerced.</p>}
        <div className="data-table-frame" tabIndex={0} role="region" aria-label="Scrollable CSV results">
          <table className="data-table"><thead><tr>{result.headings.map((label,i)=><th key={i} scope="col">{label}</th>)}</tr></thead>
          <tbody>{result.preview.map((row,i)=><tr key={i}>{result.headings.map((_label,j)=><td key={j}><span title={row[j]}>{row[j] ?? '—'}</span></td>)}</tr>)}</tbody></table>
        </div>
        <p className="data-muted">Preview: {result.preview.length} of {result.itemCount.toLocaleString()} {mode==='duplicates'?'rows':'column summaries'}. Scroll sideways for more columns. Long cells and wide tables may be shortened on screen only.</p>
        <div className="button-row">
          <button className="button button-primary" type="button" onClick={()=>output(false)}><Download aria-hidden/> Download {mode==='duplicates'?'cleaned CSV':'CSV report'}</button>
          {onOutput && <button className="button" type="button" onClick={()=>output(true)}><ArrowUpRight aria-hidden/> Open result in another tool</button>}
        </div>
      </> : <div className="empty-state">Open a file, paste data or load the example to get started.</div>}
    </section>
  </div>
}
