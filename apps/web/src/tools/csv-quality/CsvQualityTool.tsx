import { TextField } from '../../components/text-workspace/TextField'
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, Download, FileUp } from 'lucide-react'
import type { ChartData, Mode, QualityOptions, QualityResult } from './quality-core'
import '../data/data.css'
import './quality.css'

const example = 'Product,Warehouse,Stock\nClips,North,12\nTape,East,2\nClips,North,12\nBox,West,\nFolder,South,N/A\nLabels,East,90'
const modes: Record<string, Mode> = {
  'csv-analyzer': 'profile', 'csv-missing': 'missing', 'csv-duplicates': 'duplicates',
  'csv-cleaner': 'clean', 'csv-chart': 'chart',
}
const intro: Record<Mode, string> = {
  profile: 'Infer column types and measure spread. Numeric columns include five-bin distributions and Tukey outlier counts.',
  missing: 'Count empty cells, absent fields and optional missing markers by column. Export a completeness report.',
  duplicates: 'Find exact row repeats without changing values, then export one copy of each row.',
  clean: 'Trim, dedupe, rename, split, and convert columns. Remove blank rows or columns, then review the result before downloading.',
  chart: 'Create bar, line, histogram, scatter, or pie charts from local CSV data. Download the chart as SVG or its data as CSV.',
}
type CsvSettings = Omit<QualityOptions, 'mode'>
const defaults: CsvSettings = {
  header: true, delimiter: 'auto', missing: 'whitespace', keep: 'first', protect: true,
  trimCells: true, dropBlankRows: true, dropBlankColumns: true, normalizeHeadings: false,
  removeDuplicates: false, renameColumn: 0, renameHeadings: [], splitColumn: -1, splitSeparator: ',', convertColumn: -1, convertType: 'number',
  chartCategory: 0, chartValue: -1, chartType: 'bar', chartAggregation: 'sum',
}

function ChartPreview({ data, svgRef }: { data: ChartData; svgRef: React.RefObject<SVGSVGElement | null> }) {
  const left = 64, top = 24, width = 660, height = 270
  const scale = Math.max(...data.values.map(Math.abs)) || 1
  const min = Math.min(0, ...data.values.map(value => value / scale)), max = Math.max(0, ...data.values.map(value => value / scale))
  const span = max - min || 1
  const y = (value: number) => top + ((max - value / scale) / span) * height
  const zeroY = y(0)
  const step = width / data.values.length
  const points = data.values.map((value, index) => `${left + step * (index + .5)},${y(value)}`).join(' ')
  const chartNames = { bar: 'Bar', line: 'Line', histogram: 'Histogram', scatter: 'Scatter', pie: 'Pie' }
  const pieColors = ['#e9cf5d', '#8d7ef0', '#7ed6a7', '#f49891', '#6fb5e8', '#efab61', '#d483ba', '#83c8c3', '#b8bd63', '#9b8e80']
  const pieTotal = data.values.reduce((sum, value) => sum + Math.max(0, value) / scale, 0)
  let pieAngle = -Math.PI / 2
  return <div className="csv-chart-frame">
    <svg ref={svgRef} className="csv-chart" viewBox="0 0 760 360" role="img" aria-label={`${chartNames[data.type]} chart of ${data.metric} by ${data.category}`} xmlns="http://www.w3.org/2000/svg">
      <title>{data.metric} by {data.category}</title>
      {data.type === 'pie' ? <>
        {data.values.map((value, index) => {
          const angle = pieTotal ? (Math.max(0, value) / scale) / pieTotal * Math.PI * 2 : 0
          const end = pieAngle + angle
          const startX = 225 + Math.cos(pieAngle) * 116, startY = 177 + Math.sin(pieAngle) * 116
          const endX = 225 + Math.cos(end) * 116, endY = 177 + Math.sin(end) * 116
          const path = angle >= Math.PI * 2 - .0001 ? 'M 225 61 A 116 116 0 1 1 224.99 61 Z'
            : `M 225 177 L ${startX} ${startY} A 116 116 0 ${angle > Math.PI ? 1 : 0} 1 ${endX} ${endY} Z`
          pieAngle = end
          return <path key={`${data.labels[index]}-${index}`} d={path} fill={pieColors[index % pieColors.length]} stroke="var(--surface, #1e1d1b)" strokeWidth="2"><title>{data.labels[index]}: {value}</title></path>
        })}
        {data.labels.slice(0, 19).map((label, index) => <g key={`${label}-legend-${index}`}>
          <rect x="420" y={35 + index * 17} width="9" height="9" rx="2" fill={pieColors[index % pieColors.length]} />
          <text x="437" y={43 + index * 17} fontSize="10" fill="currentColor">{label.length > 28 ? `${label.slice(0, 27)}…` : label}</text>
          <text x="720" y={43 + index * 17} textAnchor="end" fontSize="10" fill="currentColor">{data.values[index]}</text>
        </g>)}
      </> : data.type === 'scatter' ? (() => {
        const xs = data.xValues ?? []
        const xScale = Math.max(...xs.map(Math.abs)) || 1
        const xMin = Math.min(...xs.map(value => value / xScale)), xMax = Math.max(...xs.map(value => value / xScale)), xSpan = xMax - xMin
        const yMin = Math.min(...data.values.map(value => value / scale)), yMax = Math.max(...data.values.map(value => value / scale)), ySpan = yMax - yMin
        return <>
          {[0, 1, 2, 3, 4].map(i => {
            const value = (yMax - ySpan * i / 4) * scale
            const yPos = top + height * i / 4
            return <g key={i}><line x1={left} x2={left + width} y1={yPos} y2={yPos} stroke="currentColor" opacity=".16" />
              <text x={left - 10} y={yPos + 4} textAnchor="end" fontSize="11" fill="currentColor">{Number(value.toPrecision(4))}</text></g>
          })}
          {data.values.map((value, index) => {
            const x = left + (xSpan ? (xs[index] / xScale - xMin) / xSpan : .5) * width
            const yPos = top + (ySpan ? (yMax - value / scale) / ySpan : .5) * height
            return <circle key={`${data.labels[index]}-${index}`} cx={x} cy={yPos} r="3.5" fill="var(--cobalt, #2447d5)"><title>{data.labels[index]}: {xs[index]}, {value}</title></circle>
          })}
          <text x="394" y="350" textAnchor="middle" fontSize="12" fill="currentColor">{data.category}</text>
          <text x="17" y="160" textAnchor="middle" fontSize="12" fill="currentColor" transform="rotate(-90 17 160)">{data.metric}</text>
        </>
      })() : <>
      {[0, 1, 2, 3, 4].map(i => {
        const value = (max - span * i / 4) * scale
        const yPos = top + (height * i / 4)
        return <g key={i}><line x1={left} x2={left + width} y1={yPos} y2={yPos} stroke="currentColor" opacity=".16" />
          <text x={left - 10} y={yPos + 4} textAnchor="end" fontSize="11" fill="currentColor">{Number(value.toPrecision(4))}</text></g>
      })}
      <line x1={left} x2={left + width} y1={zeroY} y2={zeroY} stroke="currentColor" opacity=".55" />
      {data.type !== 'line' ? data.values.map((value, index) => {
        const barWidth = Math.min(42, step * .62)
        const valueY = y(value)
        const label = data.labels[index]
        return <g key={`${label}-${index}`}>
          <rect x={left + step * index + (step - barWidth) / 2} y={Math.min(valueY, zeroY)} width={barWidth} height={Math.max(1, Math.abs(zeroY - valueY))} fill="var(--cobalt, #2447d5)" rx="2"><title>{label}: {value}</title></rect>
          <text x={left + step * (index + .5)} y={top + height + 20} textAnchor="middle" fontSize="10" fill="currentColor">{label.length > 12 ? `${label.slice(0, 11)}…` : label}</text>
        </g>
      }) : <>
        <polyline points={points} fill="none" stroke="var(--cobalt, #2447d5)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {data.values.map((value, index) => <g key={`${data.labels[index]}-${index}`}>
          <circle cx={left + step * (index + .5)} cy={y(value)} r="4" fill="var(--cobalt, #2447d5)"><title>{data.labels[index]}: {value}</title></circle>
          <text x={left + step * (index + .5)} y={top + height + 20} textAnchor="middle" fontSize="10" fill="currentColor">{data.labels[index].length > 12 ? `${data.labels[index].slice(0, 11)}…` : data.labels[index]}</text>
        </g>)}
      </>}
      <text x="394" y="350" textAnchor="middle" fontSize="12" fill="currentColor">{data.category}</text>
      <text x="17" y="160" textAnchor="middle" fontSize="12" fill="currentColor" transform="rotate(-90 17 160)">{data.metric}</text>
      </>}
    </svg>
  </div>
}

export default function CsvQualityTool({ toolId, files, onOutput }: { toolId: string; files?: File[]; onOutput?: (file: File) => void }) {
  const id = useId()
  const mode = modes[toolId] ?? 'profile'
  const [options, setOptions] = useState<CsvSettings>(defaults)
  const [source, setSource] = useState<string | File>('')
  const [result, setResult] = useState<QualityResult | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [valueColumns, setValueColumns] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const worker = useRef<Worker | null>(null)
  const chartRef = useRef<SVGSVGElement | null>(null)
  const incoming = files?.[0]

  function invalidate() {
    worker.current?.terminate(); worker.current = null
    setBusy(false); setResult(null); setError(''); setNotice('')
  }
  function replace(value: string | File) {
    invalidate(); setColumns([]); setValueColumns([]); setOptions(previous => ({ ...previous, chartCategory: 0, chartValue: -1, convertColumn: -1, renameColumn: 0, renameHeadings: [], splitColumn: -1 })); setSource(value)
  }
  function adjust<K extends keyof CsvSettings>(key: K, value: CsvSettings[K]) {
    invalidate()
    if (key === 'header' || key === 'delimiter') {
      setColumns([]); setValueColumns([])
      setOptions(previous => ({ ...previous, [key]: value, chartCategory: 0, chartValue: -1, convertColumn: -1, renameColumn: 0, renameHeadings: [], splitColumn: -1 }))
    } else setOptions(previous => ({ ...previous, [key]: value }))
  }
  function setChartType(value: QualityOptions['chartType']) {
    invalidate()
    setOptions(previous => {
      if (value === 'histogram') return { ...previous, chartType: value, chartValue: previous.chartValue >= 0 ? previous.chartValue : valueColumns[0] ?? -1 }
      if (value === 'scatter') return { ...previous, chartType: value, chartCategory: valueColumns[0] ?? 0, chartValue: valueColumns[1] ?? valueColumns[0] ?? -1 }
      return { ...previous, chartType: value }
    })
  }
  useEffect(() => {
    if (incoming) replace(incoming)
    return () => { worker.current?.terminate(); worker.current = null }
  }, [incoming])

  function run() {
    invalidate()
    let job: Worker
    try { job = new Worker(new URL('./quality.worker.ts', import.meta.url), { type: 'module' }) }
    catch { setError('This browser could not start local CSV processing. Try reloading and running it again.'); return }
    worker.current = job
    setBusy(true)
    const finish = ({ result: next, error: message, columnInfo }: { result?: QualityResult; error?: string; columnInfo?: { columns: string[]; valueColumns: number[] } }) => {
      if (worker.current !== job) return
      job.terminate(); worker.current = null; setBusy(false)
      setResult(next ?? null); setError(message ?? '')
      if (next?.columns) { setColumns(next.columns); setValueColumns(next.valueColumns ?? []) }
      if (columnInfo) {
        const { columns: found, valueColumns: numericColumns } = columnInfo
        setColumns(found); setValueColumns(numericColumns)
        setOptions(previous => {
          if (previous.chartType === 'histogram') return { ...previous, chartValue: numericColumns[0] ?? -1 }
          if (previous.chartType === 'scatter') return { ...previous, chartCategory: numericColumns[0] ?? 0, chartValue: numericColumns[1] ?? numericColumns[0] ?? -1 }
          return previous
        })
        setNotice(numericColumns.length ? 'Columns detected. Choose the chart settings and build the chart.' : 'Columns detected. No numeric columns were found.')
      }
    }
    job.onmessage = (event: MessageEvent<{ result?: QualityResult; error?: string; columnInfo?: { columns: string[]; valueColumns: number[] } }>) => finish(event.data)
    job.onerror = () => finish({ error: 'Local CSV processing failed. Try a smaller file or reload the page.' })
    job.onmessageerror = () => finish({ error: 'The browser could not read the local result.' })
    try { job.postMessage({ source, options: { ...options, mode }, columnsOnly: mode === 'chart' && !columns.length }) }
    catch { finish({ error: 'Could not send the file to the local processor.' }) }
  }

  function downloadFile(file: File) {
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url; a.download = file.name; document.body.append(a)
    try { a.click(); setNotice(`Export ready: ${file.name}`) }
    finally { a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000) }
  }
  function output(transfer: boolean) {
    if (!result) return
    const filename = mode === 'profile' ? 'paperclip-column-profile.csv'
      : mode === 'missing' ? 'paperclip-missing-values.csv'
        : mode === 'duplicates' ? 'paperclip-unique-rows.csv'
          : mode === 'clean' ? 'paperclip-cleaned.csv' : 'paperclip-chart-data.csv'
    const file = new File([result.csv], filename, { type: 'text/csv;charset=utf-8' })
    if (transfer) { onOutput?.(file); return }
    downloadFile(file)
  }
  function downloadSvg() {
    if (!chartRef.current) return
    const svg = new XMLSerializer().serializeToString(chartRef.current)
    downloadFile(new File([svg], 'paperclip-chart.svg', { type: 'image/svg+xml;charset=utf-8' }))
  }

  return <div className="data-tool csv-quality">
    <section className="tool-panel data-source" aria-label="CSV input">
      <div className="data-bar">
        {typeof source === 'string' ? <label className="data-label" htmlFor={id}>CSV source</label> : <span className="data-label">CSV source</span>}
        <div className="button-row">
          <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" hidden onChange={e => {
            const selected = e.currentTarget.files?.[0]
            if (selected) replace(selected)
            e.currentTarget.value = ''
          }} />
          <button type="button" className="button" onClick={() => input.current?.click()}><FileUp aria-hidden /> Open file</button>
          <button type="button" className="button" onClick={() => replace(example)}>Load example</button>
          <button type="button" className="button button-ghost" onClick={() => replace('')} disabled={!source}>Clear</button>
        </div>
      </div>
      {typeof source === 'string' ? <TextField workspaceName="CSV source" id={id} className="data-editor" spellCheck={false} autoCapitalize="off"
        value={source} onValueChange={replace} placeholder="Paste tabular data, or choose a file." /> :
        <p className="csv-file"><strong>{source.name}</strong><span>{Math.ceil(source.size / 1024)} KiB · File staged in this tab</span></p>}
      <p className="data-muted">UTF-8 · Up to 2 MiB · CSV, TSV, semicolon or pipe-separated · Nothing uploads</p>
      <div className="data-options">
        <label className="data-label">Delimiter <select value={options.delimiter} onChange={e => adjust('delimiter', e.currentTarget.value as QualityOptions['delimiter'])}>
          <option value="auto">Auto-detect</option><option value=",">Comma</option><option value=";">Semicolon</option><option value={'\t'}>Tab</option><option value="|">Pipe</option>
        </select></label>
        <label className="data-check"><input type="checkbox" checked={options.header} onChange={e => adjust('header', e.currentTarget.checked)} /> First row contains headings</label>
        {mode === 'duplicates' && <label className="data-label">Keep <select value={options.keep} onChange={e => adjust('keep', e.currentTarget.value as QualityOptions['keep'])}>
          <option value="first">First occurrence</option><option value="last">Last occurrence</option>
        </select></label>}
        {(mode === 'profile' || mode === 'missing') && <label className="data-label">Count as missing <select value={options.missing} onChange={e => adjust('missing', e.currentTarget.value as QualityOptions['missing'])}>
          <option value="empty">Empty or absent only</option><option value="whitespace">Include whitespace-only</option><option value="markers">Include N/A and null markers</option>
        </select></label>}
      </div>
      {mode === 'clean' && <div className="data-options" aria-label="Cleaning options">
        <label className="data-check"><input type="checkbox" checked={options.trimCells} onChange={e => adjust('trimCells', e.currentTarget.checked)} /> Trim leading and trailing spaces</label>
        <label className="data-check"><input type="checkbox" checked={options.dropBlankRows} onChange={e => adjust('dropBlankRows', e.currentTarget.checked)} /> Remove blank rows</label>
        <label className="data-check"><input type="checkbox" checked={options.dropBlankColumns} onChange={e => adjust('dropBlankColumns', e.currentTarget.checked)} /> Remove blank columns</label>
        <label className="data-check"><input type="checkbox" checked={options.normalizeHeadings} disabled={!options.header} onChange={e => adjust('normalizeHeadings', e.currentTarget.checked)} /> Normalize headings and make them unique</label>
        <label className="data-check"><input type="checkbox" checked={options.removeDuplicates} onChange={e => adjust('removeDuplicates', e.currentTarget.checked)} /> Remove duplicate rows</label>
        <label className="data-label">Rename column <select value={options.renameColumn} disabled={!columns.length || !options.header} onChange={e => adjust('renameColumn', Number(e.currentTarget.value))}>
          {columns.map((column, index) => <option value={index} key={index}>{column || `Column ${index + 1}`}</option>)}
          {!columns.length && <option value={0}>Run once to read columns</option>}
        </select><input type="text" value={options.renameHeadings[options.renameColumn] ?? ''} disabled={!columns.length || !options.header} placeholder="New heading" aria-label="New column heading" onChange={e => { const next = [...options.renameHeadings]; next[options.renameColumn] = e.currentTarget.value; adjust('renameHeadings', next) }} /></label>
        <label className="data-label">Split column <select value={options.splitColumn} disabled={!columns.length} onChange={e => adjust('splitColumn', Number(e.currentTarget.value))}>
          <option value={-1}>Do not split</option>{columns.map((column, index) => <option value={index} key={index}>{column || `Column ${index + 1}`}</option>)}
        </select><input type="text" value={options.splitSeparator} disabled={!columns.length || options.splitColumn < 0} placeholder="Separator" aria-label="Split separator" onChange={e => adjust('splitSeparator', e.currentTarget.value)} /></label>
        <label className="data-label">Convert column <select value={options.convertColumn} disabled={!columns.length} onChange={e => adjust('convertColumn', Number(e.currentTarget.value))}>
          <option value={-1}>Do not convert</option>{columns.map((column, index) => <option value={index} key={index}>{column || `Column ${index + 1}`}</option>)}
        </select></label>
        <label className="data-label">Convert to <select value={options.convertType} disabled={!columns.length || options.convertColumn < 0} onChange={e => adjust('convertType', e.currentTarget.value as CsvSettings['convertType'])}>
          <option value="number">Number</option><option value="date">ISO date</option><option value="boolean">Boolean</option>
        </select></label>
        {options.convertColumn >= 0 && options.convertType === 'date' && <p className="data-muted">Slash dates are read as month/day/year. A date without a time zone keeps its written time and is marked Z.</p>}
      </div>}
      {mode === 'chart' && <div className="data-options" aria-label="Chart settings">
        {options.chartType !== 'histogram' && <label className="data-label">{options.chartType === 'scatter' ? 'X axis' : 'Category column'} <select value={options.chartCategory} disabled={!columns.length} onChange={e => adjust('chartCategory', Number(e.currentTarget.value))}>
          {(options.chartType === 'scatter' ? valueColumns : columns.map((_column, index) => index)).map(index => <option value={index} key={index}>{columns[index] || `Column ${index + 1}`}</option>)}
          {!columns.length && <option value={0}>Run once to detect columns</option>}
        </select></label>}
        <label className="data-label">{options.chartType === 'scatter' ? 'Y axis' : options.chartType === 'histogram' ? 'Numeric column' : 'Value'} <select value={options.chartValue} disabled={!columns.length} onChange={e => adjust('chartValue', Number(e.currentTarget.value))}>
          {!['histogram', 'scatter'].includes(options.chartType) && <option value={-1}>Count rows</option>}
          {valueColumns.map(index => <option value={index} key={index}>{columns[index]}</option>)}
        </select></label>
        {options.chartValue >= 0 && !['histogram', 'scatter'].includes(options.chartType) && <label className="data-label">Calculation <select value={options.chartAggregation} onChange={e => adjust('chartAggregation', e.currentTarget.value as CsvSettings['chartAggregation'])}>
          <option value="sum">Sum</option><option value="average">Average</option>
        </select></label>}
        <label className="data-label">Chart type <select value={options.chartType} onChange={e => setChartType(e.currentTarget.value as QualityOptions['chartType'])}>
          <option value="bar">Bar</option><option value="line">Line</option><option value="histogram">Histogram</option><option value="scatter">Scatter</option><option value="pie">Pie</option>
        </select></label>
      </div>}
      {(mode !== 'clean' && mode !== 'chart') && <label className="data-check"><input type="checkbox" checked={options.protect} onChange={e => adjust('protect', e.currentTarget.checked)} /> Escape formula-like cells in exported CSV</label>}
      {mode === 'clean' && <label className="data-check"><input type="checkbox" checked={options.protect} onChange={e => adjust('protect', e.currentTarget.checked)} /> Escape formula-like cells in cleaned CSV</label>}
      <div className="button-row">
        <button className="button button-primary" type="button" disabled={!source || busy} onClick={run}>
          {mode === 'duplicates' ? 'Find duplicates' : mode === 'missing' ? 'Find missing values' : mode === 'clean' ? 'Clean CSV' : mode === 'chart' ? (columns.length ? 'Build chart' : 'Read columns') : 'Analyze columns'}
        </button>
        {busy && <button className="button" type="button" onClick={() => { invalidate(); setNotice('Processing cancelled.') }}>Cancel</button>}
      </div>
      {error && <p className="data-error" role="alert">{error}</p>}
    </section>
    <section className="tool-panel data-results" aria-label="CSV results">
      <div className="data-bar"><h2>Results</h2></div>
      <p className="data-muted">{intro[mode]}</p>
      <p className="data-message" role="status">{busy ? 'Processing locally…' : notice || (result ? 'Processing complete.' : '')}</p>
      {result ? <>
        {result.chart && <ChartPreview data={result.chart} svgRef={chartRef} />}
        <dl className="csv-metrics" data-count={result.groupCount === undefined ? 3 : 4}>
          <div><dt>Data rows</dt><dd>{result.rowCount.toLocaleString()}</dd></div>
          <div><dt>Columns</dt><dd>{result.columnCount.toLocaleString()}</dd></div>
          <div><dt>{mode === 'duplicates' ? 'Repeated rows' : mode === 'missing' || mode === 'profile' ? 'Missing cells' : mode === 'clean' ? 'Rows removed' : 'Rows plotted'}</dt><dd>{(mode === 'clean' ? result.matches + (result.duplicatesRemoved ?? 0) : result.matches).toLocaleString()}</dd></div>
          {result.groupCount !== undefined && <div><dt>{mode === 'clean' ? 'Blank columns removed' : mode === 'chart' ? 'Categories' : 'Repeated groups'}</dt><dd>{(mode === 'clean' ? result.groupCount : mode === 'chart' ? result.groupCount : result.groupCount).toLocaleString()}</dd></div>}
        </dl>
        {mode === 'duplicates' && <p className="data-muted">Preview shows the rows that will be kept. Matches are case-sensitive. Absent fields differ from explicit empty fields.</p>}
        {mode === 'profile' && <p className="data-muted">Mean and population standard deviation use floating-point arithmetic. Numeric stats apply only to fully numeric columns; non-finite or out-of-range values are not coerced.</p>}
        {mode === 'clean' && <p className="data-muted">Review the complete export before using it. {result.matches} blank rows, {result.duplicatesRemoved ?? 0} duplicate rows, and {result.groupCount ?? 0} blank columns were removed.</p>}
        {result.preview.length > 0 && <div className="data-table-frame" tabIndex={0} role="region" aria-label="Scrollable CSV results">
          <table className="data-table"><thead><tr>{result.headings.map((label, i) => <th key={i} scope="col">{label}</th>)}</tr></thead>
            <tbody>{result.preview.map((row, i) => <tr key={i}>{result.headings.map((_label, j) => <td key={j}><span title={row[j]}>{row[j] ?? '—'}</span></td>)}</tr>)}</tbody></table>
        </div>}
        <p className="data-muted">Preview: {result.preview.length} of {result.itemCount.toLocaleString()} {mode === 'profile' || mode === 'missing' ? 'column summaries' : mode === 'chart' ? result.chart?.type === 'scatter' ? 'plotted points' : result.chart?.type === 'histogram' ? 'bins' : 'chart groups' : 'rows'}. Long cells and wide tables may be shortened on screen only.</p>
        <div className="button-row">
          {result.chart && <button className="button" type="button" onClick={downloadSvg}><Download aria-hidden /> Download SVG chart</button>}
          <button className="button button-primary" type="button" onClick={() => output(false)}><Download aria-hidden /> Download {mode === 'duplicates' ? 'cleaned CSV' : mode === 'clean' ? 'CSV' : mode === 'chart' ? 'chart data CSV' : 'CSV report'}</button>
          {onOutput && <button className="button" type="button" onClick={() => output(true)}><ArrowUpRight aria-hidden /> Open result in another tool</button>}
        </div>
      </> : <div className="empty-state">Open a file, paste data or load the example to get started.</div>}
    </section>
  </div>
}
