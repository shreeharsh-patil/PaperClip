import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import type { PdfSecurityMode, PdfSecurityOptions } from './pdf-security-core'
import { baseName, bytesOf, downloadBytes, FilePicker, kib, Notice, useFiles } from './pdf-ui'

export default function PdfSecurityPanel({ toolId, files: incoming }: { toolId: string; files?: File[] }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [allowPrinting, setAllowPrinting] = useState(false)
  const [allowCopying, setAllowCopying] = useState(false)
  const [allowChanges, setAllowChanges] = useState(false)
  const [images, setImages] = useState<'keep' | 'screen' | 'small'>('screen')
  const [processing, setProcessing] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [files, setFiles] = useFiles(incoming, () => { setStatus(''); setError('') })
  const active = useRef<Worker | null>(null)
  useEffect(() => () => { active.current?.terminate() }, [])

  const run = async () => {
    if (!files.length) { setError('Choose a PDF file first.'); return }
    if (processing) return
    setError(''); setStatus('Processing your PDF locally…'); setProcessing(true)
    try {
      const source = await bytesOf(files[0])
      const options: PdfSecurityOptions = { mode: toolId as PdfSecurityMode, currentPassword, newPassword, ownerPassword, allowPrinting, allowCopying, allowChanges, images }
      const output = await new Promise<Uint8Array>((resolve, reject) => {
        const worker = new Worker(new URL('./pdf-security.worker.ts', import.meta.url), { type: 'module' })
        active.current = worker
        const finish = () => { worker.terminate(); active.current = null }
        worker.onmessage = (event: MessageEvent<{ bytes?: ArrayBuffer; error?: string }>) => {
          finish()
          if (event.data.bytes) resolve(new Uint8Array(event.data.bytes))
          else reject(new Error(event.data.error ?? 'The PDF operation did not return a file.'))
        }
        worker.onerror = () => { finish(); reject(new Error('The PDF processor could not start.')) }
        worker.postMessage({ bytes: source.buffer, options }, [source.buffer])
      })
      if (toolId === 'pdf-compress' && output.length >= files[0].size) {
        setStatus(`This PDF is already compact: the result was ${kib(output.length)} against ${kib(files[0].size)}, so nothing was downloaded.${images === 'small' ? '' : ' If it contains photos or scans, try a smaller picture setting.'}`)
        return
      }
      const name = `${baseName(files[0].name)}-${toolId.slice(4)}.pdf`
      downloadBytes(output, name)
      setStatus(toolId === 'pdf-compress'
        ? `Saved ${name}: ${kib(files[0].size)} down to ${kib(output.length)}, ${((1 - output.length / files[0].size) * 100).toFixed(1)}% smaller.`
        : `Saved ${name} (${kib(output.length)}).`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not process PDF.'); setStatus('')
    } finally { setProcessing(false) }
  }
  const setsPassword = toolId === 'pdf-protect' || toolId === 'pdf-change-password' || toolId === 'pdf-restrict'
  return <div className="form-stack">
    <FilePicker label="Choose a PDF file" files={files} onPick={next => { setFiles(next); setCurrentPassword('') }} />
    <label className="field">{toolId === 'pdf-change-password' ? 'Current password' : 'Current password (if required)'}<input type="password" autoComplete="off" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} /></label>
    {setsPassword && <label className="field">{toolId === 'pdf-restrict' ? 'Open password (optional)' : 'New password'}<input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} /></label>}
    {toolId === 'pdf-restrict' && <>
      <label className="field">Owner password<input type="password" autoComplete="new-password" value={ownerPassword} onChange={event => setOwnerPassword(event.target.value)} /></label>
      <label><input type="checkbox" checked={allowPrinting} onChange={event => setAllowPrinting(event.target.checked)} /> Allow printing</label>
      <label><input type="checkbox" checked={allowCopying} onChange={event => setAllowCopying(event.target.checked)} /> Allow copying text and images</label>
      <label><input type="checkbox" checked={allowChanges} onChange={event => setAllowChanges(event.target.checked)} /> Allow changes</label>
      <p className="muted">PDF reader applications decide whether to honor these permission settings.</p>
    </>}
    {setsPassword && toolId !== 'pdf-restrict' && <p className="muted">Encrypted with AES-256. Nobody can recover a lost password, so keep a note of it.</p>}
    {toolId === 'pdf-compress' && <>
      <label className="field">Pictures<select value={images} onChange={event => setImages(event.target.value as typeof images)}><option value="screen">Good for screens (recommended)</option><option value="small">Smallest file, lower quality</option><option value="keep">Keep exactly as they are</option></select></label>
      <p className="muted">Text and drawings stay sharp. Photos and scans are saved again at a smaller size unless you keep them as they are. Changing the file breaks any digital signature in it.</p>
    </>}
    <div className="button-row"><button type="button" className="button button-primary" disabled={processing} onClick={() => void run()}><Download size={15} aria-hidden /> {processing ? 'Processing…' : 'Process & download PDF'}</button></div>
    <Notice error={error} status={status} />
  </div>
}
