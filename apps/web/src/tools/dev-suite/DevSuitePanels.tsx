import { TextField } from '../../components/text-workspace/TextField'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Play, RefreshCw } from 'lucide-react'
import DOMPurify from 'dompurify'
import { generateNanoId, generateRsaKeyPairPem, generateSshRsaKeyPair, inspectJwt, ipRangeToCidrs, signJwtHs256, splitIpv4Subnet, buildSqlInClause, buildSqlInsert } from './dev-suite-core'
import { generateSecretKey } from '../studio-extras/extras-core'
import { CronResult } from '../dev-files-batch/CronResult'
import { branchName, buildClamp, commitMessage, generateHttpCode, generateMockJson, type HttpTarget } from './generators'
import { readExif, type ExifRow } from './exif'
import { runInSandbox, type SandboxResult } from './js-sandbox'
import { diffLines } from './diff'
import { attempt, CopyButton, DownloadButton, ErrorNote, fieldGrid, NumberField, Output, saveBlob, Stats, toNumber } from './ui'

const message = (e: unknown, fallback: string) => e instanceof Error && e.message ? e.message : fallback

// Keys whose default action would scroll the page, open quick find or leave it. Tab and shortcuts keep working.
const SCROLL_KEYS = new Set([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', '/', "'", 'F1', 'F3', 'F7', 'F10', 'Alt', 'Backspace'])

export function KeyboardTester() {
  const [last, setLast] = useState<{ key: string; code: string; keyCode: number; location: string; repeat: boolean; mods: string } | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
      if (SCROLL_KEYS.has(e.key) && !(target?.closest('button, a, summary') && e.key === ' ')) e.preventDefault()
      const mods = [e.ctrlKey && 'Ctrl', e.shiftKey && 'Shift', e.altKey && 'Alt', e.metaKey && 'Meta'].filter(Boolean).join(' + ') || 'None'
      setLast({ key: e.key === ' ' ? 'Space' : e.key, code: e.code || 'Not reported', keyCode: e.keyCode, location: ['Standard', 'Left', 'Right', 'Numpad'][e.location] ?? String(e.location), repeat: e.repeat, mods })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return <div className="form-stack" data-every-key>
    <p className="muted">Press any key to inspect its event. Keys typed into a text box are ignored, and shortcuts reserved by the browser or system may not arrive.</p>
    <Stats rows={[['event.key', last?.key ?? '—'], ['event.code', last?.code ?? '—'], ['keyCode (legacy)', String(last?.keyCode ?? '—')], ['Location', last?.location ?? '—'], ['Held down', last ? last.repeat ? 'Yes' : 'No' : '—'], ['Modifiers', last?.mods ?? '—']]} />
  </div>
}

function readUserAgent(ua: string): [string, string][] {
  const version = (pattern: RegExp) => pattern.exec(ua)?.[1]
  const browsers: [string, RegExp][] = [['Edge', /Edg(?:e|A|iOS)?\/([\d.]+)/], ['Opera', /(?:OPR|Opera)\/([\d.]+)/], ['Samsung Internet', /SamsungBrowser\/([\d.]+)/], ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/], ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/], ['Safari', /Version\/([\d.]+).*Safari/]]
  const browser = browsers.find(([, pattern]) => pattern.test(ua))
  const os = /iPhone|iPad|iPod/.test(ua) ? `iOS ${version(/OS ([\d_]+)/)?.replace(/_/g, '.') ?? ''}`
    : /Android/.test(ua) ? `Android ${version(/Android ([\d.]+)/) ?? ''}` : /Windows NT 10/.test(ua) ? 'Windows 10 or 11' : /Windows/.test(ua) ? 'Windows'
      : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Not recognized'
  const engine = /(?:iPhone|iPad|iPod)/.test(ua) ? 'WebKit' : /Chrome\//.test(ua) ? 'Blink' : /Gecko\//.test(ua) ? 'Gecko' : /AppleWebKit/.test(ua) ? 'WebKit' : 'Not recognized'
  const device = /bot|crawl|spider|slurp/i.test(ua) ? 'Bot' : /iPad|Tablet|Android(?!.*Mobile)/.test(ua) ? 'Tablet or TV' : /Mobi|iPhone/.test(ua) ? 'Phone' : 'Desktop'
  return [['Browser', browser ? `${browser[0]} ${version(browser[1])}` : 'Not recognized'], ['Operating system', os.trim()], ['Engine', engine], ['Device', device]]
}

export function BrowserInfo({ inspectAgent }: { inspectAgent: boolean }) {
  const [, refresh] = useState(0)
  const [agent, setAgent] = useState(navigator.userAgent)
  useEffect(() => {
    const update = () => refresh(n => n + 1)
    const events = ['resize', 'online', 'offline'] as const
    events.forEach(name => window.addEventListener(name, update))
    return () => events.forEach(name => window.removeEventListener(name, update))
  }, [])
  if (inspectAgent) {
    const rows = readUserAgent(agent)
    return <div className="form-stack">
      <TextField label="User agent (yours, or paste another)" rows={3} value={agent} onValueChange={setAgent} />
      {agent.trim() ? <Stats small rows={rows} /> : <ErrorNote>Paste a user agent string.</ErrorNote>}
      <p className="muted">User agents are self-reported and often frozen or imitated, so treat this as a hint.</p>
      <div className="button-row"><CopyButton primary value={agent} label="Copy user agent" />
        {agent !== navigator.userAgent && <button type="button" className="button" onClick={() => setAgent(navigator.userAgent)}>Use mine</button>}</div>
    </div>
  }
  const info = {
    userAgent: navigator.userAgent, languages: [...navigator.languages], timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    viewport: `${window.innerWidth}x${window.innerHeight}`, screen: `${window.screen.width}x${window.screen.height}`,
    devicePixelRatio: window.devicePixelRatio, hardwareConcurrency: navigator.hardwareConcurrency || null,
    touchPoints: navigator.maxTouchPoints, cookiesEnabled: navigator.cookieEnabled, online: navigator.onLine,
  }
  return <div className="form-stack">
    <Stats small rows={[
      ['User agent', info.userAgent], ['Languages', info.languages.join(', ')], ['Time zone', info.timeZone], ['Viewport', info.viewport.replace('x', ' × ')],
      ['Screen', info.screen.replace('x', ' × ')], ['Device pixel ratio', `${Number(info.devicePixelRatio.toFixed(3))}x`], ['CPU threads', String(info.hardwareConcurrency ?? 'Not reported')],
      ['Touch points', String(info.touchPoints)], ['Cookies', info.cookiesEnabled ? 'Enabled' : 'Disabled'], ['Online', info.online ? 'Yes' : 'Offline'],
    ]} />
    <div className="button-row"><CopyButton primary value={JSON.stringify(info, null, 2)} label="Copy JSON" /></div>
  </div>
}

export function KeyPairTool({ ssh }: { ssh: boolean }) {
  const [pair, setPair] = useState<{ publicKey: string; privateKey: string } | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  async function generate() {
    setBusy(true); setStatus('Generating a 2048-bit RSA key pair…')
    try {
      const next = ssh ? await generateSshRsaKeyPair() : await generateRsaKeyPairPem()
      setPair(next); setStatus('Generated on this device. The private key is not stored; save it before you leave.')
    } catch (e) { setStatus(message(e, 'Could not generate the key pair.')) }
    setBusy(false)
  }
  return <div className="form-stack">
    <div className="button-row"><button type="button" className="button button-primary" disabled={busy} onClick={() => void generate()}><RefreshCw size={15} aria-hidden="true" /> Generate 2048-bit RSA Key Pair</button></div>
    {status && <p className="muted" role="status">{status}</p>}
    {pair && <>
      <TextField label={ssh ? 'Public Key (OpenSSH)' : 'Public Key (PEM)'} readOnly rows={5} value={pair.publicKey} />
      <div className="button-row"><CopyButton value={pair.publicKey} label="Copy public key" /><DownloadButton value={pair.publicKey + '\n'} name={ssh ? 'id_rsa.pub' : 'public.pem'} label="Download public key" /></div>
      <TextField label="Private Key (PKCS#8 PEM)" readOnly rows={6} value={pair.privateKey} />
      <div className="button-row"><CopyButton value={pair.privateKey} label="Copy private key" /><DownloadButton value={pair.privateKey + '\n'} name={ssh ? 'id_rsa' : 'private.pem'} label="Download private key" /></div>
    </>}
  </div>
}

export function CidrTool({ range }: { range: boolean }) {
  const [input, setInput] = useState(range ? '192.168.1.0' : '10.0.0.0/24')
  const [end, setEnd] = useState('192.168.1.255')
  const [prefix, setPrefix] = useState('26')
  const { value, error } = attempt(() => (range ? ipRangeToCidrs(input, end) : splitIpv4Subnet(input, toNumber(prefix))).join('\n'))
  return <div className="form-stack">
    <label className="field">{range ? 'First IPv4 address' : 'Network and prefix'}<input value={input} onChange={e => setInput(e.target.value)} /></label>
    {range ? <label className="field">Last IPv4 address<input value={end} onChange={e => setEnd(e.target.value)} /></label>
      : <NumberField label="New prefix" min={0} max={32} value={prefix} onChange={setPrefix} />}
    <Output label={value ? `CIDR blocks (${value.split('\n').length.toLocaleString()})` : 'CIDR blocks'} value={value} error={error} fileName="cidr-blocks.txt" />
  </div>
}

export function JwtSigner() {
  const [input, setInput] = useState('{"sub":"1234567890","name":"Ada","role":"admin"}')
  const [secret, setSecret] = useState('paperclip-secret')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const reset = () => { setToken(''); setError('') }
  async function sign() {
    reset()
    try { setToken(await signJwtHs256(input, secret)) } catch (e) { setError(message(e, 'Invalid JSON payload.')) }
  }
  return <div className="form-stack">
    <TextField label="Payload JSON" format="json" rows={3} value={input} onValueChange={value => { setInput(value); reset() }} />
    <label className="field">HMAC Secret<input value={secret} autoComplete="off" spellCheck={false} onChange={e => { setSecret(e.target.value); reset() }} /></label>
    <div className="button-row"><button type="button" className="button button-primary" onClick={() => void sign()}>Sign JWT (HS256)</button></div>
    {(token || error) && <Output label="Signed JWT" rows={3} value={token} error={error} />}
    {token && <p className="muted" role="status">Signed on this device. The header is {'{"alg":"HS256","typ":"JWT"}'}.</p>}
  </div>
}

export function JwtInspector() {
  const [input, setInput] = useState('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSJ9.signature')
  const { value, error } = attempt(() => inspectJwt(input))
  return <div className="form-stack">
    <TextField label="JWT Token" rows={3} value={input} onValueChange={setInput} />
    <Output label="Decoded Header & Payload (signature not verified)" format="json" rows={9} value={value?.json} error={error} />
    {value && value.notes.length > 0 && <ul className="muted" role="status">{value.notes.map(note => <li key={note}>{note}</li>)}</ul>}
  </div>
}

export function ExifTool({ remover, incoming }: { remover: boolean; incoming?: File }) {
  const [file, setFile] = useState<File | undefined>(incoming)
  const [rows, setRows] = useState<ExifRow[] | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    setRows(null); setStatus(''); setError('')
    if (!file) return
    file.arrayBuffer().then(buffer => { const found = readExif(new Uint8Array(buffer)); if (current) setRows(found) })
      .catch(e => { if (current && !remover) setError(message(e, 'This image could not be read.')) })
    return () => { current = false }
  }, [file, remover])

  async function clean() {
    if (!file) return
    setError(''); setStatus('Re-encoding…')
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      try { await image.decode() } catch { throw new Error('This browser cannot open that image, so it could not be cleaned.') }
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      const target = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'image/png'
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, target, .92))
      if (!blob) throw new Error('This image is too large for the browser to re-encode.')
      // The encoder adds no metadata, but check the actual bytes before saying so.
      if (readExif(new Uint8Array(await blob.arrayBuffer())).length) throw new Error('The re-encoded image still held metadata, so it was not saved.')
      const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.slice(6)
      saveBlob(blob, `clean-${file.name.replace(/\.[^.]*$/, '')}.${extension}`)
      setStatus(`Saved a ${canvas.width}×${canvas.height} ${extension.toUpperCase()} copy without EXIF, GPS or other embedded metadata.`)
    } catch (e) { setStatus(''); setError(message(e, 'This image could not be cleaned.')) }
    finally { URL.revokeObjectURL(url) }
  }
  const text = rows?.map(row => `${row.label}: ${row.value}`).join('\n') ?? ''
  return <div className="form-stack">
    <label className="field">Choose image<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" onChange={e => setFile(e.target.files?.[0])} /></label>
    {file && <Stats small rows={[['File', file.name], ['Type', file.type || 'Unknown'], ['Size', `${(file.size / 1024).toFixed(1)} KiB`]]} />}
    {rows && (rows.length
      ? <><Stats small rows={rows.map(row => [row.label, row.value])} />{!remover && <div className="button-row"><CopyButton primary value={text} label="Copy metadata" /><DownloadButton value={text} name="exif.txt" /></div>}</>
      : <p role="status">No EXIF metadata was found in this image.</p>)}
    {remover && <>
      <p className="muted">The picture is re-encoded, which drops all metadata and applies its rotation. JPEG and WebP lose a little quality; animations keep only the first frame.</p>
      <div className="button-row"><button type="button" className="button button-primary" disabled={!file} onClick={() => void clean()}>Strip EXIF &amp; download</button></div>
    </>}
    {status && <p className="muted" role="status">{status}</p>}
    {error && <ErrorNote>{error}</ErrorNote>}
  </div>
}

export function RandomTool({ toolId }: { toolId: string }) {
  const nano = toolId === 'nanoid-generator', text = nano || toolId === 'random-string'
  const [length, setLength] = useState(nano ? '21' : '32')
  const [low, high] = nano ? [4, 64] : [8, 128]
  const make = (size: string) => {
    const n = toNumber(size)
    if (!Number.isInteger(n) || n < low || n > high) return ''
    return nano ? generateNanoId(n) : generateSecretKey(n, toolId === 'random-base64' ? 'base64' : text ? 'alnum' : 'hex')
  }
  const [value, setValue] = useState(() => make(length))
  return <div className="form-stack">
    <NumberField label={text ? `Length (${low}–${high} characters)` : `Random bytes (${low}–${high})`} min={low} max={high} value={length} onChange={next => { setLength(next); setValue(make(next)) }} />
    {value ? <label className="field">Generated value<input readOnly value={value} style={{ fontFamily: 'var(--mono)' }} onFocus={e => e.currentTarget.select()} /></label>
      : <ErrorNote>{`Choose a whole number from ${low} to ${high}.`}</ErrorNote>}
    <div className="button-row">
      <button type="button" className="button button-primary" disabled={!value} onClick={() => setValue(make(length))}><RefreshCw size={15} aria-hidden="true" /> Regenerate</button>
      <CopyButton value={value} />
    </div>
  </div>
}

const REGEX_LIMIT = 1500

/** Matching runs in a worker that is stopped when a pattern backtracks for too long, so the tab never freezes. */
export function RegexTool({ mode }: { mode: 'test' | 'extract' | 'split' }) {
  const [pattern, setPattern] = useState(mode === 'split' ? '\\s*[,;]\\s*' : mode === 'extract' ? '[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+' : '(\\w+)@(\\w+)\\.com')
  const [flags, setFlags] = useState('g')
  const [input, setInput] = useState(mode === 'split' ? 'alpha, beta;gamma ,delta' : 'Write to ada@example.com or grace@navy.com.')
  const [result, setResult] = useState({ output: '', error: '' })
  const [busy, setBusy] = useState(false)
  const worker = useRef<Worker | null>(null)
  useEffect(() => () => { worker.current?.terminate(); worker.current = null }, [])
  useEffect(() => {
    let timer = 0, active = true, job: Worker | null = null
    const stop = () => { job?.terminate(); if (worker.current === job) worker.current = null }
    const finish = (output: string, error = '') => { if (!active) return; window.clearTimeout(timer); active = false; setBusy(false); setResult({ output, error }) }
    const delay = window.setTimeout(() => {
      setBusy(true)
      const run = () => {
        timer = window.setTimeout(() => { stop(); finish('', 'This pattern took too long and was stopped. Nested repeats such as (a+)+ can backtrack for longer than you want to wait.') }, REGEX_LIMIT)
        job!.postMessage({ id: 1, mode, pattern, flags, input })
      }
      let ready = !!worker.current
      try { job = worker.current ??= new Worker(new URL('./regex.worker.ts', import.meta.url), { type: 'module' }) }
      catch { finish('', 'This browser could not start the regex worker.'); return }
      job.onmessage = ({ data }: MessageEvent<{ ready?: boolean; output?: string; error?: string }>) => {
        if (data.ready) { if (!ready && active) { ready = true; run() } } else finish(data.output ?? '', data.error)
      }
      job.onerror = () => { stop(); finish('', 'The regex worker could not load. Reload the page.') }
      if (ready) run()
    }, 150)
    return () => { window.clearTimeout(delay); window.clearTimeout(timer); if (active && job) stop(); active = false }
  }, [mode, pattern, flags, input])
  return <div className="form-stack">
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,3fr) 5rem', gap: '.5rem' }}>
      <label className="field">Pattern<input value={pattern} spellCheck={false} autoCapitalize="off" onChange={e => setPattern(e.target.value)} /></label>
      <label className="field">Flags<input value={flags} spellCheck={false} autoCapitalize="off" onChange={e => setFlags(e.target.value)} /></label>
    </div>
    <TextField label="Test string" rows={3} value={input} onValueChange={setInput} />
    <Output label={mode === 'split' ? 'Pieces (JSON)' : mode === 'extract' ? 'Matches, one per line' : 'Matches and groups'} rows={7} value={busy ? 'Matching…' : result.output} error={busy ? '' : result.error} />
  </div>
}

/** Sanitized markup in a shadow root, so its CSS cannot restyle this page. */
function MarkupPreview({ html, css }: { html: string; css: string }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!host.current) return
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' })
    const style = document.createElement('style'), content = document.createElement('div')
    style.textContent = css
    content.innerHTML = DOMPurify.sanitize(html, { FORCE_BODY: true, ADD_TAGS: ['style'] })
    root.replaceChildren(style, content)
  }, [html, css])
  // `contain` keeps position: fixed inside the box; links and forms must not leave the tool.
  const stay = (event: React.SyntheticEvent) => {
    if (event.type === 'submit' || (event.nativeEvent.composedPath()[0] as Element | undefined)?.closest?.('a')) event.preventDefault()
  }
  return <div ref={host} role="region" aria-label="Preview" onClick={stay} onSubmit={stay}
    style={{ minHeight: '8rem', padding: '1rem', overflow: 'auto', contain: 'layout paint', background: '#fff', color: '#111', border: '1px solid var(--line-mid)', borderRadius: 'var(--r)' }} />
}

export function MarkupPlayground({ withCss, initial }: { withCss: boolean; initial?: string }) {
  const [html, setHtml] = useState(withCss ? '<button class="card">Hover me</button>' : '<style>\n  h1 { color: rebeccapurple }\n</style>\n<h1>Hello</h1>\n<p>Edit this markup to update the preview.</p>')
  const [css, setCss] = useState('.card {\n  padding: 1rem 2rem;\n  border: 2px solid #2b2a27;\n  border-radius: 12px;\n  background: #ffe9d6;\n  transition: transform .2s;\n}\n.card:hover { transform: translateY(-4px) rotate(-1deg) }')
  useEffect(() => { if (initial !== undefined) setHtml(initial) }, [initial])
  return <div className="form-stack">
    <TextField label="HTML markup" format="html" rows={withCss ? 3 : 7} value={html} onValueChange={setHtml} />
    {withCss && <TextField label="CSS" format="css" rows={9} value={css} onValueChange={setCss} />}
    <MarkupPreview html={useDeferredValue(html)} css={useDeferredValue(withCss ? css : '')} />
    <p className="muted">{withCss ? 'Styles apply only inside the preview.' : 'Put CSS in a style tag. Scripts and event handlers are removed; use the JavaScript Playground to run code.'}</p>
    <div className="button-row"><CopyButton value={withCss ? `<style>\n${css}\n</style>\n${html}` : html} label="Copy code" /></div>
  </div>
}

export function JsPlayground() {
  const [code, setCode] = useState('const x = 6 * 7\nconsole.log("Paperclip JS:", x)\n\nconst names = ["Ada", "Grace"]\nreturn names.map(name => name.toUpperCase())')
  const [result, setResult] = useState<SandboxResult | null>(null)
  const [running, setRunning] = useState(false)
  const cancel = useRef<() => void>(() => {})
  useEffect(() => () => cancel.current(), [])
  function run() {
    cancel.current()
    setRunning(true); setResult(null)
    cancel.current = runInSandbox(code, next => { setRunning(false); setResult(next) })
  }
  return <div className="form-stack">
    <TextField label="JavaScript" format="javascript" rows={9} spellCheck={false} value={code} onValueChange={setCode} />
    <p className="muted">Runs in a separate worker with no page access and no network APIs, for up to 3 seconds. Use console.log() or return a value; await works too.</p>
    <div className="button-row"><button type="button" className="button button-primary" onClick={run}><Play size={15} aria-hidden="true" /> {running ? 'Run again' : 'Run'}</button><CopyButton value={result?.output ?? ''} label="Copy output" /></div>
    {running && <p role="status">Running…</p>}
    {result?.error && <ErrorNote>{result.error}</ErrorNote>}
    {result && (result.output || !result.error) && <TextField label="Console output" readOnly rows={6} value={result.output || 'Finished with no output.'} />}
  </div>
}

export function HttpCodeTool({ toolId }: { toolId: string }) {
  const [target, setTarget] = useState<HttpTarget>(toolId === 'axios-generator' ? 'axios' : toolId === 'curl-generator' ? 'curl' : toolId === 'httpie-generator' ? 'httpie' : 'fetch')
  const [method, setMethod] = useState('POST')
  const [url, setUrl] = useState('https://api.example.com/v1/users')
  const [body, setBody] = useState('{"name":"Ada"}')
  const bodyless = method === 'GET' || method === 'HEAD'
  const { value, error } = attempt(() => generateHttpCode(target, { method, url, body }))
  return <div className="form-stack">
    {toolId === 'http-client' && <>
      <p className="muted">This tool writes the request for you to run elsewhere. Paperclip never contacts other servers, so it cannot send it from here.</p>
      <label className="field">Code for<select value={target} onChange={e => setTarget(e.target.value as HttpTarget)}><option value="fetch">JavaScript fetch</option><option value="axios">Axios</option><option value="curl">cURL</option><option value="httpie">HTTPie</option></select></label>
    </>}
    <div style={{ display: 'grid', gridTemplateColumns: '7rem minmax(0,1fr)', gap: '.5rem' }}>
      <label className="field">Method<select value={method} onChange={e => setMethod(e.target.value)}>{['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(m => <option key={m}>{m}</option>)}</select></label>
      <label className="field">URL<input type="url" value={url} onChange={e => setUrl(e.target.value)} /></label>
    </div>
    <TextField label="JSON Body" format="json" rows={2} value={body} onValueChange={setBody} disabled={bodyless} />
    {bodyless && <p className="muted">{method} requests do not carry a body, so it is left out.</p>}
    <Output label="Generated code" format={target === 'curl' || target === 'httpie' ? 'text' : 'javascript'} rows={9} value={value} error={error} />
  </div>
}

const PHI = (1 + Math.sqrt(5)) / 2
const tidy = (value: number, digits = 4) => String(Number(value.toFixed(digits)))

export function SizeTool({ toolId }: { toolId: string }) {
  const [px, setPx] = useState(toolId === 'golden-ratio' ? '1000' : toolId === 'grid-calculator' ? '30' : '24')
  const [rem, setRem] = useState('1.5')
  const [base, setBase] = useState(toolId === 'grid-calculator' ? '8' : '16')
  const [range, setRange] = useState({ min: '16', max: '48', from: '320', to: '1280' })
  const [view, setView] = useState({ width: '1440', height: '900' })
  const size = toNumber(px), root = toNumber(base)
  const invalid = <ErrorNote>Enter numbers above 0.</ErrorNote>

  if (toolId === 'px-to-rem') {
    const changeBase = (next: string) => { setBase(next); const n = toNumber(px) / toNumber(next); if (toNumber(next) > 0 && Number.isFinite(n)) setRem(tidy(n)) }
    return <div className="form-stack">
      <div style={fieldGrid}>
        <NumberField label="Pixels (px)" step="any" value={px} onChange={next => { setPx(next); const n = toNumber(next) / root; setRem(root > 0 && Number.isFinite(n) ? tidy(n) : '') }} />
        <NumberField label="rem / em" step="any" value={rem} onChange={next => { setRem(next); const n = toNumber(next) * root; setPx(Number.isFinite(n) ? tidy(n) : '') }} />
        <NumberField label="Root or parent font size (px)" step="any" value={base} onChange={changeBase} />
      </div>
      {root > 0 && Number.isFinite(size) && rem !== '' ? <><Stats rows={[['rem', `${rem}rem`], ['em', `${rem}em`], ['px', `${px}px`], ['Percent', `${tidy(size / root * 100, 2)}%`]]} />
        <div className="button-row"><CopyButton primary value={`${rem}rem`} label="Copy rem" /><CopyButton value={`${px}px`} label="Copy px" /></div></> : <ErrorNote>Enter a size and a font size above 0.</ErrorNote>}
      <p className="muted">rem is relative to the root font size; em is relative to the parent element’s.</p>
    </div>
  }
  if (toolId === 'clamp-generator') {
    const { value, error } = attempt(() => buildClamp(toNumber(range.min), toNumber(range.max), toNumber(range.from), toNumber(range.to), root))
    return <div className="form-stack">
      <div style={fieldGrid}>
        <NumberField label="Minimum size (px)" step="any" value={range.min} onChange={min => setRange({ ...range, min })} />
        <NumberField label="Maximum size (px)" step="any" value={range.max} onChange={max => setRange({ ...range, max })} />
        <NumberField label="Narrow viewport (px)" value={range.from} onChange={from => setRange({ ...range, from })} />
        <NumberField label="Wide viewport (px)" value={range.to} onChange={to => setRange({ ...range, to })} />
        <NumberField label="Root font size (px)" step="any" value={base} onChange={setBase} />
      </div>
      <Output label="CSS clamp()" rows={2} value={value && `font-size: ${value};`} error={error} />
      <p className="muted">The size grows evenly from the narrow viewport to the wide one, then stops.</p>
    </div>
  }
  if (toolId === 'viewport-calculator') {
    const width = toNumber(view.width), height = toNumber(view.height)
    const units: [string, number][] = [['vw', width], ['vh', height], ['vmin', Math.min(width, height)], ['vmax', Math.max(width, height)]]
    return <div className="form-stack">
      <div style={fieldGrid}>
        <NumberField label="Size (px)" step="any" value={px} onChange={setPx} />
        <NumberField label="Viewport width (px)" value={view.width} onChange={next => setView({ ...view, width: next })} />
        <NumberField label="Viewport height (px)" value={view.height} onChange={next => setView({ ...view, height: next })} />
      </div>
      <div className="button-row"><button type="button" className="button" onClick={() => setView({ width: String(window.innerWidth), height: String(window.innerHeight) })}>Use this window</button></div>
      {width > 0 && height > 0 && Number.isFinite(size) ? <Stats rows={[...units.map(([unit, length]): [string, string] => [unit, `${tidy(size / length * 100)}${unit}`]), ...units.slice(0, 2).map(([unit, length]): [string, string] => [`1${unit} equals`, `${tidy(length / 100)}px`])]} /> : invalid}
    </div>
  }
  if (toolId === 'grid-calculator') {
    const down = Math.floor(size / root) * root, up = Math.ceil(size / root) * root
    return <div className="form-stack">
      <div style={fieldGrid}>
        <NumberField label="Size (px)" step="any" value={px} onChange={setPx} />
        <NumberField label="Grid step (px)" step="any" value={base} onChange={setBase} />
      </div>
      {root > 0 && size >= 0 ? <Stats rows={[['On the grid', down === size ? 'Yes' : 'No'], ['Nearest step', `${tidy(Math.round(size / root) * root)}px`], ['Round down', `${tidy(down)}px`], ['Round up', `${tidy(up)}px`], ['Steps', tidy(size / root, 2)], ['Scale', [1, 2, 3, 4, 6, 8].map(n => tidy(n * root)).join(', ')]]} /> : invalid}
    </div>
  }
  return <div className="form-stack">
    <NumberField label="Length" step="any" value={px} onChange={setPx} />
    {size > 0 ? <Stats rows={[['Next larger (× 1.618)', tidy(size * PHI, 2)], ['Next smaller (÷ 1.618)', tidy(size / PHI, 2)], ['Split: longer part', tidy(size / PHI, 2)], ['Split: shorter part', tidy(size - size / PHI, 2)], ['Ratio', PHI.toFixed(6)]]} /> : invalid}
    <p className="muted">Splitting the length gives two parts whose ratio is also golden.</p>
  </div>
}

const GITIGNORES: Record<string, string> = {
  node: 'node_modules/\ndist/\n.env\n.env.local\n*.log\n.DS_Store\n',
  python: '__pycache__/\n*.py[cod]\n.venv/\n.env\ndist/\nbuild/\n*.egg-info/\n.pytest_cache/\n',
  rust: 'target/\n**/*.rs.bk\n.env\n',
  go: 'bin/\n*.exe\n*.test\n*.out\n.env\n',
}
const COMMIT_TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert']

export function GitTool({ toolId }: { toolId: string }) {
  const [stack, setStack] = useState('node')
  const [type, setType] = useState('feat')
  const [scope, setScope] = useState('ui')
  const [summary, setSummary] = useState('add keyboard shortcuts bar')
  const [body, setBody] = useState('')
  const [breaking, setBreaking] = useState(false)
  if (toolId === 'gitignore-generator') return <div className="form-stack">
    <label className="field">Template<select value={stack} onChange={e => setStack(e.target.value)}>{Object.keys(GITIGNORES).map(k => <option key={k}>{k}</option>)}</select></label>
    <Output label="Generated .gitignore" value={GITIGNORES[stack]} fileName=".gitignore" rows={9} />
  </div>
  const commit = toolId === 'conventional-commit'
  const { value, error } = attempt(() => commit ? commitMessage(type, scope, summary, body, breaking) : branchName(type, summary))
  return <div className="form-stack">
    <div style={fieldGrid}>
      <label className="field">Type<select value={type} onChange={e => setType(e.target.value)}>{COMMIT_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
      {commit && <label className="field">Scope (optional)<input value={scope} onChange={e => setScope(e.target.value)} /></label>}
      <label className="field">Summary<input value={summary} onChange={e => setSummary(e.target.value)} /></label>
    </div>
    {commit && <>
      <TextField label="Body (optional)" rows={3} value={body} onValueChange={setBody} />
      <label><input type="checkbox" checked={breaking} onChange={e => setBreaking(e.target.checked)} /> Breaking change (adds !)</label>
    </>}
    <Output label={commit ? 'Commit message' : 'Branch name'} rows={commit ? 4 : 2} value={value} error={error} />
    {commit && value && value.split('\n')[0].length > 72 && <p className="muted" role="status">The first line is {value.split('\n')[0].length} characters. Many tools cut it off after 72.</p>}
  </div>
}

export function DiffTool({ initial }: { initial?: string }) {
  const [before, setBefore] = useState('apples\nbread\nmilk')
  const [after, setAfter] = useState('apples\neggs\nbread\noat milk')
  useEffect(() => { if (initial !== undefined) setBefore(initial) }, [initial])
  const a = useDeferredValue(before), b = useDeferredValue(after)
  const { value, error } = useMemo(() => attempt(() => diffLines(a, b)), [a, b])
  const added = value?.filter(line => line.sign === '+').length ?? 0, removed = value?.filter(line => line.sign === '-').length ?? 0
  return <div className="form-stack">
    <TextField label="Original" rows={5} value={before} onValueChange={setBefore} />
    <TextField label="Changed" rows={5} value={after} onValueChange={setAfter} />
    {value && <p role="status">{added || removed ? `${added} added, ${removed} removed` : 'The two texts are identical.'}</p>}
    <Output label="Line diff" rows={8} value={value?.map(line => `${line.sign} ${line.text}`).join('\n')} error={error} fileName="changes.diff.txt" />
  </div>
}

export function MockJsonTool() {
  const [fields, setFields] = useState('id, name, email, active, city, createdAt')
  const [count, setCount] = useState('5')
  const [seed, setSeed] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `seed` asks for a fresh set of random values
  const { value, error } = useMemo(() => attempt(() => generateMockJson(fields, toNumber(count))), [fields, count, seed])
  return <div className="form-stack">
    <div style={fieldGrid}>
      <label className="field">Fields, separated by commas<input value={fields} onChange={e => setFields(e.target.value)} /></label>
      <NumberField label="Records (1–1,000)" min={1} max={1000} value={count} onChange={setCount} />
    </div>
    <p className="muted">Field names choose the kind of value: id, uuid, name, email, phone, city, price, count, isActive, createdAt, tags, url. Other names get sample words.</p>
    <div className="button-row"><button type="button" className="button" onClick={() => setSeed(n => n + 1)}><RefreshCw size={15} aria-hidden="true" /> New values</button></div>
    <Output label="Mock JSON" format="json" rows={12} value={value} error={error} fileName="mock.json" />
  </div>
}

export function SqlValuesTool({ insert, initial }: { insert: boolean; initial?: string }) {
  const [input, setInput] = useState(insert ? "Ada, 36, true\n\"O'Brien, Pat\", 41, false\nLin, NULL, true" : 'alpha\nbeta\ngamma')
  const [table, setTable] = useState('users')
  const [columns, setColumns] = useState('name, age, active')
  const [quote, setQuote] = useState(true)
  useEffect(() => { if (initial !== undefined) setInput(initial) }, [initial])
  const { value, error } = attempt(() => insert ? buildSqlInsert(table, columns, input) : buildSqlInClause(input, quote))
  return <div className="form-stack">
    {insert && <div style={fieldGrid}>
      <label className="field">Table<input value={table} onChange={e => setTable(e.target.value)} /></label>
      <label className="field">Columns<input value={columns} onChange={e => setColumns(e.target.value)} /></label>
    </div>}
    <TextField label={insert ? 'Rows, one per line, values separated by commas' : 'Values, separated by lines, commas or semicolons'} rows={5} value={input} onValueChange={setInput} />
    {insert ? <p className="muted">Numbers, TRUE, FALSE and NULL stay unquoted. Put double quotes around a value to force text or to include a comma.</p>
      : <label><input type="checkbox" checked={quote} onChange={e => setQuote(e.target.checked)} /> Quote values as text</label>}
    <Output label="SQL" value={value} error={error} fileName="query.sql" />
    <p className="muted">Quotes are doubled as standard SQL requires. In MySQL, backslashes inside values also need escaping. Use bound parameters for untrusted data.</p>
  </div>
}

export function CronHelper() {
  const [expression, setExpression] = useState('0 9 * * 1-5')
  const presets: [string, string][] = [['Every 15 minutes', '*/15 * * * *'], ['Hourly', '0 * * * *'], ['Daily at midnight', '0 0 * * *'], ['Weekdays at 09:00', '0 9 * * 1-5'], ['First of the month', '0 0 1 * *']]
  return <div className="form-stack">
    <label className="field">Cron expression<input value={expression} spellCheck={false} onChange={e => setExpression(e.target.value)} /></label>
    <div className="button-row" role="group" aria-label="Common schedules">{presets.map(([label, value]) => <button key={value} type="button" className="button" aria-pressed={expression === value} onClick={() => setExpression(value)}>{label}</button>)}</div>
    <CronResult expression={expression} />
    <div className="button-row"><CopyButton primary value={expression} label="Copy expression" /></div>
  </div>
}
