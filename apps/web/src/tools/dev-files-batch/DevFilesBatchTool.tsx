import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import '../utility-workbench.css'
import { useEffect, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { zipSync } from 'fflate'
import {
  calcCidr, chmodToSymbolic, compareSemver, curlToFetch, decodeHtmlEntities,
  detectMagicBytes, encodeHtmlEntities, envToJson, formatHexDump,
  formatSql, formatXml, HTTP_STATUSES, inspectUnicode, jsonToEnv, MIME_TABLE, queryJsonPath
} from './dev-files-core'
import { parseJsonLossless, stringifyJsonLossless } from '../dev-suite/json-text'
import type { SqlEscapes } from '../dev-suite/sql'
import { xmlError } from '../dev-suite/xml'
import { attempt, CopyButton, ErrorNote, fieldGrid, NumberField, Output, saveBlob, Stats } from '../dev-suite/ui'
import { CronResult } from './CronResult'

async function sha256Hex(file: File): Promise<string> {
  let data: ArrayBuffer
  try { data = await file.arrayBuffer() } catch { throw new Error(`${file.name} could not be read. It may have moved, or be too large for this browser.`) }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), b => b.toString(16).padStart(2, '0')).join('')
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const power = Math.min(4, Math.floor(Math.log2(bytes) / 10))
  return `${(bytes / 1024 ** power).toFixed(1)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][power]}`
}

/** Runs file work for the current selection only, dropping results from an earlier one. */
function useFileResult<T>(files: File[], work: (files: File[]) => Promise<T>): { value?: T; error: string; busy: boolean } {
  const [state, setState] = useState<{ value?: T; error: string; busy: boolean }>({ error: '', busy: false })
  useEffect(() => {
    if (!files.length) { setState({ error: '', busy: false }); return }
    let current = true
    setState({ error: '', busy: true })
    work(files).then(value => { if (current) setState({ value, error: '', busy: false }) },
      e => { if (current) setState({ error: e instanceof Error && e.message ? e.message : 'The file could not be read.', busy: false }) })
    return () => { current = false }
    // `work` only reads its argument.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files])
  return state
}

function FileInput({ label, multiple = false, onChange }: { label: string; multiple?: boolean; onChange: (files: File[]) => void }) {
  return <label className="field">{label}<input type="file" multiple={multiple} onChange={e => onChange(Array.from(e.target.files ?? []))} /></label>
}

function FileState({ error, busy }: { error: string; busy: boolean }) {
  return <>{busy && <p role="status">Reading…</p>}{error && <ErrorNote>{error}</ErrorNote>}</>
}

const HEX_PAGE = 1024
function HexViewer({ incoming }: { incoming: File[] }) {
  const [files, setFiles] = useState(incoming)
  const [page, setPage] = useState(0)
  const file = files[0]
  const [view, setView] = useState({ dump: '', error: '' })
  useEffect(() => {
    if (!file) return
    let current = true
    const start = page * HEX_PAGE
    file.slice(start, start + HEX_PAGE).arrayBuffer().then(b => { if (current) setView({ dump: formatHexDump(new Uint8Array(b), HEX_PAGE, start), error: '' }) },
      () => { if (current) setView({ dump: '', error: 'This file could not be read.' }) })
    return () => { current = false }
  }, [file, page])
  const pages = file ? Math.max(1, Math.ceil(file.size / HEX_PAGE)) : 0
  return <div className="form-stack">
    <FileInput label="Choose a local file (1 KiB shown at a time)" onChange={next => { setFiles(next); setPage(0); setView({ dump: '', error: '' }) }} />
    {view.error && <ErrorNote>{view.error}</ErrorNote>}
    {file && file.size === 0 && <p role="status">{file.name} is empty.</p>}
    {file && view.dump && <div>
      <p role="status">{file.name} · {file.size.toLocaleString()} bytes · part {(page + 1).toLocaleString()} of {pages.toLocaleString()}</p>
      <pre className="intake-preview" tabIndex={0} aria-label="Hex dump" style={{ maxHeight: 380, maxWidth: '100%', overflow: 'auto', whiteSpace: 'pre', fontFamily: 'var(--mono)' }}>{view.dump}</pre>
      <div className="button-row">
        <button type="button" className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <button type="button" className="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
        <CopyButton value={view.dump} label="Copy this part" />
        <TextWorkspaceAction name="Hex dump" value={view.dump} />
      </div>
    </div>}
  </div>
}

function Lookup({ mime }: { mime: boolean }) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase().replace(mime ? /^\*?\.(?=\w)/ : /^$/, '')
  const rows: [string, string, string][] = mime
    ? MIME_TABLE.filter(row => !q || row.some(text => text.toLowerCase().includes(q))).map(([ext, type, about]) => [ext, `.${ext} · ${about}`, type])
    : HTTP_STATUSES.filter(([code, name, about]) => !q || `${code} ${name} ${about}`.toLowerCase().includes(q) || (/^[1-5]xx$/.test(q) && String(code)[0] === q[0])).map(([code, name, about]) => [String(code), `${code} · ${name}`, about])
  return <div className="form-stack">
    <label className="field">{mime ? 'Filter by extension, MIME, or name' : 'Search status code or keyword'}<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={mime ? 'e.g. pdf, image/webp, font' : 'e.g. 429, 4xx, redirect'} /></label>
    {rows.length ? <Stats small rows={rows.map(([, label, value]) => [label, value])} /> : <p role="status">Nothing matches “{query.trim()}”.</p>}
  </div>
}

function SizeAnalyzer({ incoming }: { incoming: File[] }) {
  const [files, setFiles] = useState(incoming)
  const sorted = [...files].sort((a, b) => b.size - a.size)
  const total = sorted.reduce((sum, f) => sum + f.size, 0)
  return <div className="form-stack">
    <FileInput label="Choose multiple files" multiple onChange={setFiles} />
    {sorted.length > 0 && <>
      <Stats rows={[['Files', sorted.length.toLocaleString()], ['Total size', formatSize(total)], ['Largest', sorted[0].name]]} />
      <ul className="intake-files">
        {sorted.map((f, i) => <li key={i}><span style={{ fontFamily: 'var(--mono)' }}>{total > 0 ? `${((f.size / total) * 100).toFixed(1)}%` : '0%'}</span><div className="intake-file-name"><strong>{f.name}</strong><small>{formatSize(f.size)} · {f.size.toLocaleString()} bytes</small></div><span /></li>)}
      </ul>
    </>}
  </div>
}

async function findDuplicates(files: File[]) {
  const groups = new Map<string, File[]>()
  const sizes = new Map<number, number>()
  for (const file of files) sizes.set(file.size, (sizes.get(file.size) ?? 0) + 1)
  // One at a time, and only for sizes that repeat, so large files do not all sit in memory together.
  for (const [index, file] of files.entries()) {
    const key = sizes.get(file.size)! > 1 ? await sha256Hex(file) : `only-${index}`
    groups.set(key, [...(groups.get(key) ?? []), file])
  }
  return [...groups].map(([hash, group]) => ({ hash, files: group }))
}

function DuplicateFinder({ incoming }: { incoming: File[] }) {
  const [files, setFiles] = useState(incoming)
  const { value, error, busy } = useFileResult(files, findDuplicates)
  const duplicates = value?.filter(g => g.files.length > 1) ?? []
  const wasted = duplicates.reduce((sum, g) => sum + g.files[0].size * (g.files.length - 1), 0)
  return <div className="form-stack">
    <FileInput label="Choose multiple files to compare by SHA-256" multiple onChange={setFiles} />
    <FileState error={error} busy={busy} />
    {files.length === 1 && <p className="muted">Choose at least two files.</p>}
    {value && files.length > 1 && <>
      <Stats rows={[['Scanned files', String(files.length)], ['Duplicate groups', String(duplicates.length)], ['Different contents', String(value.length)], ['Space in extra copies', formatSize(wasted)]]} />
      {!duplicates.length && <p role="status">No duplicates. Every file is different.</p>}
    </>}
    {duplicates.map(g => <div key={g.hash} className="tool-panel" style={{ padding: '.85rem' }}>
      <strong>Duplicate group ({g.files.length} files · SHA-256 {g.hash.slice(0, 12)}…)</strong>
      <p className="muted" style={{ margin: '.35rem 0 0', overflowWrap: 'anywhere' }}>{g.files.map(f => f.webkitRelativePath || f.name).join(', ')}</p>
    </div>)}
  </div>
}

async function firstDifference(a: File, b: File): Promise<number> {
  const shared = Math.min(a.size, b.size), chunk = 4 * 1024 * 1024
  for (let at = 0; at < shared; at += chunk) {
    const [x, y] = await Promise.all([a, b].map(async f => new Uint8Array(await f.slice(at, Math.min(at + chunk, shared)).arrayBuffer())))
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return at + i
  }
  return shared
}

function FileCompare({ incoming }: { incoming: File[] }) {
  const [first, setFirst] = useState<File | undefined>(incoming[0])
  const [second, setSecond] = useState<File | undefined>(incoming[1])
  const [pair, setPair] = useState<File[]>([])
  useEffect(() => setPair(first && second ? [first, second] : []), [first, second])
  const { value, error, busy } = useFileResult(pair, async ([a, b]) => {
    const h1 = await sha256Hex(a), h2 = await sha256Hex(b)
    return { h1, h2, offset: h1 === h2 ? -1 : await firstDifference(a, b) }
  })
  return <div className="form-stack">
    <div style={fieldGrid}>
      <FileInput label="First file" onChange={files => setFirst(files[0])} />
      <FileInput label="Second file" onChange={files => setSecond(files[0])} />
    </div>
    {(first || second) && !(first && second) && <p role="status">{(first ?? second)!.name} is ready. Choose the {first ? 'second' : 'first'} file.</p>}
    <FileState error={error} busy={busy} />
    {value && first && second && <Stats small rows={[
      ['Result', value.offset < 0 ? 'Identical (exact match)' : 'Different'],
      ...(value.offset >= 0 ? [['First difference', `Byte ${value.offset.toLocaleString()} (0x${value.offset.toString(16)})`] as [string, string]] : []),
      [`First: ${first.name}`, `${first.size.toLocaleString()} bytes`], [`Second: ${second.name}`, `${second.size.toLocaleString()} bytes`],
      ['SHA-256, first', value.h1], ['SHA-256, second', value.h2],
    ]} />}
  </div>
}

function BatchRename({ incoming }: { incoming: File[] }) {
  const [files, setFiles] = useState(incoming)
  const [prefix, setPrefix] = useState('renamed_')
  const [suffix, setSuffix] = useState('')
  const [numbered, setNumbered] = useState(true)
  const [start, setStart] = useState('1')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const first = Number(start), width = Math.max(2, String(first + files.length - 1).length)
  const renamed = files.map((file, i) => {
    const dot = file.name.lastIndexOf('.')
    const base = dot > 0 ? file.name.slice(0, dot) : file.name, ext = dot > 0 ? file.name.slice(dot) : ''
    return { file, name: `${prefix}${base}${suffix}${numbered ? `_${String(first + i).padStart(width, '0')}` : ''}${ext}` }
  })
  // eslint-disable-next-line no-control-regex
  const illegal = /[\\/:*?"<>|\x00-\x1f]/.test(prefix + suffix)
  const lower = renamed.map(r => r.name.toLowerCase()), clash = renamed.find((_, i) => lower.indexOf(lower[i]) !== i)
  const problem = illegal ? 'Prefix and suffix cannot contain \\ / : * ? " < > or |.' : numbered && (!Number.isInteger(first) || first < 0) ? 'Start numbering at 0 or a higher whole number.'
    : clash ? `Two files would both be named ${clash.name}. Turn numbering on.` : ''
  async function save() {
    setBusy(true); setError('')
    try {
      const entries: Record<string, [Uint8Array, { mtime: Date }]> = {}
      for (const r of renamed) entries[r.name] = [new Uint8Array(await r.file.arrayBuffer()), { mtime: new Date(Math.max(r.file.lastModified, Date.UTC(1980, 0, 2))) }]
      saveBlob(new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'renamed-files.zip')
    } catch { setError('The ZIP could not be created. The files may be too large for this browser.') }
    setBusy(false)
  }
  return <div className="form-stack">
    <FileInput label="Choose files to batch rename" multiple onChange={setFiles} />
    <div style={fieldGrid}>
      <label className="field">Prefix<input value={prefix} onChange={e => setPrefix(e.target.value)} /></label>
      <label className="field">Suffix (before extension)<input value={suffix} onChange={e => setSuffix(e.target.value)} /></label>
      {numbered && <NumberField label="Start number" min={0} value={start} onChange={setStart} />}
    </div>
    <label><input type="checkbox" checked={numbered} onChange={e => setNumbered(e.target.checked)} /> Add a number to each name</label>
    {problem && <ErrorNote>{problem}</ErrorNote>}
    {error && <ErrorNote>{error}</ErrorNote>}
    {renamed.length > 0 && <>
      {!problem && <ul className="intake-files">
        {renamed.map((r, i) => <li key={i}><span>{i + 1}</span><div className="intake-file-name"><strong>{r.name}</strong><small>was {r.file.name}</small></div><span /></li>)}
      </ul>}
      <div className="button-row"><button type="button" className="button button-primary" disabled={!!problem || busy} onClick={() => void save()}><Download size={15} aria-hidden="true" /> {busy ? 'Building ZIP…' : 'Download renamed ZIP'}</button></div>
    </>}
  </div>
}

function TypeDetector({ incoming }: { incoming: File[] }) {
  const [files, setFiles] = useState(incoming)
  const { value, error, busy } = useFileResult(files, list => Promise.all(list.map(async f => ({ name: f.name, ...detectMagicBytes(new Uint8Array(await f.slice(0, 4096).arrayBuffer())) }))))
  return <div className="form-stack">
    <FileInput label="Choose files to inspect magic bytes" multiple onChange={setFiles} />
    <FileState error={error} busy={busy} />
    {value?.map((r, i) => {
      const dot = r.name.lastIndexOf('.'), named = dot > 0 ? r.name.slice(dot + 1).toLowerCase() : ''
      const known = MIME_TABLE.find(([ext]) => ext === named)
      const mismatch = known && known[1] !== r.mime && !['bin', 'txt', 'json', 'xml', 'zip', 'doc', '—'].includes(r.ext)
      return <div key={i}>
        <Stats small rows={[['Filename', r.name], ['Detected type', r.type], ['MIME', r.mime], ['Suggested ext', r.ext === '—' ? '—' : `.${r.ext}`]]} />
        {mismatch && <p role="alert">The name ends in .{named}, but the contents look like {r.type}.</p>}
      </div>
    })}
    {value && <p className="muted">Text formats have no signature, so CSV, code and similar files are reported as plain text.</p>}
  </div>
}

const DATA_URL_LIMIT = 20 * 1024 * 1024
function readDataUrl([file]: File[]) {
  if (file.size > DATA_URL_LIMIT) return Promise.reject(new Error('Choose a file no larger than 20 MiB. Data URLs that long are not practical.'))
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    // Browsers return just "data:" for an empty file.
    reader.onload = () => resolve(file.size ? String(reader.result) : `data:${file.type || 'application/octet-stream'};base64,`)
    reader.onerror = () => reject(new Error('This file could not be read.'))
    reader.readAsDataURL(file)
  })
}

function DataUrlTool({ incoming }: { incoming: File[] }) {
  const [files, setFiles] = useState(incoming)
  const { value, error, busy } = useFileResult(files, readDataUrl)
  return <div className="form-stack">
    <FileInput label="Choose a file to encode to Base64 Data URL" onChange={setFiles} />
    <FileState error={error} busy={busy} />
    {value && <>
      <TextField label={`Data URL (${value.length.toLocaleString()} chars)`} readOnly rows={5} value={value} />
      <div className="button-row"><CopyButton primary value={value} label="Copy Data URL" /><CopyButton value={value.slice(value.indexOf(',') + 1)} label="Copy Base64 only" /></div>
    </>}
  </div>
}

function CronTool() {
  const [cron, setCron] = useState('*/15 9-17 * * 1-5')
  return <div className="form-stack">
    <label className="field">5-field Cron expression<input value={cron} spellCheck={false} onChange={e => setCron(e.target.value)} placeholder="*/15 9-17 * * 1-5" /></label>
    <CronResult expression={cron} fields />
    <p className="muted">When both day fields are restricted, cron runs if either one matches. Shortcuts such as @daily and names such as MON or JAN also work.</p>
  </div>
}

function ChmodTool() {
  const [mode, setMode] = useState('755')
  const { value, error } = attempt(() => chmodToSymbolic(mode))
  const digits = value?.octal.slice(-3) ?? '', special = value && value.octal.length === 4 ? value.octal[0] : ''
  const toggle = (group: number, bit: number) => setMode(special + Array.from(digits, (d, i) => i === group ? Number(d) ^ bit : d).join(''))
  return <div className="form-stack">
    <label className="field">Octal or symbolic mode (e.g. 755, 4755, rwxr-xr-x)<input maxLength={11} spellCheck={false} autoCapitalize="off" value={mode} onChange={e => setMode(e.target.value)} /></label>
    {error && <ErrorNote>{error}</ErrorNote>}
    {value && <>
      <div style={fieldGrid}>{['Owner', 'Group', 'Others'].map((who, group) => <fieldset key={who} style={{ minWidth: 0, border: '1px solid var(--line-mid)', borderRadius: 'var(--r)', padding: '.5rem .75rem' }}>
        <legend>{who}</legend>
        {([['Read', 4], ['Write', 2], ['Execute', 1]] as const).map(([name, bit]) => <label key={name} style={{ display: 'block' }}><input type="checkbox" checked={(Number(digits[group]) & bit) > 0} onChange={() => toggle(group, bit)} /> {name}</label>)}
      </fieldset>)}</div>
      <Stats rows={[['Octal', value.octal], ['Symbolic', value.symbolic], ['Command', value.command]]} />
      <div className="button-row"><CopyButton primary value={`chmod ${value.octal} `} label="Copy command" /></div>
    </>}
  </div>
}

function CidrCalculator() {
  const [cidr, setCidr] = useState('192.168.1.0/24')
  const { value, error } = attempt(() => calcCidr(cidr))
  return <div className="form-stack">
    <label className="field">IPv4 CIDR block<input value={cidr} onChange={e => setCidr(e.target.value)} placeholder="192.168.1.0/24" /></label>
    {error ? <ErrorNote>{error}</ErrorNote> : value && <Stats rows={[['Network', value.network], ['Broadcast', value.broadcast], ['Subnet mask', value.mask], ['Wildcard', value.wildcard], ['First host', value.firstHost], ['Last host', value.lastHost], ['Usable hosts', value.usable.toLocaleString()]]} />}
  </div>
}

function JsonPathTool({ text }: { text?: string }) {
  const [source, setSource] = useState('{"users":[{"name":"Ada","role":"admin"},{"name":"Linus","role":"dev"}]}')
  const [path, setPath] = useState('users[0].name')
  useEffect(() => { if (text !== undefined) setSource(text) }, [text])
  const { value, error } = attempt(() => {
    const found = queryJsonPath(parseJsonLossless(source), path)
    return found === undefined ? 'No match' : stringifyJsonLossless(found)
  })
  return <div className="form-stack">
    <label className="field">Path query<input value={path} spellCheck={false} autoCapitalize="off" onChange={e => setPath(e.target.value)} placeholder="users[0].name" /></label>
    <p className="muted">Supports $, .name, [&apos;name&apos;], [0], [-1], [0:2], [*], .. and simple filters such as users[?(@.role==&apos;dev&apos;)].name</p>
    <TextField label="JSON document" format="json" rows={6} value={source} onValueChange={setSource} />
    <Output label="Query result" format="json" rows={5} value={value} error={error} />
  </div>
}

function SqlFormatter() {
  const [source, setSource] = useState('SELECT id, name, email FROM users INNER JOIN teams ON users.team_id = teams.id WHERE active = 1 ORDER BY name LIMIT 25')
  const [mode, setMode] = useState<'format' | 'minify'>('format')
  const [escapes, setEscapes] = useState<SqlEscapes>('auto')
  const { value, error } = attempt(() => formatSql(source, mode === 'minify', escapes))
  return <div className="form-stack">
    <TextField label="SQL input" rows={5} value={source} onValueChange={setSource} />
    <div style={fieldGrid}>
      <label className="field">Output style<select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="format">Formatted</option><option value="minify">Minified, without comments</option></select></label>
      <label className="field">Backslashes in strings<select value={escapes} onChange={e => setEscapes(e.target.value as SqlEscapes)}><option value="auto">Ask when it matters</option><option value="standard">Ordinary characters (standard SQL)</option><option value="backslash">Escapes (MySQL)</option></select></label>
    </div>
    <Output label={mode === 'format' ? 'Formatted SQL' : 'Minified SQL'} rows={10} value={value} error={error} fileName="query.sql" />
    <p className="muted">Only whitespace and the case of clause keywords change. The SQL is not checked for errors.</p>
  </div>
}

function XmlFormatter({ text }: { text?: string }) {
  const [source, setSource] = useState('<paperclip><tool id="1">XML Formatter</tool><local>true</local></paperclip>')
  useEffect(() => { if (text !== undefined) setSource(text) }, [text])
  const { value, error } = attempt(() => {
    const problem = xmlError(source)
    if (problem) throw new Error(problem)
    return formatXml(source)
  })
  return <div className="form-stack">
    <TextField label="XML source" format="xml" rows={6} value={source} onValueChange={setSource} />
    <Output label="Validated XML" format="xml" rows={9} value={value} error={error} fileName="formatted.xml" />
  </div>
}

function EntityTool({ text }: { text?: string }) {
  const [source, setSource] = useState('<div class="card">5 & 10 > 3</div>')
  useEffect(() => { if (text !== undefined) setSource(text) }, [text])
  const encoded = encodeHtmlEntities(source), decoded = decodeHtmlEntities(source)
  return <div className="form-stack">
    <TextField label="Input text / HTML" format="html" rows={4} value={source} onValueChange={setSource} />
    <TextField label="Encoded entities" readOnly rows={3} value={encoded} />
    <div className="button-row"><CopyButton value={encoded} label="Copy encoded" /></div>
    <TextField label="Decoded text" readOnly rows={3} value={decoded} />
    <div className="button-row"><CopyButton value={decoded} label="Copy decoded" /></div>
  </div>
}

function CurlTool() {
  const [source, setSource] = useState(`curl -X POST https://api.example.com/v1/items -H "Content-Type: application/json" -d '{"name":"Paperclip"}'`)
  const { value, error } = attempt(() => curlToFetch(source))
  return <div className="form-stack">
    <TextField label="cURL command" rows={4} value={source} onValueChange={setSource} />
    <Output label="JavaScript fetch()" format="javascript" rows={9} value={value} error={error} />
  </div>
}

function EnvTool({ text }: { text?: string }) {
  const [source, setSource] = useState('APP_NAME=Paperclip\nPORT=3001\nLOCAL_ONLY="true"')
  const [mode, setMode] = useState<'env2json' | 'json2env'>('env2json')
  useEffect(() => { if (text !== undefined) { setSource(text); setMode(/^\s*\{/.test(text) ? 'json2env' : 'env2json') } }, [text])
  const { value, error } = attempt(() => mode === 'env2json' ? JSON.stringify(envToJson(source), null, 2) : jsonToEnv(source))
  return <div className="form-stack">
    <label className="field">Direction
      <select value={mode} onChange={e => { setMode(e.target.value as typeof mode); if (value) setSource(value) }}>
        <option value="env2json">.env → JSON</option>
        <option value="json2env">JSON → .env</option>
      </select>
    </label>
    <TextField label="Input" format={mode === 'json2env' ? 'json' : 'text'} rows={6} value={source} onValueChange={setSource} />
    <Output format={mode === 'env2json' ? 'json' : 'text'} rows={6} value={value} error={error} fileName={mode === 'env2json' ? 'env.json' : 'converted.env'} />
    <p className="muted">Values stay text. ${'{NAME}'} references are kept as written, not expanded.</p>
  </div>
}

function SemverTool() {
  const [a, setA] = useState('2.4.1')
  const [b, setB] = useState('2.10.0')
  const { value, error } = attempt(() => compareSemver(a, b))
  return <div className="form-stack">
    <div style={fieldGrid}>
      <label className="field">Version A<input value={a} onChange={e => setA(e.target.value)} /></label>
      <label className="field">Version B<input value={b} onChange={e => setB(e.target.value)} /></label>
    </div>
    {error ? <ErrorNote>{error}</ErrorNote> : value && <Stats small rows={[['Comparison', `${a.trim()} is ${value.relation} ${b.trim()}`], ['Next patch after A', value.nextPatch], ['Next minor after A', value.nextMinor], ['Next major after A', value.nextMajor]]} />}
    <p className="muted">Follows SemVer 2.0: 1.0.0-beta comes before 1.0.0, and build metadata after + is ignored.</p>
  </div>
}

function UnicodeInspector() {
  const [text, setText] = useState('Paperclip 📎 €')
  const rows = inspectUnicode(text), total = Array.from(text).length
  return <div className="form-stack">
    <label className="field">Text to inspect (up to 100 code points)<input value={text} onChange={e => setText(e.target.value)} /></label>
    {rows.length ? <Stats rows={rows.map(r => [`${r.codePoint} · UTF-8 ${r.utf8}`, r.label])} /> : <p role="status">Type or paste some text.</p>}
    {total > rows.length && <p role="status">Showing the first {rows.length} of {total.toLocaleString()} code points.</p>}
  </div>
}

const TEXT_FILES = new Set(['json-path-tester', 'xml-formatter', 'html-entity-converter', 'env-to-json'])
const NO_FILES: File[] = []

export default function DevFilesBatchTool({ toolId, files = NO_FILES }: { toolId: string; files?: File[] }) {
  const [text, setText] = useState<string>()
  const [fileError, setFileError] = useState('')
  const file = files[0]
  useEffect(() => {
    if (!file || !TEXT_FILES.has(toolId)) return
    let current = true
    setFileError('')
    if (file.size > 5 * 1024 * 1024) { setFileError('Choose a text file no larger than 5 MB.'); return }
    file.arrayBuffer().then(buffer => new TextDecoder('utf-8', { fatal: true }).decode(buffer))
      .then(value => { if (current) setText(value) }, () => { if (current) setFileError('This file is not UTF-8 text.') })
    return () => { current = false }
  }, [file, toolId])
  // Remounting on a new selection from the page lets each tool start from those files.
  const key = files.map(f => `${f.name}:${f.size}:${f.lastModified}`).join('|')
  const views: Record<string, () => ReactNode> = {
    'hex-viewer': () => <HexViewer key={key} incoming={files} />,
    'mime-type-lookup': () => <Lookup mime />,
    'http-status-lookup': () => <Lookup mime={false} />,
    'file-size-analyzer': () => <SizeAnalyzer key={key} incoming={files} />,
    'duplicate-file-finder': () => <DuplicateFinder key={key} incoming={files} />,
    'file-compare': () => <FileCompare key={key} incoming={files} />,
    'batch-rename-preview': () => <BatchRename key={key} incoming={files} />,
    'file-type-detector': () => <TypeDetector key={key} incoming={files} />,
    'base64-file-converter': () => <DataUrlTool key={key} incoming={files} />,
    'cron-explainer': () => <CronTool />,
    'chmod-calculator': () => <ChmodTool />,
    'cidr-subnet-calculator': () => <CidrCalculator />,
    'json-path-tester': () => <JsonPathTool text={text} />,
    'sql-formatter': () => <SqlFormatter />,
    'xml-formatter': () => <XmlFormatter text={text} />,
    'html-entity-converter': () => <EntityTool text={text} />,
    'curl-to-fetch': () => <CurlTool />,
    'env-to-json': () => <EnvTool text={text} />,
    'semver-comparator': () => <SemverTool />,
    'unicode-inspector': () => <UnicodeInspector />,
  }
  const view = Object.hasOwn(views, toolId) ? views[toolId] : undefined
  return <>
    {fileError && <ErrorNote>{fileError}</ErrorNote>}
    {view ? view() : <p role="alert">This tool is not available.</p>}
  </>
}
