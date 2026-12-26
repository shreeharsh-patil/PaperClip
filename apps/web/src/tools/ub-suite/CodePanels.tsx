import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { TextField } from '../../components/text-workspace/TextField'
import { saveBlob } from '../business-batch/document-core'
import { decodeQrFromRgba, generateBarcodeSvg, generateQrSvg, vcardPayload, wifiPayload, type BarcodeKind, type Contact, type QrEcLevel, type WifiSecurity } from './qr-barcode'

/** Rasterises at a whole-number multiple of the drawing grid, so module edges stay sharp. */
export async function svgToPng(svg: string, target: number): Promise<Blob> {
  const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number)
  const scale = Math.max(1, Math.ceil(target / w))
  const url = URL.createObjectURL(new Blob([svg.replace(/ width="[\d.]+" height="[\d.]+"/, ` width="${w * scale}" height="${h * scale}"`).replace(' style="max-width:100%"', '')], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = w * scale; canvas.height = h * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser could not create the image.')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('This browser could not create the PNG.')), 'image/png'))
  } finally { URL.revokeObjectURL(url) }
}

function CodeOutput({ svg, name, note }: { svg: string; name: string; note: string }) {
  const [error, setError] = useState('')
  const png = () => { setError(''); void svgToPng(svg, 1000).then(b => saveBlob(b, `${name}.png`), e => setError(e instanceof Error ? e.message : 'The PNG could not be created.')) }
  return <>
    {/* Codes stay dark on white in every theme: scanners need that contrast. */}
    <div className="code-sheet" dangerouslySetInnerHTML={{ __html: svg }} />
    <p className="muted">{note}</p>
    <div className="button-row">
      <button type="button" className="button button-primary" onClick={() => saveBlob(new Blob([svg], { type: 'image/svg+xml' }), `${name}.svg`)}><Download size={15} /> Download SVG</button>
      <button type="button" className="button" onClick={png}><Download size={15} /> Download PNG</button>
    </div>
    {error && <p className="intake-error" role="alert">{error}</p>}
  </>
}

const CONTACT: [keyof Contact, string][] = [['first', 'First name'], ['last', 'Last name'], ['org', 'Organisation'], ['title', 'Job title'], ['phone', 'Phone'], ['email', 'Email'], ['url', 'Website']]

export function QrPanel({ toolId }: { toolId: string }) {
  const [text, setText] = useState('https://example.com')
  const [level, setLevel] = useState<QrEcLevel>('M')
  const [ssid, setSsid] = useState('My network'), [password, setPassword] = useState('change-me-123'), [security, setSecurity] = useState<WifiSecurity>('WPA'), [hidden, setHidden] = useState(false)
  const [contact, setContact] = useState<Contact>({ first: 'Ada', last: 'Lovelace', org: '', title: '', phone: '+44 20 7946 0000', email: 'ada@example.com', url: '' })
  let payload = '', qr: ReturnType<typeof generateQrSvg> | undefined, error = ''
  try {
    payload = toolId === 'wifi-qr' ? wifiPayload(ssid, password, security, hidden) : toolId === 'vcard-qr' ? vcardPayload(contact) : text
    qr = generateQrSvg(payload, level)
  } catch (e) { error = e instanceof Error ? e.message : 'The QR code could not be created.' }
  return <div className="form-stack">
    {toolId === 'wifi-qr' ? <div className="calc-fields">
      <label className="field">Network name (SSID)<input value={ssid} maxLength={32} autoComplete="off" onChange={e => setSsid(e.target.value)} /></label>
      <label className="field">Security<select value={security} onChange={e => setSecurity(e.target.value as WifiSecurity)}><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">No password</option></select></label>
      {security !== 'nopass' && <label className="field">Password<input value={password} maxLength={64} autoComplete="off" spellCheck={false} onChange={e => setPassword(e.target.value)} /></label>}
      <label className="calc-check"><input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} /> Hidden network</label>
    </div> : toolId === 'vcard-qr' ? <div className="calc-fields">
      {CONTACT.map(([key, label]) => <label className="field" key={key}>{label}<input value={contact[key]} maxLength={200} autoComplete="off" onChange={e => setContact(c => ({ ...c, [key]: e.target.value }))} /></label>)}
    </div> : <TextField label="Text or link" rows={3} maxLength={3000} value={text} onValueChange={setText} />}
    <label className="field">Error correction
      <select value={level} onChange={e => setLevel(e.target.value as QrEcLevel)}>
        <option value="L">L: 7% can be damaged</option><option value="M">M: 15%</option><option value="Q">Q: 25%</option><option value="H">H: 30%, best for print</option>
      </select>
    </label>
    {error && <p className="intake-error" role="alert">{error}</p>}
    {qr && <>
      <CodeOutput svg={qr.svg} name={toolId} note={`QR version ${qr.version}, ${qr.modules}×${qr.modules} modules`} />
      {toolId !== 'qr-generator' && <TextField label="Encoded content" readOnly rows={toolId === 'vcard-qr' ? 6 : 2} value={payload} />}
    </>}
  </div>
}

export function BarcodePanel({ toolId }: { toolId: string }) {
  const kind: BarcodeKind = toolId === 'ean-barcode' ? 'ean13' : toolId === 'upc-barcode' ? 'upca' : 'code128'
  const [value, setValue] = useState(kind === 'ean13' ? '400638133393' : kind === 'upca' ? '03600029145' : 'PAPERCLIP-123')
  const { svg, encoded, error } = generateBarcodeSvg(kind, value)
  const label = kind === 'ean13' ? '12 digits (check digit is added) or all 13' : kind === 'upca' ? '11 digits (check digit is added) or all 12' : 'Text to encode (Code 128)'
  return <div className="form-stack">
    <label className="field">{label}<input value={value} inputMode={kind === 'code128' ? undefined : 'numeric'} autoComplete="off" onChange={e => setValue(e.target.value)} /></label>
    {error ? <p className="intake-error" role="alert">{error}</p> : <CodeOutput svg={svg} name={toolId} note={kind === 'code128' ? `Encodes “${encoded}”` : `Full number: ${encoded} (check digit ${encoded.at(-1)})`} />}
  </div>
}

type Detector = new (o: { formats: string[] }) => { detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]> }
async function scan(file: File): Promise<string> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('This file could not be read as an image. Use PNG, JPEG or WebP.') }
  try {
    // Small codes in large photos need detail, dense codes in small images need enlarging.
    for (const longest of [1000, 1600, 2800]) {
      const scale = longest / Math.max(bitmap.width, bitmap.height)
      if (longest > 1000 && scale > 2) break
      const width = Math.max(1, Math.round(bitmap.width * Math.min(scale, 4))), height = Math.max(1, Math.round(bitmap.height * Math.min(scale, 4)))
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('This browser could not read the image.')
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height) // transparent PNGs would otherwise decode as black
      ctx.drawImage(bitmap, 0, 0, width, height)
      const found = decodeQrFromRgba(ctx.getImageData(0, 0, width, height).data, width, height)
      if (found) return found
    }
    const BarcodeDetector = (window as unknown as { BarcodeDetector?: Detector }).BarcodeDetector
    const found = BarcodeDetector ? await new BarcodeDetector({ formats: ['qr_code'] }).detect(bitmap).catch(() => []) : []
    if (found.length) return found.map(f => f.rawValue).join('\n')
    throw new Error('No QR code was found. Try a sharper image, cropped closer to the code.')
  } finally { bitmap.close() }
}

export function ScannerPanel({ files }: { files?: File[] }) {
  const [result, setResult] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const read = (file?: File) => {
    if (!file) return
    setResult(''); setError(''); setNotice('Scanning…')
    void scan(file).then(text => { setResult(text); setNotice('QR code found.') }, e => { setError(e instanceof Error ? e.message : 'The image could not be scanned.'); setNotice('') })
  }
  const handed = files?.[0]
  useEffect(() => { if (handed?.type.startsWith('image/')) read(handed) }, [handed])
  return <div className="form-stack">
    <label className="field">Choose an image containing a QR code<input type="file" accept="image/*" onChange={e => { read(e.target.files?.[0]); e.target.value = '' }} /></label>
    {error && <p className="intake-error" role="alert">{error}</p>}
    <p className="muted" role="status">{notice}</p>
    {result && <>
      <TextField label="Decoded content" readOnly rows={4} value={result} />
      <div className="button-row">
        <button type="button" className="button button-primary" onClick={() => void navigator.clipboard.writeText(result).then(() => setNotice('Copied.'), () => setNotice('Copying was blocked. Select the text to copy it.'))}>Copy</button>
        {/^https?:\/\//i.test(result) && !/\s/.test(result) && <a className="button" href={result} target="_blank" rel="noopener noreferrer">Open link</a>}
      </div>
      {/^https?:\/\//i.test(result) && <p className="muted">Check the address before you open it.</p>}
    </>}
  </div>
}
