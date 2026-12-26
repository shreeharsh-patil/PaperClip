import { useEffect, useState } from 'react'

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'

export function downloadBytes(bytes: Uint8Array, name: string, mime = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: mime }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
export const kib = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MiB` : `${(bytes / 1024).toFixed(1)} KiB`
export const baseName = (name: string, fallback = 'document') => name.replace(/\.[^.]+$/, '') || fallback
export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
export const bytesOf = async (file: File) => new Uint8Array(await file.arrayBuffer())

/** Files handed over by the app, replaced as soon as the person picks their own. */
export function useFiles(incoming: File[] | undefined, reset: () => void) {
  const [files, setFiles] = useState<File[]>(incoming ?? [])
  useEffect(() => { if (incoming?.length) { setFiles(incoming); reset() } }, [incoming])
  return [files, (next: File[]) => { setFiles(next); reset() }] as const
}

export function FilePicker({ label, accept = '.pdf,application/pdf', multiple, files, onPick }: { label: string; accept?: string; multiple?: boolean; files: File[]; onPick: (files: File[]) => void }) {
  return <div className="field">
    <label className="field">{label}<input type="file" accept={accept} multiple={multiple} onChange={event => {
      const picked = Array.from(event.currentTarget.files ?? [])
      event.currentTarget.value = ''
      if (picked.length) onPick(picked)
    }} /></label>
    {files.length > 0 && <span className="muted" style={{ overflowWrap: 'anywhere' }}>{files.map(file => `${file.name} (${kib(file.size)})`).join(', ')}</span>}
  </div>
}

export function Notice({ error, status }: { error: string; status: string }) {
  return <>{error && <p className="intake-error" role="alert">{error}</p>}{status && <p className="muted" role="status">{status}</p>}</>
}

export function Stats({ rows }: { rows: [string, string][] }) {
  return <div className="utility-stats" role="status">{rows.map(([name, value]) => <div key={name}><span>{name}</span><strong style={{ fontSize: '.9rem', overflowWrap: 'anywhere' }}>{value}</strong></div>)}</div>
}

export function Table({ label, head, rows }: { label: string; head: string[]; rows: string[][] }) {
  return <div style={{ overflowX: 'auto', maxWidth: '100%' }} tabIndex={0} role="region" aria-label={label}>
    <table className="admin-table"><thead><tr>{head.map(cell => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
      <tbody>{rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody></table>
  </div>
}
