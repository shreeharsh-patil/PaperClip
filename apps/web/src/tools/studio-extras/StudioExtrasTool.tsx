import { readText } from '../../files'
import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css'
import { useEffect, useState } from 'react'
import { Copy, RefreshCw } from 'lucide-react'
import {
  buildUtmUrl, computeHmac, copyText, graphemes, passphraseBits, xLength, formatHashtags, formatSocialCaption,
  generatePassphrase, generatePins, generateSecretKey, generateTotp, redactText, splitIntoThread
} from './extras-core'

const SOCIAL_LIMITS = [
  ['X / Twitter', 280],
  ['Bluesky', 300],
  ['Threads', 500],
  ['Instagram Bio', 150],
  ['Instagram Caption', 2200],
  ['LinkedIn Post', 3000],
  ['YouTube Title', 100],
  ['TikTok Caption', 4000],
] as const

export default function StudioExtrasTool({ toolId, files }: { toolId: string; files?: File[] }) {
  const [copied, setCopied] = useState('')
  const copy = async (text: string, label = 'Copied') => {
    setCopied(await copyText(text) ? label : 'Copy failed')
    setTimeout(() => setCopied(''), 1600)
  }

  // Passphrase
  const [ppWords, setPpWords] = useState(5)
  const [ppSep, setPpSep] = useState('-')
  const [ppCap, setPpCap] = useState(true)
  const [ppNum, setPpNum] = useState(true)
  const [ppVal, setPpVal] = useState(() => generatePassphrase(5, '-', true, true))

  // Secret Key
  const [skBytes, setSkBytes] = useState(32)
  const [skFmt, setSkFmt] = useState<'hex' | 'base64' | 'base64url' | 'alnum'>('hex')
  const [skVal, setSkVal] = useState(() => generateSecretKey(32, 'hex'))

  // PIN
  const [pinDigits, setPinDigits] = useState(6)
  const [pinCount, setPinCount] = useState(6)
  const [pinNoRep, setPinNoRep] = useState(false)
  const [pins, setPins] = useState<string[]>(() => generatePins(6, 6, false))

  // TOTP
  const [totpSecret, setTotpSecret] = useState('JBSWY3DPEHPK3PXP')
  const [totpOut, setTotpOut] = useState<{ code: string; remaining: number } | null>(null)
  const [totpErr, setTotpErr] = useState('')

  useEffect(() => {
    if (toolId !== 'totp-generator') return
    let active = true
    const tick = async () => {
      try {
        const res = await generateTotp(totpSecret)
        if (active) { setTotpOut(res); setTotpErr('') }
      } catch (e) {
        if (active) { setTotpOut(null); setTotpErr(e instanceof Error ? e.message : 'Invalid Base32 secret.') }
      }
    }
    void tick()
    const id = setInterval(() => void tick(), 1000)
    return () => { active = false; clearInterval(id) }
  }, [toolId, totpSecret])

  // HMAC
  const [hmacMsg, setHmacMsg] = useState('Hello Paperclip')
  const [hmacKey, setHmacKey] = useState('super-secret-key')
  const [hmacAlgo, setHmacAlgo] = useState<'SHA-256' | 'SHA-384' | 'SHA-512'>('SHA-256')
  const [hmacOut, setHmacOut] = useState('')
  const [hmacErr, setHmacErr] = useState('')
  useEffect(() => {
    if (toolId !== 'hmac-generator') return
    let active = true
    computeHmac(hmacMsg, hmacKey, hmacAlgo).then(
      out => { if (active) { setHmacOut(out); setHmacErr('') } },
      e => { if (active) { setHmacOut(''); setHmacErr(e instanceof Error ? e.message : 'Could not compute the signature.') } })
    return () => { active = false }
  }, [toolId, hmacMsg, hmacKey, hmacAlgo])

  // Redactor
  const [redInput, setRedInput] = useState('Contact jane.doe@example.com or call 415-555-0199 from 192.168.1.42.')
  const [redOpts, setRedOpts] = useState({ emails: true, phones: true, ssn: true, cards: true, ips: true, custom: '', replacement: '' })

  // Design generators
  const [blur, setBlur] = useState(14)
  const [alpha, setAlpha] = useState(0.25)
  const [neuDist, setNeuDist] = useState(12)
  const [neuBlur, setNeuBlur] = useState(24)
  const [nbBorder, setNbBorder] = useState(2)
  const [nbShadow, setNbShadow] = useState(5)
  const [nbBg, setNbBg] = useState('#fadd7c')
  const [tsBase, setTsBase] = useState(16)
  const [tsRatio, setTsRatio] = useState(1.25)
  const [br, setBr] = useState([34, 66, 70, 30, 30, 30, 70, 70])

  // Social tools
  const [socialText, setSocialText] = useState('Paperclip runs 100% locally in your browser. Zero uploads, zero sign-ups, instant tools for PDFs, images, data, and code.')
  const incoming = files?.[0]
  useEffect(() => {
    if (!incoming) return
    let current = true
    void readText(incoming).then(text => { if (current) { setRedInput(text); setSocialText(text) } }, () => {})
    return () => { current = false }
  }, [incoming])
  const [threadMax, setThreadMax] = useState(120)
  const [hashRaw, setHashRaw] = useState('webdev, privacy first, localTools, #browser, webdev')
  const [hashStyle, setHashStyle] = useState<'camel' | 'lower'>('camel')
  const [utmBase, setUtmBase] = useState('https://example.com/launch')
  const [utmSource, setUtmSource] = useState('newsletter')
  const [utmMedium, setUtmMedium] = useState('email')
  const [utmCampaign, setUtmCampaign] = useState('spring_release')
  const [utmContent, setUtmContent] = useState('')
  const [utmTerm, setUtmTerm] = useState('')

  if (toolId === 'passphrase-generator') {
    const regen = () => setPpVal(generatePassphrase(ppWords, ppSep, ppCap, ppNum))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.75rem' }}>
          <label className="field">Word count ({ppWords})<input type="range" min={3} max={10} value={ppWords} onChange={e => { const v = Number(e.target.value); setPpWords(v); setPpVal(generatePassphrase(v, ppSep, ppCap, ppNum)) }} /></label>
          <label className="field">Separator<input value={ppSep} maxLength={3} onChange={e => { setPpSep(e.target.value); setPpVal(generatePassphrase(ppWords, e.target.value, ppCap, ppNum)) }} /></label>
        </div>
        <div className="button-row">
          <label><input type="checkbox" checked={ppCap} onChange={e => { setPpCap(e.target.checked); setPpVal(generatePassphrase(ppWords, ppSep, e.target.checked, ppNum)) }} /> Capitalize words</label>
          <label><input type="checkbox" checked={ppNum} onChange={e => { setPpNum(e.target.checked); setPpVal(generatePassphrase(ppWords, ppSep, ppCap, e.target.checked)) }} /> Append number</label>
        </div>
        <label className="field">Generated passphrase<input readOnly value={ppVal} /></label>
        <p className="muted">About {passphraseBits(ppWords, ppNum)} bits of randomness from a short word list. Use 9 or more words for a password manager or disk encryption.</p>
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={regen}><RefreshCw size={15} /> Regenerate</button>
          <button type="button" className="button" onClick={() => void copy(ppVal)}><Copy size={15} /> {copied || 'Copy'}</button>
        </div>
      </div>
    )
  }

  if (toolId === 'secret-key-generator') {
    const regen = () => setSkVal(generateSecretKey(skBytes, skFmt))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Length (bytes / chars)<input type="number" min={8} max={128} value={skBytes || ''} onChange={e => { const v = Number(e.target.value); setSkBytes(v); setSkVal(generateSecretKey(v, skFmt)) }} /></label>
          <label className="field">Encoding
            <select value={skFmt} onChange={e => { const v = e.target.value as typeof skFmt; setSkFmt(v); setSkVal(generateSecretKey(skBytes, v)) }}>
              <option value="hex">Hex</option>
              <option value="base64">Base64</option>
              <option value="base64url">Base64URL (URL-safe)</option>
              <option value="alnum">Alphanumeric</option>
            </select>
          </label>
        </div>
        <TextField label="Generated secret key" readOnly rows={3} value={skVal} />
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={regen}><RefreshCw size={15} /> Generate new key</button>
          <button type="button" className="button" onClick={() => void copy(skVal)}><Copy size={15} /> {copied || 'Copy key'}</button>
        </div>
      </div>
    )
  }

  if (toolId === 'pin-generator') {
    const regen = () => setPins(generatePins(pinDigits, pinCount, pinNoRep))
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.75rem' }}>
          <label className="field">Digits (4–12)<input type="number" min={4} max={12} value={pinDigits || ''} onChange={e => { const v = Number(e.target.value); setPinDigits(v); setPins(generatePins(v, pinCount, pinNoRep)) }} /></label>
          <label className="field">Count<input type="number" min={1} max={20} value={pinCount || ''} onChange={e => { const v = Number(e.target.value); setPinCount(v); setPins(generatePins(pinDigits, v, pinNoRep)) }} /></label>
        </div>
        <label><input type="checkbox" checked={pinNoRep} onChange={e => { setPinNoRep(e.target.checked); setPins(generatePins(pinDigits, pinCount, e.target.checked)) }} /> Avoid consecutive repeated digits</label>
        <div className="utility-stats" role="status">
          {pins.map((p, i) => <div key={i}><span>PIN #{i + 1}</span><strong>{p}</strong></div>)}
        </div>
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={regen}><RefreshCw size={15} /> Regenerate</button>
          <button type="button" className="button" onClick={() => void copy(pins.join('\n'))}><Copy size={15} /> {copied || 'Copy all'}</button>
        </div>
      </div>
    )
  }

  if (toolId === 'totp-generator') {
    return (
      <div className="form-stack">
        <label className="field">Base32 Secret Key<input value={totpSecret} onChange={e => setTotpSecret(e.target.value)} placeholder="e.g. JBSWY3DPEHPK3PXP" /></label>
        {totpErr ? <p className="intake-error" role="alert">{totpErr}</p> : totpOut && (
          <div className="utility-stats" role="status">
            <div><span>Current 6-digit TOTP</span><strong>{totpOut.code.slice(0, 3)} {totpOut.code.slice(3)}</strong></div>
            <div><span>Refreshes in</span><strong>{totpOut.remaining}s</strong></div>
          </div>
        )}
        {totpOut && <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(totpOut.code)}><Copy size={15} /> {copied || 'Copy code'}</button></div>}
      </div>
    )
  }

  if (toolId === 'hmac-generator') {
    return (
      <div className="form-stack">
        <TextField label="Message" rows={3} value={hmacMsg} onValueChange={setHmacMsg} />
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(140px,1fr)', gap: '.75rem' }}>
          <label className="field">Secret key<input value={hmacKey} onChange={e => setHmacKey(e.target.value)} /></label>
          <label className="field">Algorithm
            <select value={hmacAlgo} onChange={e => setHmacAlgo(e.target.value as typeof hmacAlgo)}>
              <option value="SHA-256">HMAC-SHA256</option>
              <option value="SHA-384">HMAC-SHA384</option>
              <option value="SHA-512">HMAC-SHA512</option>
            </select>
          </label>
        </div>
        {hmacErr && <p className="intake-error" role="alert">{hmacErr}</p>}
        <TextField label="Hex digest" readOnly rows={2} value={hmacOut} />
        <div className="button-row"><button type="button" className="button button-primary" disabled={!hmacOut} onClick={() => void copy(hmacOut)}><Copy size={15} /> {copied || 'Copy HMAC'}</button></div>
      </div>
    )
  }

  if (toolId === 'text-redactor') {
    const res = redactText(redInput, redOpts)
    return (
      <div className="form-stack">
        <TextField label="Input text" format="prose" rows={4} value={redInput} onValueChange={setRedInput} />
        <div className="button-row">
          {(['emails', 'phones', 'ssn', 'cards', 'ips'] as const).map(k => (
            <label key={k}><input type="checkbox" checked={redOpts[k]} onChange={e => setRedOpts(o => ({ ...o, [k]: e.target.checked }))} /> {{ emails: 'Emails', phones: 'Phone numbers', ssn: 'US SSNs', cards: 'Card numbers', ips: 'IP addresses' }[k]}</label>
          ))}
        </div>
        <label className="field">Custom terms to redact (comma-separated)<input value={redOpts.custom} onChange={e => setRedOpts(o => ({ ...o, custom: e.target.value }))} placeholder="e.g. Project Atlas, Jane Doe" /></label>
        <p className="muted">Matches common patterns only. Names, addresses and unusual formats are not detected, so review the result before sharing.</p>
        <TextField label={"Redacted output (" + (res.count) + " replacements)"} format="prose" readOnly rows={4} value={res.output} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(res.output)}><Copy size={15} /> {copied || 'Copy redacted text'}</button></div>
      </div>
    )
  }

  if (toolId === 'glassmorphism-generator') {
    const css = `background: rgba(255, 255, 255, ${alpha});\nbackdrop-filter: blur(${blur}px);\n-webkit-backdrop-filter: blur(${blur}px);\nborder: 1px solid rgba(255, 255, 255, 0.35);\nborder-radius: 16px;`
    return (
      <div className="form-stack">
        <div style={{ padding: '2rem', borderRadius: 10, border: '2px solid var(--ink)', background: 'linear-gradient(135deg, #8196f5, #fa9387, #fadd7c)' }}>
          <div style={{ padding: '1.5rem', background: `rgba(255,255,255,${alpha})`, backdropFilter: `blur(${blur}px)`, border: '1px solid rgba(255,255,255,0.4)', borderRadius: 16, color: '#111', fontWeight: 700 }}>Glassmorphism Preview</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Blur ({blur}px)<input type="range" min={0} max={32} value={blur} onChange={e => setBlur(Number(e.target.value))} /></label>
          <label className="field">Fill opacity ({alpha})<input type="range" min={0.05} max={0.85} step={0.05} value={alpha} onChange={e => setAlpha(Number(e.target.value))} /></label>
        </div>
        <TextField label="Generated CSS" format="css" readOnly rows={5} value={css} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(css)}><Copy size={15} /> {copied || 'Copy CSS'}</button></div>
      </div>
    )
  }

  if (toolId === 'neumorphism-generator') {
    const css = `border-radius: 20px;\nbackground: #e8e4da;\nbox-shadow: ${neuDist}px ${neuDist}px ${neuBlur}px #c5c1b8, -${neuDist}px -${neuDist}px ${neuBlur}px #ffffff;`
    return (
      <div className="form-stack">
        <div style={{ padding: '2.5rem', borderRadius: 10, border: '2px solid var(--ink)', background: '#e8e4da', display: 'grid', placeItems: 'center' }}>
          <div style={{ width: 160, height: 96, borderRadius: 20, background: '#e8e4da', boxShadow: `${neuDist}px ${neuDist}px ${neuBlur}px #c5c1b8, -${neuDist}px -${neuDist}px ${neuBlur}px #ffffff`, display: 'grid', placeItems: 'center', color: '#2b2a27', fontWeight: 700 }}>Soft UI</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Distance ({neuDist}px)<input type="range" min={4} max={28} value={neuDist} onChange={e => setNeuDist(Number(e.target.value))} /></label>
          <label className="field">Blur ({neuBlur}px)<input type="range" min={8} max={56} value={neuBlur} onChange={e => setNeuBlur(Number(e.target.value))} /></label>
        </div>
        <TextField label="Generated CSS" format="css" readOnly rows={4} value={css} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(css)}><Copy size={15} /> {copied || 'Copy CSS'}</button></div>
      </div>
    )
  }

  if (toolId === 'neobrutalism-generator') {
    const css = `background: ${nbBg};\ncolor: #111111;\nborder: ${nbBorder}px solid #111111;\nborder-radius: 8px;\nbox-shadow: ${nbShadow}px ${nbShadow}px 0 #111111;`
    return (
      <div className="form-stack">
        <div style={{ padding: '2rem', borderRadius: 10, border: '2px solid var(--ink)', background: 'var(--paper)', display: 'grid', placeItems: 'center' }}>
          <div style={{ padding: '1.25rem 1.75rem', background: nbBg, color: '#111', border: `${nbBorder}px solid #111`, borderRadius: 8, boxShadow: `${nbShadow}px ${nbShadow}px 0 #111`, fontWeight: 850 }}>NEO-BRUTALIST CARD</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.75rem' }}>
          <label className="field">Border ({nbBorder}px)<input type="range" min={1} max={6} value={nbBorder} onChange={e => setNbBorder(Number(e.target.value))} /></label>
          <label className="field">Offset shadow ({nbShadow}px)<input type="range" min={2} max={12} value={nbShadow} onChange={e => setNbShadow(Number(e.target.value))} /></label>
          <label className="field">Fill color<input type="color" value={nbBg} onChange={e => setNbBg(e.target.value)} /></label>
        </div>
        <TextField label="Generated CSS" format="css" readOnly rows={5} value={css} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(css)}><Copy size={15} /> {copied || 'Copy CSS'}</button></div>
      </div>
    )
  }

  if (toolId === 'type-scale-generator') {
    const steps = [-1, 0, 1, 2, 3, 4, 5].map(step => ({
      name: step < 0 ? 'sm' : step === 0 ? 'base' : `h${6 - step}`,
      px: +((tsBase || 16) * Math.pow(tsRatio, step)).toFixed(2),
    }))
    const css = `:root {\n${steps.map(s => `  --text-${s.name}: ${s.px}px;`).join('\n')}\n}`
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">Base size (px)<input type="number" min={12} max={24} value={tsBase || ''} onChange={e => setTsBase(Number(e.target.value))} /></label>
          <label className="field">Scale ratio
            <select value={tsRatio} onChange={e => setTsRatio(Number(e.target.value))}>
              <option value={1.125}>Major Second (1.125)</option>
              <option value={1.2}>Minor Third (1.200)</option>
              <option value={1.25}>Major Third (1.250)</option>
              <option value={1.333}>Perfect Fourth (1.333)</option>
              <option value={1.414}>Augmented Fourth (1.414)</option>
              <option value={1.618}>Golden Ratio (1.618)</option>
            </select>
          </label>
        </div>
        <div className="utility-stats">
          {steps.map(s => <div key={s.name}><span>--text-{s.name}</span><strong>{s.px}px</strong></div>)}
        </div>
        <TextField label="CSS custom properties" format="css" readOnly rows={7} value={css} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(css)}><Copy size={15} /> {copied || 'Copy CSS'}</button></div>
      </div>
    )
  }

  if (toolId === 'border-radius-generator') {
    const value = `${br[0]}% ${br[1]}% ${br[2]}% ${br[3]}% / ${br[4]}% ${br[5]}% ${br[6]}% ${br[7]}%`
    const css = `border-radius: ${value};`
    return (
      <div className="form-stack">
        <div style={{ padding: '2rem', border: '2px solid var(--ink)', borderRadius: 10, display: 'grid', placeItems: 'center' }}>
          <div style={{ width: 150, height: 150, background: 'var(--coral)', border: '2px solid var(--ink)', borderRadius: value }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '.5rem' }}>
          {br.map((v, idx) => (
            <label className="field" key={idx}>{['Top left', 'Top right', 'Bottom right', 'Bottom left'][idx % 4]} {idx < 4 ? 'width' : 'height'} ({v}%)
              <input type="range" min={0} max={100} value={v} onChange={e => setBr(prev => prev.map((x, i) => i === idx ? Number(e.target.value) : x))} />
            </label>
          ))}
        </div>
        <label className="field">CSS<input readOnly value={css} /></label>
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(css)}><Copy size={15} /> {copied || 'Copy CSS'}</button></div>
      </div>
    )
  }

  if (toolId === 'social-char-counter') {
    const byPlatform: Record<string, number> = { 'X / Twitter': xLength(socialText), Bluesky: graphemes(socialText).length }
    const plain = Array.from(socialText).length
    return (
      <div className="form-stack">
        <TextField label="Draft post" format="prose" rows={5} value={socialText} onValueChange={setSocialText} />
        <div className="utility-stats" role="status">
          {SOCIAL_LIMITS.map(([platform, max]) => {
            const rem = max - (byPlatform[platform] ?? plain)
            return <div key={platform}><span>{platform} ({max})</span><strong style={{ color: rem < 0 ? 'var(--danger)' : undefined }}>{rem >= 0 ? `${rem} left` : `${Math.abs(rem)} over`}</strong></div>
          })}
        </div>
        <p className="muted">X counts every link as 23 and emoji as 2. Bluesky counts each emoji as 1. Free X accounts are limited to 280; platforms may change these limits.</p>
      </div>
    )
  }

  if (toolId === 'thread-splitter') {
    const threadValid = Number.isInteger(threadMax) && threadMax >= 60 && threadMax <= 500
    const posts = threadValid ? splitIntoThread(socialText, threadMax, true) : []
    return (
      <div className="form-stack">
        <TextField label="Long-form text" format="prose" rows={5} value={socialText} onValueChange={setSocialText} />
        <label className="field">Max characters per post<input type="number" min={60} max={500} value={threadMax || ''} onChange={e => setThreadMax(Number(e.target.value))} /></label>
        {!threadValid && <p className="intake-error" role="alert">Enter a whole number from 60 to 500.</p>}
        <div className="form-stack" role="status">
          {posts.map((p, i) => (
            <div key={i} className="tool-panel" style={{ padding: '.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.35rem' }}>
                <strong>Post {i + 1} · {p.length} chars</strong>
                <button type="button" className="button" onClick={() => void copy(p, `Copied #${i + 1}`)}><Copy size={14} /> Copy</button>
              </div>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{p}</p>
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (toolId === 'hashtag-formatter') {
    const formatted = formatHashtags(hashRaw, hashStyle)
    return (
      <div className="form-stack">
        <TextField label="Keywords or messy hashtags" rows={3} value={hashRaw} onValueChange={setHashRaw} />
        <label className="field">Style
          <select value={hashStyle} onChange={e => setHashStyle(e.target.value as typeof hashStyle)}>
            <option value="camel">Capitalized (#WebDev)</option>
            <option value="lower">Lowercase (#webdev)</option>
          </select>
        </label>
        <TextField label="Cleaned hashtags" readOnly rows={2} value={formatted} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(formatted)}><Copy size={15} /> {copied || 'Copy hashtags'}</button></div>
      </div>
    )
  }

  if (toolId === 'caption-formatter') {
    const formatted = formatSocialCaption(socialText)
    return (
      <div className="form-stack">
        <TextField label="Caption draft" format="prose" rows={5} value={socialText} onValueChange={setSocialText} />
        <TextField label="Formatted caption (with preserved blank lines)" format="prose" readOnly rows={5} value={formatted} />
        <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(formatted)}><Copy size={15} /> {copied || 'Copy formatted caption'}</button></div>
      </div>
    )
  }

  // utm-builder
  let utmOut = ''
  let utmErr = ''
  try {
    utmOut = buildUtmUrl(utmBase, { utm_source: utmSource, utm_medium: utmMedium, utm_campaign: utmCampaign, utm_content: utmContent, utm_term: utmTerm })
  } catch {
    utmErr = 'Enter a valid base URL starting with https:// or http://'
  }
  return (
    <div className="form-stack">
      <label className="field">Website URL<input value={utmBase} onChange={e => setUtmBase(e.target.value)} /></label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
        <label className="field">utm_source<input value={utmSource} onChange={e => setUtmSource(e.target.value)} /></label>
        <label className="field">utm_medium<input value={utmMedium} onChange={e => setUtmMedium(e.target.value)} /></label>
        <label className="field">utm_campaign<input value={utmCampaign} onChange={e => setUtmCampaign(e.target.value)} /></label>
        <label className="field">utm_content (optional)<input value={utmContent} onChange={e => setUtmContent(e.target.value)} /></label>
        <label className="field">utm_term (optional)<input value={utmTerm} onChange={e => setUtmTerm(e.target.value)} /></label>
      </div>
      {utmErr ? <p className="intake-error" role="alert">{utmErr}</p> : (
        <>
          <TextField label="Tagged campaign URL" readOnly rows={2} value={utmOut} />
          <div className="button-row"><button type="button" className="button button-primary" onClick={() => void copy(utmOut)}><Copy size={15} /> {copied || 'Copy URL'}</button></div>
        </>
      )}
    </div>
  )
}
