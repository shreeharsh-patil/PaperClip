import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css'
import { useEffect, useState } from 'react'
import { Copy, Play, Pause, RotateCcw } from 'lucide-react'
import {
  addDaysToDate, analyzeReadingTime, AREA_UNITS, calcAge, calcAspectRatio, calcBmi, caesarCipher, convertTemperature,
  csvToMarkdownTable, formatPace, formatQuantity, generateLorem, intToRoman, KM_PER_MILE, localIsoDate, morseToText, randomIntegers,
  romanToInt, sortList, SPEED_UNITS, STORAGE_UNITS, textToMorse, toNatoPhonetic, unsupportedMorse, type TemperatureUnit
} from './util-text-core'
import { decodeText } from '../data/data-core'

const AREA_NAMES: Record<string, string> = { sqm: 'Square metres (m²)', sqkm: 'Square kilometres (km²)', sqft: 'Square feet (ft²)', sqyd: 'Square yards (yd²)', acre: 'Acres', hectare: 'Hectares (ha)', sqmi: 'Square miles (mi²)' }
const SPEED_NAMES: Record<string, string> = { ms: 'Metres/second (m/s)', kmh: 'Kilometres/hour (km/h)', mph: 'Miles/hour (mph)', knots: 'Knots (kn)', mach: 'Mach' }
const attempt = <T,>(run: () => T): { value?: T; error?: string } => {
  try { return { value: run() } } catch (e) { return { error: e instanceof Error ? e.message : 'Check the values and try again.' } }
}
const number = (text: string) => text.trim() ? Number(text) : NaN
const quantity = (text: string) => {
  const value = number(text)
  if (!Number.isFinite(value)) throw new Error('Enter a number.')
  if (value < 0) throw new Error('Enter a value of zero or more.')
  return value
}
const Problem = ({ children }: { children?: string }) => children ? <p className="intake-error" role="alert">{children}</p> : null
/** A short tone so a finished session is noticed from another tab. */
function chime() {
  try {
    const audio = new AudioContext()
    const tone = audio.createOscillator(), volume = audio.createGain()
    tone.frequency.value = 660
    volume.gain.setValueAtTime(.12, audio.currentTime)
    volume.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .9)
    tone.connect(volume).connect(audio.destination)
    tone.start(); tone.stop(audio.currentTime + .9)
    tone.onended = () => void audio.close()
  } catch { /* the on-screen message still appears */ }
}

export default function UtilTextBatchTool({ toolId, files }: { toolId: string; files?: File[] }) {
  const [copied, setCopied] = useState('')
  const copy = async (s: string) => {
    try { await navigator.clipboard.writeText(s); setCopied('Copied') }
    catch { setCopied('Copy blocked, select the text') }
    setTimeout(() => setCopied(''), 1500)
  }

  // Utilities state
  const [birth, setBirth] = useState('1995-06-15')
  const [startDate, setStartDate] = useState(() => localIsoDate())
  const [deltaDays, setDeltaDays] = useState('30')
  const [weight, setWeight] = useState('70')
  const [height, setHeight] = useState('175')
  const [distKm, setDistKm] = useState('10')
  const [timeMin, setTimeMin] = useState('50')
  const [wPx, setWPx] = useState('1920')
  const [hPx, setHPx] = useState('1080')
  const [storageVal, setStorageVal] = useState('1024')
  const [storageUnit, setStorageUnit] = useState('MB')
  const [areaVal, setAreaVal] = useState('1000')
  const [areaUnit, setAreaUnit] = useState('sqm')
  const [speedVal, setSpeedVal] = useState('100')
  const [speedUnit, setSpeedUnit] = useState('kmh')
  const [tempVal, setTempVal] = useState('25')
  const [tempUnit, setTempUnit] = useState<TemperatureUnit>('C')
  const [romanIn, setRomanIn] = useState('2026')
  const [rngMin, setRngMin] = useState('1')
  const [rngMax, setRngMax] = useState('100')
  const [rngOut, setRngOut] = useState<number[]>([])
  const [rngError, setRngError] = useState('')

  // Pomodoro state
  const [pomoSec, setPomoSec] = useState(25 * 60)
  const [pomoEnd, setPomoEnd] = useState<number | null>(null)
  const [pomoLabel, setPomoLabel] = useState('Focus session')
  const [pomoDone, setPomoDone] = useState('')
  const pomoRun = pomoEnd !== null
  useEffect(() => {
    if (pomoEnd === null) return
    // Follow the clock: background tabs throttle intervals, so counting ticks would drift.
    const tick = () => {
      const left = Math.max(0, Math.ceil((pomoEnd - Date.now()) / 1000))
      setPomoSec(left)
      if (!left) { setPomoEnd(null); setPomoDone(`${pomoLabel} finished.`); chime() }
    }
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [pomoEnd, pomoLabel])
  const setSession = (label: string, minutes: number) => { setPomoEnd(null); setPomoDone(''); setPomoLabel(label); setPomoSec(minutes * 60) }

  // Text state
  const [text, setText] = useState('Paperclip runs locally in your browser.')
  const [morseIn, setMorseIn] = useState('.... . .-.. .-.. --- / .-- --- .-. .-.. -..')
  const [shift, setShift] = useState(13)
  const [loremN, setLoremN] = useState(3)
  const [csvTable, setCsvTable] = useState('Tool,Category,Local\nMerge PDF,PDF,Yes\nCSV Studio,Data,Yes')
  const [listA, setListA] = useState('banana\napple\ncherry\napple\ndate')
  const [listOrder, setListOrder] = useState<'az' | 'za' | 'num' | 'len'>('az')
  const [fileError, setFileError] = useState('')
  const incoming = files?.[0]
  useEffect(() => {
    if (!incoming || !['markdown-table-generator', 'list-sorter-deduper', 'reading-time-analyzer'].includes(toolId)) return
    let active = true
    void (async () => {
      if (incoming.size > 2 * 1024 * 1024) throw new Error('Choose a file no larger than 2 MiB.')
      const contents = decodeText(await incoming.arrayBuffer())
      if (!active) return
      setFileError('')
      if (toolId === 'markdown-table-generator') setCsvTable(contents)
      else if (toolId === 'list-sorter-deduper') setListA(contents)
      else setText(contents)
    })().catch((reason: unknown) => { if (active) setFileError(reason instanceof Error ? reason.message : 'Could not read this file.') })
    return () => { active = false }
  }, [incoming, toolId])

  if (toolId === 'age-calculator') {
    const { value: out, error } = attempt(() => calcAge(birth))
    return (
      <div className="form-stack">
        <label className="field">Date of birth<input type="date" max={localIsoDate()} value={birth} onChange={e => setBirth(e.target.value)} /></label>
        <Problem>{error}</Problem>
        {out && (
          <div className="utility-stats" role="status">
            <div><span>Age</span><strong>{out.years}y {out.months}m {out.days}d</strong></div>
            <div><span>Total days</span><strong>{out.totalDays.toLocaleString()}</strong></div>
          </div>
        )}
      </div>
    )
  }

  if (toolId === 'add-subtract-days') {
    const { value: out, error } = attempt(() => addDaysToDate(startDate, number(deltaDays)))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Starting date<input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
          <label className="field">Days to add (negative to subtract)<input type="number" value={deltaDays} onChange={e => setDeltaDays(e.target.value)} /></label>
        </div>
        <Problem>{error}</Problem>
        {out && (
          <div className="utility-stats" role="status">
            <div><span>Result date</span><strong>{out.iso}</strong></div>
            <div><span>Day of week</span><strong>{out.weekday}</strong></div>
          </div>
        )}
      </div>
    )
  }

  if (toolId === 'bmi-calculator') {
    const { value: out, error } = attempt(() => calcBmi(number(weight), number(height)))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Weight (kg)<input type="number" step="0.1" value={weight} onChange={e => setWeight(e.target.value)} /></label>
          <label className="field">Height (cm)<input type="number" step="0.1" value={height} onChange={e => setHeight(e.target.value)} /></label>
        </div>
        <Problem>{error}</Problem>
        {out && (
          <div className="utility-stats" role="status">
            <div><span>BMI</span><strong>{out.bmi.toFixed(1)}</strong></div>
            <div><span>Category</span><strong>{out.category}</strong></div>
            <div><span>Healthy range (kg)</span><strong>{out.minHealthyKg.toFixed(1)} – {out.maxHealthyKg.toFixed(1)}</strong></div>
          </div>
        )}
        <p className="muted">Adult categories only. BMI does not account for age, sex or muscle mass.</p>
      </div>
    )
  }

  if (toolId === 'pace-calculator') {
    const km = number(distKm), mins = number(timeMin)
    const valid = km > 0 && mins > 0
    const perKm = mins / km
    const perMi = perKm * KM_PER_MILE
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Distance (km)<input type="number" step="0.1" value={distKm} onChange={e => setDistKm(e.target.value)} /></label>
          <label className="field">Total time (minutes)<input type="number" step="0.5" value={timeMin} onChange={e => setTimeMin(e.target.value)} /></label>
        </div>
        {!valid ? <Problem>Enter a distance and time greater than zero.</Problem> : <div className="utility-stats" role="status">
          <div><span>Pace / km</span><strong>{formatPace(perKm)} /km</strong></div>
          <div><span>Pace / mile</span><strong>{formatPace(perMi)} /mi</strong></div>
          <div><span>Speed (km/h)</span><strong>{((km / mins) * 60).toFixed(2)} km/h</strong></div>
          <div><span>Speed (mph)</span><strong>{((km / mins) * 60 / KM_PER_MILE).toFixed(2)} mph</strong></div>
        </div>}
      </div>
    )
  }

  if (toolId === 'aspect-ratio-calculator') {
    const { value: res, error } = attempt(() => calcAspectRatio(number(wPx), number(hPx)))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Width (px)<input type="number" min={1} value={wPx} onChange={e => setWPx(e.target.value)} /></label>
          <label className="field">Height (px)<input type="number" min={1} value={hPx} onChange={e => setHPx(e.target.value)} /></label>
        </div>
        <Problem>{error}</Problem>
        {res && <div className="utility-stats" role="status">
          <div><span>Aspect ratio</span><strong>{res.ratio}</strong></div>
          <div><span>Decimal ratio</span><strong>{res.decimal}</strong></div>
          <div><span>Megapixels</span><strong>{((Number(wPx) * Number(hPx)) / 1e6).toFixed(2)} MP</strong></div>
        </div>}
      </div>
    )
  }

  if (toolId === 'data-storage-converter') {
    const { value: base, error } = attempt(() => quantity(storageVal) * STORAGE_UNITS[storageUnit])
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.75rem' }}>
          <label className="field">Value<input type="number" min={0} step="any" value={storageVal} onChange={e => setStorageVal(e.target.value)} /></label>
          <label className="field">Unit<select value={storageUnit} onChange={e => setStorageUnit(e.target.value)}>{Object.keys(STORAGE_UNITS).map(u => <option key={u}>{u}</option>)}</select></label>
        </div>
        <Problem>{error}</Problem>
        {base !== undefined && <div className="utility-stats" role="status">
          {Object.entries(STORAGE_UNITS).map(([u, m]) => <div key={u}><span>{u}</span><strong style={{ overflowWrap: 'anywhere' }}>{formatQuantity(base / m)}</strong></div>)}
        </div>}
        <p className="muted">KB, MB, GB and TB are powers of 1,000. KiB, MiB, GiB and TiB are powers of 1,024.</p>
      </div>
    )
  }

  if (toolId === 'area-converter') {
    const { value: base, error } = attempt(() => quantity(areaVal) * AREA_UNITS[areaUnit])
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.75rem' }}>
          <label className="field">Value<input type="number" min={0} step="any" value={areaVal} onChange={e => setAreaVal(e.target.value)} /></label>
          <label className="field">Unit<select value={areaUnit} onChange={e => setAreaUnit(e.target.value)}>{Object.keys(AREA_UNITS).map(u => <option key={u} value={u}>{AREA_NAMES[u]}</option>)}</select></label>
        </div>
        <Problem>{error}</Problem>
        {base !== undefined && <div className="utility-stats" role="status">
          {Object.entries(AREA_UNITS).map(([u, m]) => <div key={u}><span>{AREA_NAMES[u]}</span><strong style={{ overflowWrap: 'anywhere' }}>{formatQuantity(base / m)}</strong></div>)}
        </div>}
      </div>
    )
  }

  if (toolId === 'speed-converter') {
    const { value: base, error } = attempt(() => quantity(speedVal) * SPEED_UNITS[speedUnit])
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.75rem' }}>
          <label className="field">Speed<input type="number" min={0} step="any" value={speedVal} onChange={e => setSpeedVal(e.target.value)} /></label>
          <label className="field">Unit<select value={speedUnit} onChange={e => setSpeedUnit(e.target.value)}>{Object.keys(SPEED_UNITS).map(u => <option key={u} value={u}>{SPEED_NAMES[u]}</option>)}</select></label>
        </div>
        <Problem>{error}</Problem>
        {base !== undefined && <div className="utility-stats" role="status">
          {Object.entries(SPEED_UNITS).map(([u, m]) => <div key={u}><span>{SPEED_NAMES[u]}</span><strong style={{ overflowWrap: 'anywhere' }}>{formatQuantity(base / m)}</strong></div>)}
        </div>}
        <p className="muted">Mach 1 is taken as 340.294 m/s: sea level, 15 °C, standard atmosphere.</p>
      </div>
    )
  }

  if (toolId === 'temperature-converter') {
    const { value: temps, error } = attempt(() => convertTemperature(number(tempVal), tempUnit))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(120px,1fr)', gap: '.75rem' }}>
          <label className="field">Temperature<input type="number" step="any" value={tempVal} onChange={e => setTempVal(e.target.value)} /></label>
          <label className="field">Scale<select value={tempUnit} onChange={e => setTempUnit(e.target.value as TemperatureUnit)}><option value="C">Celsius (°C)</option><option value="F">Fahrenheit (°F)</option><option value="K">Kelvin (K)</option><option value="R">Rankine (°R)</option></select></label>
        </div>
        <Problem>{error}</Problem>
        {temps && <div className="utility-stats" role="status">
          <div><span>Celsius</span><strong>{temps.C.toFixed(2).replace(/^-0\.00$/, '0.00')} °C</strong></div>
          <div><span>Fahrenheit</span><strong>{temps.F.toFixed(2).replace(/^-0\.00$/, '0.00')} °F</strong></div>
          <div><span>Kelvin</span><strong>{temps.K.toFixed(2)} K</strong></div>
          <div><span>Rankine</span><strong>{temps.R.toFixed(2)} °R</strong></div>
        </div>}
      </div>
    )
  }

  if (toolId === 'roman-numeral-converter') {
    let out = '', err = ''
    try {
      out = /^\d+$/.test(romanIn.trim()) ? intToRoman(Number(romanIn)) : String(romanToInt(romanIn))
    } catch (e) { err = e instanceof Error ? e.message : 'Invalid input' }
    return (
      <div className="form-stack">
        <label className="field">Enter integer (1–3999) or Roman numeral (e.g. MMXXVI)<input value={romanIn} onChange={e => setRomanIn(e.target.value)} /></label>
        {err ? <p className="intake-error" role="alert">{err}</p> : <div className="utility-stats" role="status"><div><span>Converted</span><strong>{out}</strong></div></div>}
      </div>
    )
  }

  if (toolId === 'random-number-generator') {
    const roll = (count: number, min = number(rngMin), max = number(rngMax)) => {
      const { value, error } = attempt(() => randomIntegers(min, max, count))
      setRngOut(value ?? [])
      setRngError(error ?? '')
    }
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.75rem' }}>
          <label className="field">Min<input type="number" value={rngMin} onChange={e => setRngMin(e.target.value)} /></label>
          <label className="field">Max<input type="number" value={rngMax} onChange={e => setRngMax(e.target.value)} /></label>
        </div>
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => roll(1)}>Generate 1</button>
          <button type="button" className="button" onClick={() => roll(6)}>Generate 6</button>
          <button type="button" className="button" onClick={() => { setRngMin('1'); setRngMax('6'); roll(2, 1, 6) }}>Roll 2d6</button>
        </div>
        <Problem>{rngError}</Problem>
        {rngOut.length > 0 && <div className="utility-stats" role="status">{rngOut.map((n, i) => <div key={i}><span>Roll #{i + 1}</span><strong style={{ overflowWrap: 'anywhere' }}>{n}</strong></div>)}
          {rngOut.length > 1 && <div><span>Total</span><strong style={{ overflowWrap: 'anywhere' }}>{rngOut.reduce((sum, n) => sum + n, 0)}</strong></div>}</div>}
      </div>
    )
  }

  if (toolId === 'pomodoro-timer') {
    const mm = String(Math.floor(pomoSec / 60)).padStart(2, '0')
    const ss = String(pomoSec % 60).padStart(2, '0')
    return (
      <div className="form-stack">
        <div className="utility-stats" role="timer" aria-label={pomoLabel}>
          <div><span>{pomoLabel}</span><strong style={{ fontSize: '2.5rem' }}>{mm}:{ss}</strong></div>
        </div>
        <div className="button-row">
          <button type="button" className="button button-primary" disabled={!pomoRun && !pomoSec} onClick={() => { setPomoDone(''); setPomoEnd(pomoRun ? null : Date.now() + pomoSec * 1000) }}>{pomoRun ? <><Pause size={15} /> Pause</> : <><Play size={15} /> Start</>}</button>
          <button type="button" className="button" onClick={() => setSession('Focus session', 25)}><RotateCcw size={15} /> Focus 25m</button>
          <button type="button" className="button" onClick={() => setSession('Short break', 5)}>Short break 5m</button>
          <button type="button" className="button" onClick={() => setSession('Long break', 15)}>Long break 15m</button>
        </div>
        <p className="muted" role="status">{pomoDone || 'Keep this tab open. A short tone plays when the session ends.'}</p>
      </div>
    )
  }

  if (toolId === 'morse-code-converter') {
    return (
      <div className="form-stack">
        <label className="field">Plain text → Morse<input value={text} onChange={e => setText(e.target.value)} /></label>
        <TextField label="Morse output" readOnly rows={2} value={textToMorse(text)} />
        {unsupportedMorse(text).length > 0 && <p className="muted" role="status">No Morse code for: {unsupportedMorse(text).join(' ')}</p>}
        <label className="field">Morse → Plain text (separate words with /)<input value={morseIn} onChange={e => setMorseIn(e.target.value)} /></label>
        <label className="field">Decoded text<input readOnly value={morseToText(morseIn)} /></label>
      </div>
    )
  }

  if (toolId === 'nato-phonetic') {
    const out = toNatoPhonetic(text)
    return (
      <div className="form-stack">
        <label className="field">Text or code<input value={text} onChange={e => setText(e.target.value)} /></label>
        <TextField label="NATO phonetic spelling" readOnly rows={3} value={out} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(out)}><Copy size={15} /> {copied || 'Copy'}</button></div>
      </div>
    )
  }

  if (toolId === 'ascii-table-converter') {
    const bytes = Array.from(new TextEncoder().encode(text))
    return (
      <div className="form-stack">
        <label className="field">Input text<input value={text} onChange={e => setText(e.target.value)} /></label>
        <TextField label="Binary" readOnly rows={2} value={bytes.map(b => b.toString(2).padStart(8, '0')).join(' ')} />
        <TextField label="Hexadecimal" readOnly rows={2} value={bytes.map(b => b.toString(16).padStart(2, '0')).join(' ')} />
        <TextField label="Decimal ASCII/UTF-8" readOnly rows={2} value={bytes.join(' ')} />
      </div>
    )
  }

  if (toolId === 'rot13-caesar') {
    const out = caesarCipher(text, shift)
    return (
      <div className="form-stack">
        <label className="field">Shift ({shift} — 13 is ROT13)<input type="range" min={1} max={25} value={shift} onChange={e => setShift(Number(e.target.value))} /></label>
        <TextField label="Input text" format="prose" rows={3} value={text} onValueChange={setText} />
        <TextField label="Cipher output" format="prose" readOnly rows={3} value={out} />
      </div>
    )
  }

  if (toolId === 'lorem-ipsum-generator') {
    const out = generateLorem(loremN)
    return (
      <div className="form-stack">
        <label className="field">Paragraphs ({loremN})<input type="range" min={1} max={10} value={loremN} onChange={e => setLoremN(Number(e.target.value))} /></label>
        <TextField label="Generated text" format="prose" readOnly rows={8} value={out} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(out)}><Copy size={15} /> {copied || 'Copy Lorem Ipsum'}</button></div>
      </div>
    )
  }

  if (toolId === 'markdown-table-generator') {
    const { value: out = '', error } = attempt(() => csvToMarkdownTable(csvTable))
    return (
      <div className="form-stack">
        <TextField label="Paste CSV or TSV rows" rows={4} value={csvTable} onValueChange={setCsvTable} />
        <Problem>{fileError || error}</Problem>
        <TextField label="Markdown table" format="markdown" readOnly rows={5} value={out} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(out)}><Copy size={15} /> {copied || 'Copy Markdown'}</button></div>
      </div>
    )
  }

  if (toolId === 'list-sorter-deduper') {
    const sorted = sortList(listA, listOrder)
    return (
      <div className="form-stack">
        <TextField label="List items (one per line)" format="prose" rows={5} value={listA} onValueChange={setListA} />
        <label className="field">Sort order<select value={listOrder} onChange={e => setListOrder(e.target.value as typeof listOrder)}><option value="az">A → Z</option><option value="za">Z → A</option><option value="num">Smallest number first</option><option value="len">Shortest → Longest</option></select></label>
        <TextField label={"Deduplicated & sorted (" + (sorted.length) + " unique)"} readOnly rows={5} value={sorted.join('\n')} />
        <Problem>{fileError}</Problem>
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(sorted.join('\n'))}><Copy size={15} /> {copied || 'Copy list'}</button></div>
      </div>
    )
  }

  // reading-time-analyzer
  const stats = analyzeReadingTime(text)
  return (
    <div className="form-stack">
      <TextField label="Paste article or speech draft" format="prose" rows={5} value={text} onValueChange={setText} />
      <Problem>{fileError}</Problem>
      <div className="utility-stats" role="status">
        <div><span>Words</span><strong>{stats.words}</strong></div>
        <div><span>Reading time</span><strong>{stats.readLabel}</strong></div>
        <div><span>Speaking time</span><strong>{stats.speakLabel}</strong></div>
        <div><span>Avg words / sentence</span><strong>{stats.avgWordsPerSentence}</strong></div>
      </div>
      <p className="muted">Based on 225 words per minute reading and 135 speaking.</p>
    </div>
  )
}
