import '../utility-workbench.css'
import { useEffect, useRef, useState } from 'react'
import { Copy, Download, Play, RefreshCw, Square } from 'lucide-react'
import DocumentBuilder from '../business-batch/DocumentBuilder'
import { isDocumentKind, saveBlob } from '../business-batch/document-core'
import { uniformRandomIndex } from '../more-utilities/utility-core'
import { noiseSamples, wavFile, type NoiseKind } from './audio-core'
import { calcSpecs } from './calc-specs'
import CalcPanel from './CalcPanel'
import { BarcodePanel, QrPanel, ScannerPanel } from './CodePanels'
import { evaluateMathExpr } from './math-eval'
import { breakdown, localZone, parseWall, resolveWall, wallAt, wallText } from './time-core'

const message = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback

/* ---------- Countdown to a date ---------- */
function CountdownPanel() {
  const [name, setName] = useState('New Year')
  const [target, setTarget] = useState(() => `${new Date().getFullYear() + 1}-01-01T00:00`)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id) }, [])
  let left: number | undefined, error = ''
  try { left = resolveWall(parseWall(target), localZone()).instant - now } catch (e) { error = message(e, 'Choose a date and time.') }
  const seconds = left === undefined ? 0 : Math.max(0, Math.ceil(left / 1000))
  const parts: [string, number][] = [['Days', Math.floor(seconds / 86400)], ['Hours', Math.floor(seconds / 3600) % 24], ['Minutes', Math.floor(seconds / 60) % 60], ['Seconds', seconds % 60]]
  const add = (minutes: number) => setTarget(wallText(wallAt(Date.now() + minutes * 60_000, localZone())))
  return <div className="form-stack">
    <p className="muted">Counts down to a date and time in your time zone ({localZone().replace(/_/g, ' ')}). For minutes and seconds with pause and sound, use Countdown Timer.</p>
    <div className="calc-fields">
      <label className="field">Event name<input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
      <label className="field">Date and time<input type="datetime-local" step="1" value={target} onChange={e => setTarget(e.target.value)} /></label>
    </div>
    {error ? <p className="intake-error" role="alert">{error}</p> : <>
      <div className="utility-stats" role="timer" aria-label={`Time until ${name || 'the event'}`}>
        {parts.map(([label, value]) => <div key={label}><span>{label}</span><strong className="calc-big">{String(value).padStart(2, '0')}</strong></div>)}
      </div>
      <p role="status">{left! > 0 ? `until ${name || 'the event'}` : `${name || 'The event'} has arrived${left! < -60_000 ? ` (${breakdown(left!)} ago)` : ''}.`}</p>
    </>}
    <div className="button-row">
      <button type="button" className="button" onClick={() => add(60)}>1 hour from now</button>
      <button type="button" className="button" onClick={() => add(1440)}>1 day from now</button>
      <button type="button" className="button" onClick={() => add(10080)}>1 week from now</button>
    </div>
  </div>
}

/* ---------- Tone and noise ---------- */
function SoundPanel({ tone }: { tone: boolean }) {
  const [playing, setPlaying] = useState(false), [error, setError] = useState('')
  const [volume, setVolume] = useState(25)
  const [frequency, setFrequency] = useState('440'), [wave, setWave] = useState<OscillatorType>('sine')
  const [kind, setKind] = useState<NoiseKind>('white')
  const live = useRef<{ ctx: AudioContext; gain: GainNode; osc?: OscillatorNode } | null>(null)
  const hz = Number(frequency), badHz = tone && (!frequency.trim() || !Number.isFinite(hz) || hz < 20 || hz > 20000)
  const stop = () => {
    const now = live.current
    live.current = null
    if (!now) return
    now.gain.gain.setTargetAtTime(0, now.ctx.currentTime, 0.01) // a short fade avoids a click
    setTimeout(() => void now.ctx.close().catch(() => {}), 80)
  }
  useEffect(() => stop, [])
  // Volume is squared because loudness is perceived roughly logarithmically.
  const level = (volume / 100) ** 2
  useEffect(() => { const now = live.current; now?.gain.gain.setTargetAtTime(level, now.ctx.currentTime, 0.02) }, [level])
  useEffect(() => { const osc = live.current?.osc; if (osc && !badHz) { osc.frequency.setTargetAtTime(hz, osc.context.currentTime, 0.01); osc.type = wave } }, [hz, wave, badHz])

  function start(noise = kind) {
    setError('')
    try {
      stop()
      const ctx = new AudioContext(), gain = ctx.createGain()
      gain.gain.value = 0
      gain.gain.setTargetAtTime(level, ctx.currentTime, 0.02)
      gain.connect(ctx.destination)
      if (tone) {
        const osc = ctx.createOscillator()
        osc.type = wave; osc.frequency.value = hz
        osc.connect(gain); osc.start()
        live.current = { ctx, gain, osc }
      } else {
        const samples = noiseSamples(noise, ctx.sampleRate * 10, ctx.sampleRate), buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
        buffer.getChannelData(0).set(samples)
        const source = ctx.createBufferSource()
        source.buffer = buffer; source.loop = true
        source.connect(gain); source.start()
        live.current = { ctx, gain }
      }
      void ctx.resume()
      setPlaying(true)
    } catch (e) { setPlaying(false); setError(message(e, 'Sound could not start in this browser.')) }
  }
  return <div className="form-stack">
    <div className="calc-fields">
      {tone ? <>
        <label className="field">Frequency (20–20,000 Hz)<input inputMode="decimal" value={frequency} onChange={e => setFrequency(e.target.value)} /></label>
        <label className="field">Waveform<select value={wave} onChange={e => setWave(e.target.value as OscillatorType)}><option value="sine">Sine</option><option value="square">Square</option><option value="sawtooth">Sawtooth</option><option value="triangle">Triangle</option></select></label>
      </> : <label className="field">Noise colour<select value={kind} onChange={e => { const next = e.target.value as NoiseKind; setKind(next); if (playing) start(next) }}>
        <option value="white">White: equal energy, hiss</option><option value="pink">Pink: softer, like steady rain</option><option value="brown">Brown: deep rumble</option>
      </select></label>}
      <label className="field">Volume ({volume}%)<input type="range" min="1" max="100" value={volume} onChange={e => setVolume(Number(e.target.value))} /></label>
    </div>
    {badHz && <p className="intake-error" role="alert">Enter a frequency between 20 and 20,000 Hz.</p>}
    <div className="button-row">
      {playing ? <button type="button" className="button button-primary" onClick={() => { stop(); setPlaying(false) }}><Square size={15} /> Stop</button>
        : <button type="button" className="button button-primary" disabled={badHz} onClick={() => start()}><Play size={15} /> Play</button>}
      {!tone && <button type="button" className="button" onClick={() => saveBlob(new Blob([wavFile(noiseSamples(kind, 44100 * 30, 44100), 44100)], { type: 'audio/wav' }), `${kind}-noise.wav`)}><Download size={15} /> Download 30 s WAV</button>}
    </div>
    {error && <p className="intake-error" role="alert">{error}</p>}
    <p className="muted">Start with a low volume, especially with headphones.</p>
  </div>
}

/* ---------- Random colour and name ---------- */
const FIRST = 'Ada Aisha Alan Amara Ana Arjun Ben Carmen Chloe Daniel Diego Elena Emeka Ezra Fatima Felix Grace Hana Hugo Imani Ines Isaac Jonas Kavya Kenji Leila Leo Lucia Marcus Maya Mei Milan Nadia Noah Nora Omar Priya Rosa Samuel Sofia Tariq Theo Yara Zoe'.split(' ')
const LAST = 'Abbott Adeyemi Bauer Brooks Chen Costa Dubois Edwards Fischer Garcia Haddad Hughes Ibrahim Ito Jensen Kaur Khan Kowalski Laurent Lindqvist Mercer Moreau Murphy Nakamura Novak Okafor Park Patel Petrov Quinn Reyes Rossi Santos Sato Sharma Silva Singh Tanaka Vance Walker Weber Young Zhang'.split(' ')
const newName = () => `${FIRST[uniformRandomIndex(FIRST.length)]} ${LAST[uniformRandomIndex(LAST.length)]}`
const newColor = () => `#${uniformRandomIndex(0x1000000).toString(16).padStart(6, '0')}`
function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return `hsl(${Math.round(h * 60) % 360} ${Math.round(d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0)}% ${Math.round(l * 100)}%)`
}
function RandomPanel({ color }: { color: boolean }) {
  const make = (n: number) => Array.from({ length: n }, color ? newColor : newName)
  const [count, setCount] = useState('5'), [items, setItems] = useState(() => make(5)), [notice, setNotice] = useState(''), [error, setError] = useState('')
  const generate = () => {
    const n = Number(count)
    setNotice('')
    if (!Number.isInteger(n) || n < 1 || n > 50) { setError('Choose a whole number between 1 and 50.'); return }
    setError(''); setItems(make(n))
  }
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => setNotice('Copied.'), () => setNotice('Copying was blocked. Select the text to copy it.'))
  return <div className="form-stack">
    {!color && <p className="muted">Random placeholder names. Any match with a real person is a coincidence.</p>}
    <label className="field">How many (1–50)<input type="number" min="1" max="50" value={count} onChange={e => setCount(e.target.value)} /></label>
    <div className="button-row">
      <button type="button" className="button button-primary" onClick={generate}><RefreshCw size={15} /> Generate</button>
      <button type="button" className="button" onClick={() => copy(items.join('\n'))}><Copy size={15} /> Copy all</button>
      <span className="muted" role="status">{notice}</span>
    </div>
    {error && <p className="intake-error" role="alert">{error}</p>}
    <ul className="calc-list">
      {items.map((item, i) => <li key={i}>
        {color && <i aria-hidden="true" style={{ background: item }} />}
        <strong>{item}</strong>
        {color && <span className="muted">rgb({[1, 3, 5].map(k => parseInt(item.slice(k, k + 2), 16)).join(' ')}) · {hsl(item)}</span>}
        <button type="button" className="button button-ghost" aria-label={`Copy ${item}`} onClick={() => copy(item)}><Copy size={15} /></button>
      </li>)}
    </ul>
  </div>
}

/* ---------- Scientific calculators ---------- */
const BASIC_KEYS = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', ')', '+', '^', 'sqrt(', 'pi', 'sin(', 'cos(', 'tan(', 'e', 'log(', 'ln(', '!', 'abs(']
const PRO_KEYS = [...BASIC_KEYS, 'asin(', 'acos(', 'atan(', 'exp(', 'sinh(', 'cosh(', 'tanh(', 'log2(', 'cbrt(', 'root(', 'mod(', ',', 'nCr(', 'nPr(', 'floor(', 'ans']
const KEY_NAMES: Record<string, string> = { '/': 'divide', '*': 'multiply', '-': 'minus', '+': 'plus', '^': 'power', '!': 'factorial', '(': 'open parenthesis', ')': 'close parenthesis', '.': 'decimal point', ',': 'comma' }
const showNumber = (n: number) => String(+n.toPrecision(12))
function ScientificPanel({ pro }: { pro: boolean }) {
  const [expr, setExpr] = useState(pro ? 'nCr(5, 2) + sinh(1)' : 'sin(30) + sqrt(144)')
  const [degrees, setDegrees] = useState(true), [ans, setAns] = useState(0)
  const [history, setHistory] = useState<{ expr: string; value: number }[]>([])
  const input = useRef<HTMLInputElement>(null)
  let value: number | undefined, error = ''
  try { value = evaluateMathExpr(expr, { degrees, ans }) } catch (e) { error = message(e, 'Check the expression.') }
  const insert = (text: string) => {
    const el = input.current, from = el?.selectionStart ?? expr.length, to = el?.selectionEnd ?? from
    setExpr(expr.slice(0, from) + text + expr.slice(to))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length) })
  }
  const commit = () => {
    if (value === undefined) return
    const result = value
    setAns(result)
    if (pro) setHistory(h => [{ expr, value: result }, ...h].slice(0, 20))
    else setExpr(showNumber(result))
  }
  return <form className="form-stack" onSubmit={e => { e.preventDefault(); commit() }}>
    <label className="field">Expression<input ref={input} value={expr} maxLength={2000} autoComplete="off" spellCheck={false} onChange={e => setExpr(e.target.value)} /></label>
    <label className="field">Angles<select value={degrees ? 'deg' : 'rad'} onChange={e => setDegrees(e.target.value === 'deg')}><option value="deg">Degrees</option><option value="rad">Radians</option></select></label>
    <div className="utility-stats calc-stats" role="status"><div><span>Result</span><strong className="calc-big">{value === undefined ? '—' : showNumber(value)}</strong></div></div>
    {error && <p className={expr.trim() ? 'intake-error' : 'muted'} role={expr.trim() ? 'alert' : undefined}>{error}</p>}
    <div className="calc-keys" role="group" aria-label="Calculator keys">
      {(pro ? PRO_KEYS : BASIC_KEYS).map(key => <button key={key} type="button" className="button" aria-label={KEY_NAMES[key]} onClick={() => insert(key)}>{key.length > 1 ? key.replace('(', '') : key}</button>)}
    </div>
    <div className="button-row">
      <button type="submit" className="button button-primary" disabled={value === undefined}>=</button>
      <button type="button" className="button" onClick={() => { setExpr(''); input.current?.focus() }}>Clear</button>
    </div>
    <p className="muted">log is base 10 and ln is the natural log. % gives the remainder. {pro ? 'root(27, 3) is the cube root; ans is the last result saved with =.' : ''}</p>
    {pro && history.length > 0 && <><strong>History</strong><ul className="calc-list">
      {history.map((h, i) => <li key={i}><span>{h.expr}</span><strong>= {showNumber(h.value)}</strong><button type="button" className="button button-ghost" aria-label={`Reuse ${h.expr}`} onClick={() => setExpr(h.expr)}>Reuse</button></li>)}
    </ul></>}
  </form>
}

export default function UtilBizSuiteTool({ toolId, files }: { toolId: string; files?: File[] }) {
  if (isDocumentKind(toolId)) return <DocumentBuilder key={toolId} kind={toolId} />
  if (Object.hasOwn(calcSpecs, toolId)) return <CalcPanel key={toolId} spec={calcSpecs[toolId]} />
  switch (toolId) {
    case 'qr-scanner': return <ScannerPanel files={files} />
    case 'qr-generator': case 'wifi-qr': case 'vcard-qr': return <QrPanel key={toolId} toolId={toolId} />
    case 'barcode-generator': case 'ean-barcode': case 'upc-barcode': return <BarcodePanel key={toolId} toolId={toolId} />
    case 'countdown-timer': return <CountdownPanel />
    case 'tone-generator': case 'noise-generator': return <SoundPanel key={toolId} tone={toolId === 'tone-generator'} />
    case 'random-color': case 'random-name': return <RandomPanel key={toolId} color={toolId === 'random-color'} />
    case 'scientific-calculator': case 'scientific-calculator-pro': return <ScientificPanel key={toolId} pro={toolId === 'scientific-calculator-pro'} />
    default: return <p role="alert">This tool is not available.</p>
  }
}
