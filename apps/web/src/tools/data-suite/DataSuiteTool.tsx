import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css'
import { useEffect, useState, type ChangeEvent } from 'react'
import { Copy, Download } from 'lucide-react'
import {
  computeStats, csvRecords, csvToJsonText, decryptBytesAesGcm, diffJson, encryptBytesAesGcm,
  flattenNode, inferJsonSchema, jsonObjectsToCsv, jsonToSqlInsert, mergeCsvColumns, parseCsvSimple, percentile, rowsToSqlInsert,
  sortFilterCsv, sortNode, splitCsvColumn, unescapeJson, unflattenNode, validateCsvRows
} from './data-suite-core'
import { decodeText, detectDelimiter, formatJson, parseJson, serializeCsv, type Delimiter, type JsonValue } from '../data/data-core'
import { fromPlain, queryJsonPath, toPlain } from './json-path'

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const TREE_LIMIT = 200
function JsonTree({ name, node, depth = 0 }: { name: string; node: JsonValue; depth?: number }) {
  const [open, setOpen] = useState(depth === 0)
  if (node.kind !== 'array' && node.kind !== 'object') return <div style={{ overflowWrap: 'anywhere' }}><strong>{name === '' ? '""' : name}</strong>: <code>{formatJson(node, 0)}</code></div>
  const count = node.kind === 'array' ? node.items.length : node.entries.length
  const children = !open ? [] : node.kind === 'array' ? node.items.slice(0, TREE_LIMIT).map((value, index) => [String(index), value] as const) : node.entries.slice(0, TREE_LIMIT)
  return <details open={open} onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open) }}><summary>{name === '' ? '""' : name} {node.kind === 'array' ? `[${count}]` : `{${count}}`}</summary>
    <div style={{ paddingLeft: '1rem' }}>{children.map(([key, value], index) => <JsonTree key={`${key}-${index}`} name={key} node={value} depth={depth + 1} />)}
      {open && count > TREE_LIMIT && <p className="muted">First {TREE_LIMIT} of {count.toLocaleString()} entries. The output below has all of them.</p>}</div>
  </details>
}

const formatBytes = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KiB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${(bytes / 1024 ** 3).toFixed(2)} GiB`
const formatNumber = (value: number | undefined) => value === undefined ? 'Needs 2+ values' : String(Number(value.toPrecision(10)))
const localPath = (file: File) => file.webkitRelativePath || file.name
const jsonExamples: Record<string, string> = {
  'json-unescape': '"{\\"name\\":\\"Ada\\",\\"note\\":\\"line one\\\\nline two\\"}"',
  'json-unflatten': '{"user.name":"Ada","user.role":"Engineer","active":true,"scores[0]":95,"scores[1]":98}',
  'json-to-csv': '[{"name":"Ada","role":"Engineer","score":95},{"name":"Grace","role":"Architect","score":98}]',
  'json-to-sql': '[{"name":"Ada","role":"Engineer","score":95},{"name":"Grace","role":null,"score":98}]',
}

export default function DataSuiteTool({ toolId, files: incomingFiles, onOutput }: { toolId: string; files?: File[]; onOutput?: (file: File) => void }) {
  const [csvIn, setCsvIn] = useState(toolId === 'csv-split-column' ? 'name,role,score\nAda Lovelace,Engineer,95\nGrace Hopper,Architect,98' : 'name,role,score\nAda,Engineer,95\nGrace,Architect,98\nLinus,Maintainer,92')
  const [jsonIn, setJsonIn] = useState(jsonExamples[toolId] ?? '{"user":{"name":"Ada","role":"Engineer"},"active":true,"scores":[95,98]}')
  const [jsonB, setJsonB] = useState('{"user":{"name":"Ada","role":"Principal"},"active":true}')
  const [jsonPath, setJsonPath] = useState('$.user.name')
  const [numsIn, setNumsIn] = useState('12, 18, 21, 24, 29, 31, 45, 52')
  const [delim, setDelim] = useState(';')
  const [sortColumn, setSortColumn] = useState(0)
  const [sortDescending, setSortDescending] = useState(false)
  const [filterColumn, setFilterColumn] = useState(-1)
  const [filterText, setFilterText] = useState('')
  const [splitColumn, setSplitColumn] = useState(0)
  const [splitSeparator, setSplitSeparator] = useState(' ')
  const [mergeFirst, setMergeFirst] = useState(0)
  const [mergeSecond, setMergeSecond] = useState(1)
  const [mergeSeparator, setMergeSeparator] = useState(' ')
  const [mockRows, setMockRows] = useState(8)
  const [mockFormat, setMockFormat] = useState<'json' | 'csv' | 'sql'>(toolId === 'mock-csv' ? 'csv' : 'json')
  const [percent, setPercent] = useState('90')
  const [tableName, setTableName] = useState(toolId === 'json-to-sql' ? 'records' : 'imported_table')
  const [detectTypes, setDetectTypes] = useState(false)
  const [protect, setProtect] = useState(true)
  const [showPass, setShowPass] = useState(false)
  const [busy, setBusy] = useState(false)
  const [passphrase, setPassphrase] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const incoming = incomingFiles?.[0]
  useEffect(() => {
    if (!incoming) return
    if (['encrypt-file', 'decrypt-file', 'folder-inspector'].includes(toolId)) {
      setFiles(incomingFiles ?? [])
      return
    }
    let active = true
    void readLocal(incoming).then(text => {
      if (!active) return
      if (toolId.startsWith('csv-')) setCsvIn(text)
      else if (toolId.startsWith('json-')) setJsonIn(text)
      else setNumsIn(text)
      setError('')
    }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Could not read this file.') })
    return () => { active = false }
  }, [incoming, incomingFiles, toolId])

  async function readLocal(file: File) {
    if (file.size > 2 * 1024 * 1024) throw new Error('Choose a file no larger than 2 MiB.')
    return decodeText(await file.arrayBuffer())
  }
  const openInto = (setter: (text: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    void readLocal(file).then(text => { setter(text); setError(''); setStatus('') })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not read this file.'))
  }
  const edit = (setter: (text: string) => void) => (text: string) => { setter(text); setError(''); setStatus('') }
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setStatus('Copied to clipboard.') }
    catch { setStatus('Clipboard access is unavailable. Select the text or download it instead.') }
  }

  if (toolId === 'encrypt-file' || toolId === 'decrypt-file') {
    const runCrypto = async () => {
      if (!files.length || !passphrase) { setError('Select a file and enter a passphrase.'); return }
      setError(''); setStatus(''); setBusy(true)
      try {
        const bytes = new Uint8Array(await files[0].arrayBuffer())
        const out = toolId === 'encrypt-file' ? await encryptBytesAesGcm(bytes, passphrase) : await decryptBytesAesGcm(bytes, passphrase)
        const name = toolId === 'encrypt-file' ? `${files[0].name}.enc` : files[0].name.replace(/\.enc$/, '') || 'decrypted.bin'
        downloadBlob(new Blob([out.buffer as ArrayBuffer], { type: 'application/octet-stream' }), name)
        setStatus(`${toolId === 'encrypt-file' ? 'Encrypted' : 'Decrypted'} ${files[0].name} with AES-256-GCM locally.`)
      } catch (e) {
        setError((e instanceof Error && e.message) || 'This file could not be processed.')
      } finally { setBusy(false) }
    }
    return (
      <div className="form-stack">
        <label className="field">Choose local file<input type="file" onChange={e => { setFiles(Array.from(e.target.files ?? [])); setError(''); setStatus('') }} /></label>
        {files[0] && <p className="muted">Selected: {files[0].name} ({formatBytes(files[0].size)})</p>}
        <label className="field">Passphrase<input type={showPass ? 'text' : 'password'} autoComplete="off" value={passphrase} onChange={e => { setPassphrase(e.target.value); setError('') }} placeholder="Strong passphrase" /></label>
        <label><input type="checkbox" checked={showPass} onChange={e => setShowPass(e.target.checked)} /> Show passphrase</label>
        {toolId === 'encrypt-file'
          ? <p className="muted">Keep the passphrase safe: it is never stored, and the file cannot be recovered without it. Open the result with Decrypt File.</p>
          : <p className="muted">Opens .enc files made with Encrypt File. Other encrypted formats are not supported.</p>}
        {error && <p className="intake-error" role="alert">{error}</p>}
        <div className="button-row"><button type="button" className="button button-primary" disabled={busy} onClick={() => void runCrypto()}><Download size={15} /> {busy ? 'Working…' : toolId === 'encrypt-file' ? 'Encrypt & download' : 'Decrypt & download'}</button></div>
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'folder-inspector') {
    const total = files.reduce((s, f) => s + f.size, 0)
    const types = new Map<string, { count: number; size: number }>()
    for (const file of files) {
      const type = /[^.]\.([^.]+)$/.exec(file.name)?.[1].toLowerCase() ?? '(no extension)'
      const entry = types.get(type) ?? { count: 0, size: 0 }
      types.set(type, { count: entry.count + 1, size: entry.size + file.size })
    }
    const folders = new Set(files.map(file => file.webkitRelativePath.split('/').slice(0, -1).join('/')).filter(Boolean)).size
    const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 10)
    const listing = () => serializeCsv([['Path', 'Bytes', 'Type', 'Modified'], ...files.map(f => [localPath(f), String(f.size), f.type, new Date(f.lastModified).toISOString()])], ',', true)
    const pick = (event: ChangeEvent<HTMLInputElement>) => { setFiles(Array.from(event.target.files ?? [])); setStatus('') }
    return (
      <div className="form-stack">
        <label className="field">Choose a folder<input type="file" multiple {...{ webkitdirectory: '' }} onChange={pick} /></label>
        <label className="field">Or choose files<input type="file" multiple onChange={pick} /></label>
        {files.length > 0 ? (
          <>
            <div className="utility-stats" role="status">
              <div><span>Files</span><strong>{files.length.toLocaleString()}</strong></div>
              {folders > 0 && <div><span>Folders with files</span><strong>{folders.toLocaleString()}</strong></div>}
              <div><span>Total size</span><strong>{formatBytes(total)}</strong></div>
              <div><span>File types</span><strong>{types.size}</strong></div>
            </div>
            <strong>By type</strong>
            <ul>{[...types].sort((a, b) => b[1].size - a[1].size).slice(0, 20).map(([type, entry]) => <li key={type}>{type}: {entry.count.toLocaleString()} {entry.count === 1 ? 'file' : 'files'}, {formatBytes(entry.size)}</li>)}</ul>
            <strong>Largest files</strong>
            <ol>{largest.map((file, index) => <li key={index} style={{ overflowWrap: 'anywhere' }}>{localPath(file)}, {formatBytes(file.size)}</li>)}</ol>
            <div className="button-row"><button type="button" className="button button-primary" onClick={() => downloadBlob(new Blob([listing()], { type: 'text/csv;charset=utf-8' }), 'folder-listing.csv')}><Download size={15} /> Download file list (CSV)</button></div>
          </>
        ) : <p className="muted">Only names, sizes, types and dates are read. Empty folders are not reported by browsers.</p>}
      </div>
    )
  }

  if (toolId === 'statistics-calculator' || toolId === 'standard-deviation' || toolId === 'percentile-calculator') {
    let out: ReturnType<typeof computeStats> | null = null
    let chosen: number | undefined
    let err = ''
    try {
      const tokens = numsIn.split(/[\s,;[\]]+/).filter(Boolean)
      const bad = tokens.find(token => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token))
      if (bad) throw new Error(`"${bad.slice(0, 40)}" is not a number. Separate values with commas, spaces or line breaks.`)
      const nums = tokens.map(Number)
      out = computeStats(nums)
      if (toolId === 'percentile-calculator') chosen = percentile([...nums].sort((a, b) => a - b), percent.trim() ? Number(percent) : NaN)
    } catch (e) { err = e instanceof Error ? e.message : 'Invalid numbers' }
    const cell = (label: string, value: string) => <div key={label}><span>{label}</span><strong style={{ overflowWrap: 'anywhere' }}>{value}</strong></div>
    return (
      <div className="form-stack">
        <TextField label="Numbers (comma or space separated)" rows={3} value={numsIn} onValueChange={edit(setNumsIn)} />
        {toolId === 'percentile-calculator' && <label className="field">Percentile (0 to 100)<input type="number" min={0} max={100} step="any" value={percent} onChange={e => setPercent(e.target.value)} /></label>}
        {error || err ? <p className="intake-error" role="alert">{error || err}</p> : out && (
          <div className="utility-stats" role="status">
            {chosen !== undefined && cell(`Percentile ${Number(percent)}`, formatNumber(chosen))}
            {cell('Count', String(out.count))}
            {toolId === 'statistics-calculator' && cell('Sum', formatNumber(out.sum))}
            {toolId !== 'percentile-calculator' && cell('Mean', formatNumber(out.mean))}
            {cell('Median', formatNumber(out.median))}
            {toolId !== 'percentile-calculator' && <>
              {cell('Std dev (sample)', formatNumber(out.sampleStdDev))}
              {cell('Std dev (population)', formatNumber(out.stdDev))}
              {cell('Variance (sample)', formatNumber(out.sampleVariance))}
              {cell('Variance (population)', formatNumber(out.variance))}
            </>}
            {toolId === 'statistics-calculator' && cell('Mode', out.modes.length ? out.modes.slice(0, 5).map(formatNumber).join(', ') + (out.modes.length > 5 ? '…' : '') : 'None')}
            {cell('Min / Max', `${formatNumber(out.min)} / ${formatNumber(out.max)}`)}
            {toolId !== 'standard-deviation' && cell('P25 / P75 / P95', `${formatNumber(out.p25)} / ${formatNumber(out.p75)} / ${formatNumber(out.p95)}`)}
          </div>
        )}
        {toolId !== 'standard-deviation' && <p className="muted">Percentiles interpolate between neighbouring values, like PERCENTILE.INC in spreadsheets.</p>}
        {toolId !== 'percentile-calculator' && <p className="muted">Use the sample figures when your numbers are a sample of a larger group; use population when they are the whole group.</p>}
      </div>
    )
  }

  if (toolId === 'mock-csv' || toolId === 'mock-data-generator') {
    const names = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing', 'Katherine Johnson', 'Linus Torvalds', 'Margaret Hamilton']
    const roles = ['Engineer', 'Designer', 'Analyst', 'Architect', 'Founder']
    const items = Array.from({ length: mockRows }, (_, i) => ({
      id: i + 1,
      name: names[i % names.length],
      email: `user${i + 1}@example.com`,
      role: roles[i % roles.length],
      score: 70 + ((i * 13) % 30),
    }))
    const out = mockFormat === 'csv'
      ? ['id,name,email,role,score', ...items.map(r => `${r.id},${r.name},${r.email},${r.role},${r.score}`)].join('\n')
      : mockFormat === 'sql' ? jsonToSqlInsert('people', fromPlain(items)) : JSON.stringify(items, null, 2)
    return (
      <div className="form-stack">
        <label className="field">Rows ({mockRows})<input type="range" min={1} max={500} value={mockRows} onChange={e => setMockRows(Number(e.target.value))} /></label>
        {toolId === 'mock-data-generator' && <label className="field">Format<select value={mockFormat} onChange={e => setMockFormat(e.target.value as typeof mockFormat)}><option value="json">JSON</option><option value="csv">CSV</option><option value="sql">SQL INSERT</option></select></label>}
        <TextField label="Generated mock data" format={mockFormat === 'json' ? 'json' : 'text'} readOnly rows={8} value={out} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(out)}><Copy size={15} /> Copy</button>
          <button type="button" className="button" onClick={() => downloadBlob(new Blob([out], { type: 'text/plain;charset=utf-8' }), `mock-data.${mockFormat}`)}><Download size={15} /> Download</button></div>
        <p className="muted" role="status">{status}</p>
      </div>
    )
  }

  if (toolId.startsWith('csv-')) {
    let rows: string[][] = [], out = '', csvError = ''
    try {
      const inputDelimiter = detectDelimiter(csvIn)
      rows = toolId === 'csv-validator' ? parseCsvSimple(csvIn, inputDelimiter) : csvRecords(csvIn, inputDelimiter)
      if (!csvIn.trim()) throw new Error('Paste CSV data or open a file.')
      if (toolId === 'csv-to-json') out = csvToJsonText(rows, detectTypes)
      else if (toolId === 'csv-to-sql') {
        if (rows.length < 2) throw new Error('Add at least one data row below the headings.')
        out = rowsToSqlInsert(tableName, rows[0], rows.slice(1))
      }
      else if (toolId === 'csv-delimiter-converter') out = serializeCsv(rows, delim as Delimiter, protect)
      else if (toolId === 'csv-sort-filter') out = serializeCsv(sortFilterCsv(rows, sortColumn, sortDescending, filterText, filterColumn), ',', protect)
      else if (toolId === 'csv-merge-columns') out = serializeCsv(mergeCsvColumns(rows, mergeFirst, mergeSecond, mergeSeparator), ',', protect)
      else if (toolId === 'csv-split-column') out = serializeCsv(splitCsvColumn(rows, splitColumn, splitSeparator), ',', protect)
      else if (toolId === 'csv-validator') {
        const problems = validateCsvRows(rows)
        out = problems.length ? problems.join('\n') : `Valid CSV: ${rows.length} rows and ${rows[0].length} columns.`
      } else out = serializeCsv(rows, ',', protect)
    } catch (e) { csvError = e instanceof Error ? e.message : 'Invalid CSV' }
    const headers = rows[0] ?? []
    const columnOptions = headers.map((name, i) => <option key={i} value={i}>{name || `Column ${i + 1}`}</option>)
    const extension = toolId === 'csv-to-json' ? 'json' : toolId === 'csv-to-sql' ? 'sql' : toolId === 'csv-validator' ? 'txt' : toolId === 'csv-delimiter-converter' && delim === '\t' ? 'tsv' : 'csv'

    return (
      <div className="form-stack">
        <label className="field">Open CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={openInto(setCsvIn)} /></label>
        <TextField label="CSV input" rows={5} value={csvIn} onValueChange={edit(setCsvIn)} />
        {toolId === 'csv-delimiter-converter' && <label className="field">Target delimiter<select value={delim} onChange={e => setDelim(e.target.value)}><option value=",">Comma (,)</option><option value=";">Semicolon (;)</option><option value={'\t'}>Tab (TSV)</option><option value="|">Pipe (|)</option></select></label>}
        {toolId === 'csv-sort-filter' && <>
          <label className="field">Sort by<select value={sortColumn} onChange={e => setSortColumn(Number(e.target.value))}><option value={-1}>Original order</option>{columnOptions}</select></label>
          <label className="field">Sort order<select value={sortDescending ? 'descending' : 'ascending'} onChange={e => setSortDescending(e.target.value === 'descending')}><option value="ascending">Ascending</option><option value="descending">Descending</option></select></label>
          <label className="field">Filter column<select value={filterColumn} onChange={e => setFilterColumn(Number(e.target.value))}><option value={-1}>Any column</option>{columnOptions}</select></label>
          <label className="field">Contains<input type="text" value={filterText} onChange={e => setFilterText(e.target.value)} /></label>
        </>}
        {toolId === 'csv-split-column' && <>
          <label className="field">Column to split<select value={splitColumn} onChange={e => setSplitColumn(Number(e.target.value))}>{columnOptions}</select></label>
          <label className="field">Split separator<input type="text" value={splitSeparator} onChange={e => setSplitSeparator(e.target.value)} /></label>
        </>}
        {toolId === 'csv-merge-columns' && <>
          <label className="field">First column<select value={mergeFirst} onChange={e => setMergeFirst(Number(e.target.value))}>{columnOptions}</select></label>
          <label className="field">Second column<select value={mergeSecond} onChange={e => setMergeSecond(Number(e.target.value))}>{columnOptions}</select></label>
          <label className="field">Join with<input type="text" value={mergeSeparator} onChange={e => setMergeSeparator(e.target.value)} /></label>
        </>}
        {toolId === 'csv-to-sql' && <label className="field">Table name<input type="text" value={tableName} onChange={e => setTableName(e.target.value)} /></label>}
        {toolId === 'csv-to-sql' && <p className="muted">Values are quoted as standard SQL text. Column and table names keep letters, digits and underscores only.</p>}
        {toolId === 'csv-to-json' && <label><input type="checkbox" checked={detectTypes} onChange={e => setDetectTypes(e.target.checked)} /> Convert numbers, true/false and empty cells (codes such as 007 stay text)</label>}
        {!['csv-to-json', 'csv-to-sql', 'csv-validator'].includes(toolId) && <label><input type="checkbox" checked={protect} onChange={e => setProtect(e.target.checked)} /> Escape formula-like cells for spreadsheets</label>}
        {(error || csvError) && <p className="intake-error" role="alert">{error || csvError}</p>}
        {!csvError && <>
          <TextField label="Result" format={toolId === 'csv-to-json' ? 'json' : 'text'} readOnly rows={6} value={out} />
          <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(out)}><Copy size={15} /> Copy result</button>
            <button type="button" className="button" onClick={() => downloadBlob(new Blob([out], { type: 'text/plain;charset=utf-8' }), `result.${extension}`)}><Download size={15} /> Download result</button>
            {onOutput && <button type="button" className="button" onClick={() => onOutput(new File([out], `result.${extension}`, { type: 'text/plain;charset=utf-8' }))}>Open result in another tool</button>}</div>
          <p className="muted" role="status">{status}</p>
        </>}
      </div>
    )
  }

  // JSON tools
  let out = '', err = '', note = ''
  let viewer: JsonValue | null = null
  try {
    if (toolId === 'json-escape') out = JSON.stringify(jsonIn)
    else if (toolId === 'json-unescape') out = unescapeJson(jsonIn)
    else {
      if (!jsonIn.trim()) throw new Error('Paste JSON or open a file.')
      const node = parseJson(jsonIn)
      if (toolId === 'json-validator') out = 'Valid JSON.'
      else if (toolId === 'json-viewer') { viewer = node; out = formatJson(node, 2) }
      else if (toolId === 'json-minifier') out = formatJson(node, 0)
      else if (toolId === 'json-path') {
        const matches = queryJsonPath(toPlain(node), jsonPath)
        note = `${matches.length.toLocaleString()} ${matches.length === 1 ? 'match' : 'matches'}`
        out = formatJson(fromPlain(matches), 2)
      }
      else if (toolId === 'json-flatten') out = formatJson(flattenNode(node), 2)
      else if (toolId === 'json-unflatten') out = formatJson(unflattenNode(node), 2)
      else if (toolId === 'json-sort-keys') out = formatJson(sortNode(node), 2)
      else if (toolId === 'json-schema') out = JSON.stringify({ $schema: 'http://json-schema.org/draft-07/schema#', ...inferJsonSchema(JSON.parse(formatJson(node, 0))) }, null, 2)
      else if (toolId === 'json-to-csv') {
        out = jsonObjectsToCsv(jsonIn, protect)
        if (!out) throw new Error('There are no fields to export. Use an object or an array of objects.')
      }
      else if (toolId === 'json-to-sql') out = jsonToSqlInsert(tableName, node)
      else if (toolId === 'json-diff') {
        let second: JsonValue
        try { second = parseJson(jsonB) } catch (e) { throw new Error(`Second JSON: ${e instanceof Error ? e.message : 'invalid'}`) }
        out = diffJson(node, second).join('\n') || 'No differences found.'
      } else out = formatJson(node, 2)
    }
  } catch (e) { err = e instanceof Error ? e.message : 'Invalid JSON' }

  const extension = toolId === 'json-to-csv' ? 'csv' : toolId === 'json-to-sql' ? 'sql' : ['json-diff', 'json-unescape', 'json-validator'].includes(toolId) ? 'txt' : 'json'
  return (
    <div className="form-stack">
      <label className="field">Open JSON file<input type="file" accept=".json,.txt,application/json,text/plain" onChange={openInto(setJsonIn)} /></label>
      <TextField label={toolId === 'json-unescape' ? 'Escaped string' : toolId === 'json-escape' ? 'Text to escape' : 'JSON input'} format={toolId === 'json-unescape' || toolId === 'json-escape' ? 'text' : 'json'} rows={5} value={jsonIn} onValueChange={edit(setJsonIn)} />
      {toolId === 'json-diff' && <TextField label="Second JSON" format="json" rows={4} value={jsonB} onValueChange={edit(setJsonB)} />}
      {toolId === 'json-diff' && <p className="muted">+ added, - removed, ~ changed. Object key order is ignored; array items are compared by position.</p>}
      {(toolId === 'json-flatten' || toolId === 'json-unflatten') && <p className="muted">Paths use dots and [index]. A dot or bracket inside a key is written with a backslash.</p>}
      {toolId === 'json-to-sql' && <label className="field">Table name<input type="text" value={tableName} onChange={e => setTableName(e.target.value)} /></label>}
      {toolId === 'json-to-csv' && <label><input type="checkbox" checked={protect} onChange={e => setProtect(e.target.checked)} /> Escape formula-like cells for spreadsheets</label>}
      {toolId === 'json-path' && <><label className="field">JSONPath query<input value={jsonPath} onChange={e => setJsonPath(e.target.value)} placeholder="$.store.book[*].title" /></label><p className="muted">Supports properties, array indexes, wildcards, recursive names, and simple comparisons such as <code>$.items[?(@.price &lt; 10)]</code>.</p></>}
      {(error || err) ? <p className="intake-error" role="alert">{error || err}</p> : (
        <>
          {note && <p className="muted" role="status">{note}</p>}
          {viewer && <div aria-label="JSON tree"><JsonTree name="$" node={viewer} /></div>}
          <TextField label="Output" format={['json-to-csv','json-to-sql','json-unescape','json-diff','json-validator'].includes(toolId) ? 'text' : 'json'} readOnly rows={6} value={out} />
          <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(out)}><Copy size={15} /> Copy</button>
            <button type="button" className="button" onClick={() => downloadBlob(new Blob([out], { type: 'text/plain;charset=utf-8' }), `result.${extension}`)}><Download size={15} /> Download result</button>
            {onOutput && <button type="button" className="button" onClick={() => onOutput(new File([out], `result.${extension}`, { type: 'text/plain;charset=utf-8' }))}>Open result in another tool</button>}
          </div>
          <p className="muted" role="status">{status}</p>
        </>
      )}
    </div>
  )
}
