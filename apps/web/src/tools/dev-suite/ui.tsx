import { useEffect, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { TextField } from '../../components/text-workspace/TextField'
import type { TextFormat } from '../../components/text-workspace/documents'

export function attempt<T>(run: () => T): { value?: T; error: string } {
  try { return { value: run(), error: '' } }
  catch (e) { return { error: e instanceof Error && e.message ? e.message : 'Check the input.' } }
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function CopyButton({ value, label = 'Copy', primary = false }: { value: string; label?: string; primary?: boolean }) {
  const [state, setState] = useState('')
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  async function copy() {
    let message = 'Copied'
    try { await navigator.clipboard.writeText(value) } catch { message = 'Copy failed. Select the text instead.' }
    setState(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState(''), 1800)
  }
  return <button type="button" className={primary ? 'button button-primary' : 'button'} disabled={!value} onClick={() => void copy()}>
    <Copy size={15} aria-hidden="true" /> <span aria-live="polite">{state || label}</span>
  </button>
}

export function DownloadButton({ value, name, label = 'Download' }: { value: string; name: string; label?: string }) {
  return <button type="button" className="button" disabled={!value} onClick={() => saveBlob(new Blob([value], { type: 'text/plain;charset=utf-8' }), name)}>
    <Download size={15} aria-hidden="true" /> {label}
  </button>
}

export function ErrorNote({ children }: { children: string }) {
  return <p className="intake-error" role="alert">{children}</p>
}

/** A result with its actions, or the reason there is none. */
export function Output({ value, error, label = 'Output', format = 'text', rows = 6, fileName }: {
  value?: string; error?: string; label?: string; format?: TextFormat; rows?: number; fileName?: string
}) {
  if (error) return <ErrorNote>{error}</ErrorNote>
  return <>
    <TextField label={label} format={format} readOnly rows={rows} value={value ?? ''} />
    <div className="button-row">
      <CopyButton primary value={value ?? ''} />
      {fileName && <DownloadButton value={value ?? ''} name={fileName} />}
    </div>
  </>
}

export function Stats({ rows, small = false }: { rows: [string, string][]; small?: boolean }) {
  return <div className="utility-stats" role="status" style={small ? { gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))' } : undefined}>
    {rows.map(([label, value], index) => <div key={index}><span>{label}</span><strong style={{ overflowWrap: 'anywhere', ...(small ? { fontSize: '.9rem' } : {}) }}>{value}</strong></div>)}
  </div>
}

/** A number box that can be emptied while typing; an empty box reads as NaN. */
export function NumberField({ label, value, onChange, min, max, step }: { label: string; value: string; onChange: (value: string) => void; min?: number; max?: number; step?: number | 'any' }) {
  return <label className="field">{label}<input type="number" min={min} max={max} step={step} value={value} onChange={e => onChange(e.target.value)} /></label>
}
export const toNumber = (text: string) => text.trim() === '' ? NaN : Number(text)

export const fieldGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '.75rem' } as const
