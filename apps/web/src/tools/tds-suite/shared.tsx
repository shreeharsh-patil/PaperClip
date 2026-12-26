import { useState, type ReactNode } from 'react'
import { Copy, Download } from 'lucide-react'

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.append(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}
export const errorText = (reason: unknown, fallback: string) => reason instanceof Error && reason.message ? reason.message : fallback
export const Problem = ({ children }: { children?: ReactNode }) => children ? <p className="intake-error" role="alert">{children}</p> : null
export const Grid = ({ children }: { children: ReactNode }) =>
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '.75rem', alignItems: 'end' }}>{children}</div>

/** Copy and download for one text result. */
export function OutputActions({ value, filename, type = 'text/plain', children }: { value: string; filename?: string; type?: string; children?: ReactNode }) {
  const [status, setStatus] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setStatus('Copied to clipboard.') }
    catch { setStatus('Clipboard access is unavailable. Select the text instead.') }
    window.setTimeout(() => setStatus(''), 2500)
  }
  return <>
    <div className="button-row">
      <button type="button" className="button button-primary" disabled={!value} onClick={() => void copy()}><Copy size={15} aria-hidden /> Copy</button>
      {filename && <button type="button" className="button" disabled={!value} onClick={() => saveBlob(new Blob([value], { type: `${type};charset=utf-8` }), filename)}><Download size={15} aria-hidden /> Download</button>}
      {children}
    </div>
    <p className="muted" role="status">{status}</p>
  </>
}
