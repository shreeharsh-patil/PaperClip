import DOMPurify from 'dompurify'
import { useEffect, useMemo, useState } from 'react'
import { TextField } from '../../components/text-workspace/TextField'
import { decodeText } from '../data/data-core'
import { errorText, OutputActions, Problem } from './shared'
import { optimizeSvg } from './tds-core'
import { inspectSvg, withNamespace } from './tds-html'

const SAMPLE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">\n  <!-- icon -->\n  <rect x="10" y="10" width="100" height="100" rx="16" fill="#fadd7c" stroke="#2b2a27" stroke-width="4"/>\n</svg>'
const LIMIT = 2 * 1024 * 1024
const bytes = (text: string) => new TextEncoder().encode(text).length
const shapes: [string, string][] = [
  ['Rectangle', '<rect x="18" y="18" width="44" height="44" rx="6" fill="#2563eb"/>'],
  ['Circle', '<circle cx="60" cy="60" r="24" fill="#1d4ed8" opacity="0.85"/>'],
  ['Line', '<line x1="20" y1="100" x2="100" y2="20" stroke="#0f172a" stroke-width="4" stroke-linecap="round"/>'],
  ['Text', '<text x="60" y="64" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#0f172a">Paperclip</text>'],
]

export default function SvgTools({ toolId, files }: { toolId: string; files?: File[] }) {
  const [source, setSource] = useState(SAMPLE)
  const [name, setName] = useState('drawing')
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(100)

  async function open(file: File) {
    try {
      if (file.size > LIMIT) throw new Error('Choose an SVG no larger than 2 MiB.')
      const text = decodeText(await file.arrayBuffer())
      setSource(text); setName(file.name.replace(/\.svg$/i, '') || 'drawing'); setError('')
    } catch (reason) { setError(errorText(reason, 'Could not read this file.')) }
  }
  const incoming = files?.[0]
  useEffect(() => { if (incoming) void open(incoming) }, [incoming])

  const report = useMemo(() => inspectSvg(source), [source])
  const optimized = useMemo(() => report.error === undefined ? optimizeSvg(source) : '', [source, report])
  const clean = useMemo(() => {
    if (report.error !== undefined) return ''
    DOMPurify.removed = []
    return withNamespace(DOMPurify.sanitize(source, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['use'] }))
  }, [source, report])
  // Rendering through <img> keeps styles inside the drawing and never runs scripts or loads other files.
  const image = report.error === undefined ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(withNamespace(source.trim())) : ''
  const insert = (snippet: string) => setSource(current => {
    const at = current.lastIndexOf('</svg>')
    if (at >= 0) return current.slice(0, at).trimEnd() + '\n  ' + snippet + '\n' + current.slice(at)
    const empty = /<svg\b[^>]*\/>\s*$/.exec(current)
    return empty ? current.replace(/\/>\s*$/, `>\n  ${snippet}\n</svg>`) : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">\n  ${snippet}\n</svg>`
  })
  const before = bytes(source), after = bytes(optimized)
  const stat = (label: string, value: string) => <div key={label}><span>{label}</span><strong style={{ overflowWrap: 'anywhere' }}>{value}</strong></div>

  return <div className="form-stack">
    <label className="field">Open SVG file<input type="file" accept=".svg,image/svg+xml" onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) void open(file)
    }} /></label>
    {toolId === 'svg-editor' && <div className="button-row" role="group" aria-label="Add a shape">
      {shapes.map(([label, snippet]) => <button key={label} type="button" className="button" onClick={() => insert(snippet)}>+ {label}</button>)}
    </div>}
    <TextField label="SVG markup" format="xml" rows={7} spellCheck={false} value={source} onValueChange={value => { setSource(value); setError('') }} />
    <Problem>{error || report.error}</Problem>
    {report.error === undefined && <>
      {(toolId === 'svg-tools') && <label className="field">Zoom ({zoom}%)<input type="range" min={25} max={400} step={25} value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>}
      <div style={{ padding: '1rem', border: '1px solid var(--line-mid)', borderRadius: 'var(--r)', background: 'repeating-conic-gradient(var(--surface-2) 0 25%, var(--field) 0 50%) 0 0 / 18px 18px', display: 'grid', justifyItems: zoom > 100 ? 'start' : 'center', overflow: 'auto', maxHeight: '32rem' }} tabIndex={0} role="region" aria-label="SVG preview">
        <img src={image} alt="Rendered SVG" style={{ display: 'block', width: toolId === 'svg-tools' ? `${280 * zoom / 100}px` : 'min(100%, 280px)', maxWidth: 'none', height: 'auto' }} />
      </div>
      <div className="utility-stats">
        {toolId === 'svg-optimizer' || toolId === 'svg-editor' ? <>
          {stat('Original size', `${before.toLocaleString()} B`)}
          {stat('Optimized size', `${after.toLocaleString()} B`)}
          {stat('Saved', `${Math.max(0, (1 - after / before) * 100).toFixed(1)}%`)}
        </> : <>
          {stat('Width', report.width)}{stat('Height', report.height)}{stat('viewBox', report.viewBox)}
          {stat('Elements', String(report.total))}{stat('File size', `${before.toLocaleString()} B`)}
        </>}
      </div>
      {toolId === 'svg-inspector' && <>
        <strong>Elements</strong>
        <ul>{report.elements.map(([element, count]) => <li key={element}><code>&lt;{element}&gt;</code> × {count}</li>)}</ul>
        <strong>Colours in attributes ({report.colors.length})</strong>
        {report.colors.length ? <ul style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem 1rem', listStyle: 'none', padding: 0 }}>{report.colors.slice(0, 60).map(color => <li key={color} style={{ display: 'flex', gap: '.35rem', alignItems: 'center' }}><span aria-hidden style={{ width: 16, height: 16, background: color, border: '1px solid var(--line-mid)' }} /><code>{color}</code></li>)}</ul> : <p className="muted">None. The drawing uses the default black, gradients or a style sheet.</p>}
        <p className="muted">{report.ids} {report.ids === 1 ? 'element has' : 'elements have'} an id.</p>
      </>}
      {report.notes.map(note => <p className="muted" key={note}>{note}</p>)}
      {(toolId === 'svg-optimizer' || toolId === 'svg-editor') && <TextField label="Optimized SVG" format="xml" readOnly rows={3} value={optimized} />}
      {toolId === 'svg-optimizer' && <p className="muted">Removes comments, editor metadata and spare whitespace. Shapes, numbers and text are left exactly as they were.</p>}
      {toolId === 'svg-optimizer' ? <OutputActions value={optimized} filename={`${name}.min.svg`} type="image/svg+xml" />
        : toolId === 'svg-editor' ? <><OutputActions value={clean} filename={`${name}.svg`} type="image/svg+xml" /><p className="muted">The download is sanitized: scripts and event handlers are removed.</p></> : null}
    </>}
  </div>
}
