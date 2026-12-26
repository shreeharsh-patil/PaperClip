import { useEffect, useRef, useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { PDFDocument } from 'pdf-lib'
import { TextField } from '../../components/text-workspace/TextField'
import { parseCsv } from '../data/data-core'
import { createDocxFromPages } from '../pdf-suite/pdf-suite-core'
import { createPptx } from '../pdf-suite/pptx-write'
import { blocksToDocx, blocksToPdf, markdownToBlocks, plainToBlocks, withTitle } from '../pdf-suite/rich-doc'
import { DOCUMENT_TEMPLATES, gridToCsv, indexToColLabel, LETTER_TEMPLATES, resolveCell } from './core'

type Props = { toolId: string; files?: File[] }
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PICTURE_TEXT = ' Text in scripts the built-in PDF fonts lack was drawn as pictures, so it cannot be selected.'
const fileSlug = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'document'
const messageOf = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback

/** Splits text into lines that fit, at the largest size up to `size` where everything stays inside `height`. */
function fitText(ctx: CanvasRenderingContext2D, paragraphs: string[], width: number, height: number, size: number, font: (px: number) => string, bullet = false) {
  for (let px = size; ; px -= 2) {
    ctx.font = font(px)
    const lines = paragraphs.flatMap(text => {
      const out = ['']
      for (const word of text.split(/(?<=\s)/)) {
        if (out.at(-1) && ctx.measureText(out.at(-1)! + word.trimEnd()).width > width) out.push('')
        out[out.length - 1] += word
      }
      return out.map((line, i) => ({ text: line.trimEnd(), first: bullet && i === 0 }))
    })
    if (px <= 14 || lines.length * px * 1.5 <= height) return { px, lines }
  }
}

function downloadBytes(bytes: Uint8Array, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: mime }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
}

export default function OfficeSuiteTool({ toolId, files: incoming }: Props) {
  const [docTitle, setDocTitle] = useState('Paperclip Document')
  const [docBody, setDocBody] = useState('# Executive Summary\n\nWrite and format your document locally in the browser.\n\n- Zero uploads\n- Exports to DOCX, PDF, and HTML')
  const loaded = useRef<File | undefined>(undefined)
  const [selectedTemplate, setSelectedTemplate] = useState<string>(DOCUMENT_TEMPLATES[0].id)

  // Spreadsheet state
  const [grid, setGrid] = useState<string[][]>([
    ['Item', 'Quantity', 'Unit Price', 'Line Total'],
    ['Notebook', '4', '120', '=B2*C2'],
    ['Pen Pack', '2', '85', '=B3*C3'],
    ['Total', '=SUM(B2:B3)', '', '=SUM(D2:D3)'],
  ])

  // Presentation state
  const [slides, setSlides] = useState([
    { title: 'Paperclip Q4 Overview', body: 'Privacy-first browser utilities\nZero file uploads\nFast local processing', notes: 'Welcome everyone to the review.' },
    { title: 'Key Milestones', body: '600+ working tools\nClient-side PDF & Office exports\nAccessible light and dark modes', notes: 'Highlight client-side speed.' },
  ])
  const [activeSlide, setActiveSlide] = useState(0)

  // Letter state
  const [letterKind, setLetterKind] = useState<keyof typeof LETTER_TEMPLATES>('cover')
  const [sender, setSender] = useState('Aarav Sharma\na.sharma@example.com')
  const [recipient, setRecipient] = useState('Hiring Team\nAcme Labs')
  const [subject, setSubject] = useState<string>(LETTER_TEMPLATES.cover.subject)
  const [letterBody, setLetterBody] = useState<string>(LETTER_TEMPLATES.cover.body)

  // Document scanner state
  const [scanFiles, setScanFiles] = useState<File[]>(incoming ?? [])
  const [threshold, setThreshold] = useState(145)
  const [bwMode, setBwMode] = useState(true)
  const [scanPreview, setScanPreview] = useState('')
  const scanCanvas = useRef<HTMLCanvasElement>(null)

  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const file = incoming?.[0]
    if (!file || loaded.current === file) return
    loaded.current = file
    if (toolId === 'document-scanner') setScanFiles(incoming)
    else if (toolId === 'spreadsheet-editor') void importCsv(file)
    else if (toolId === 'word-editor') void openText(file)
  }, [incoming])

  const importCsv = async (file?: File) => {
    if (!file) return
    setError(''); setStatus('')
    try {
      const text = await file.text()
      const rows = parseCsv(text, /\.tsv$/i.test(file.name) || !text.split('\n', 1)[0].includes(',') && text.split('\n', 1)[0].includes('\t') ? '\t' : ',')
      const width = Math.max(0, ...rows.map(row => row.length))
      if (!width) throw new Error('That file has no cells to import.')
      if (rows.length > 1000 || width > 60) throw new Error(`That sheet is ${rows.length.toLocaleString()} rows by ${width} columns. This editor handles up to 1,000 rows and 60 columns.`)
      setGrid(rows.map(row => Array.from({ length: width }, (_, i) => row[i] ?? '')))
      setStatus(`Imported ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} from ${file.name}.`)
    } catch (cause) { setError(messageOf(cause, 'Could not read that file.')) }
  }
  const openText = async (file?: File) => {
    if (!file) return
    setError(''); setStatus('')
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose a text file up to 2 MiB.')
      const text = await file.text()
      setDocBody(text)
      setDocTitle(/^#\s+(.+)$/m.exec(text)?.[1].trim() || file.name.replace(/\.[^.]+$/, ''))
      setStatus(`Opened ${file.name}.`)
    } catch (cause) { setError(messageOf(cause, 'Could not read that file.')) }
  }
  const exportPdf = async (blocks: Parameters<typeof blocksToPdf>[0], title: string, name: string) => {
    setError(''); setStatus('')
    try {
      const result = await blocksToPdf(blocks, title)
      downloadBytes(result.bytes, name, 'application/pdf')
      setStatus(`Exported ${name} (${result.pages} ${result.pages === 1 ? 'page' : 'pages'}).${result.images ? PICTURE_TEXT : ''}`)
    } catch (cause) { setError(messageOf(cause, 'Could not create the PDF.')) }
  }

  useEffect(() => () => { if (scanPreview) URL.revokeObjectURL(scanPreview) }, [scanPreview])

  if (toolId === 'spreadsheet-editor') {
    const updateCell = (r: number, c: number, val: string) => {
      setGrid(prev => prev.map((row, ri) => ri === r ? row.map((cell, ci) => ci === c ? val : cell) : row))
    }
    const shown = new Map()
    const width = grid[0]?.length ?? 1
    return (
      <div className="form-stack">
        <div className="button-row">
          <label className="button" style={{ cursor: 'pointer', position: 'relative', overflow: 'hidden' }}>
            Import CSV
            <input type="file" accept=".csv,.tsv,text/csv" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} onChange={e => { void importCsv(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />
          </label>
          <button type="button" className="button" onClick={() => setGrid(g => [...g, Array(g[0]?.length || 4).fill('')])}><Plus size={14} /> Add row</button>
          <button type="button" className="button" onClick={() => setGrid(g => g.map(r => [...r, '']))}><Plus size={14} /> Add column</button>
          <button type="button" className="button" disabled={grid.length < 2} onClick={() => setGrid(g => g.slice(0, -1))}><Trash2 size={14} /> Remove last row</button>
          <button type="button" className="button" disabled={width < 2} onClick={() => setGrid(g => g.map(r => r.slice(0, -1)))}><Trash2 size={14} /> Remove last column</button>
          <button type="button" className="button button-primary" onClick={() => {
            const csv = gridToCsv(grid, true)
            downloadBytes(new TextEncoder().encode(`\ufeff${csv}`), 'spreadsheet.csv', 'text/csv')
            setStatus('Exported evaluated spreadsheet.csv locally.')
          }}><Download size={14} /> Export CSV</button>
        </div>
        <p className="muted">Supports formulas like <code>=SUM(B2:B3)</code>, <code>=AVG(D2:D3)</code>, <code>=MIN(...)</code>, <code>=MAX(...)</code>, <code>=COUNT(...)</code>, <code>=ROUND(A1, 2)</code>, and arithmetic such as <code>=(B2+B3)*10%</code>.</p>
        <div style={{ overflowX: 'auto' }}>
          <table className="admin-table" aria-label="Spreadsheet grid">
            <thead>
              <tr>
                <th>#</th>
                {(grid[0] ?? []).map((_, c) => <th key={c}>{indexToColLabel(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {grid.map((row, r) => (
                <tr key={r}>
                  <td><strong>{r + 1}</strong></td>
                  {row.map((cell, c) => (
                    <td key={c} style={{ minWidth: 110 }}>
                      <input
                        aria-label={`Cell ${indexToColLabel(c)}${r + 1}`}
                        value={cell}
                        onChange={e => updateCell(r, c, e.target.value)}
                      />
                      {cell.startsWith('=') && <small className="muted" style={{ display: 'block', marginTop: 2 }}>= {resolveCell(grid, r, c, shown)}</small>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'presentation-editor') {
    const slide = slides[activeSlide] ?? slides[0]!
    const updateSlide = (patch: Partial<typeof slide>) => {
      setSlides(prev => prev.map((s, idx) => idx === activeSlide ? { ...s, ...patch } : s))
    }
    const bulletsOf = (body: string) => body.split('\n').map(line => line.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean)
    const exportDeck = async (kind: 'pptx' | 'pdf') => {
      setError(''); setStatus('')
      const total = `${slides.length} ${slides.length === 1 ? 'slide' : 'slides'}`
      try {
        if (kind === 'pptx') {
          downloadBytes(createPptx(slides.map(s => ({ title: s.title, bullets: bulletsOf(s.body), notes: s.notes }))), 'presentation.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
          setStatus(`Exported ${total} to presentation.pptx with editable text and speaker notes.`)
          return
        }
        const pdf = await PDFDocument.create()
        const canvas = document.createElement('canvas')
        canvas.width = 1920; canvas.height = 1080
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('This browser could not draw the slides.')
        for (const [i, s] of slides.entries()) {
          ctx.setTransform(1.5, 0, 0, 1.5, 0, 0)
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1280, 720)
          ctx.fillStyle = '#eff6ff'; ctx.fillRect(0, 0, 1280, 14)
          ctx.fillStyle = '#1d4ed8'; ctx.fillRect(0, 0, 240, 14)
          const title = fitText(ctx, [s.title], 1136, 130, 52, px => `bold ${px}px system-ui, sans-serif`)
          ctx.fillStyle = '#0f172a'
          title.lines.forEach((line, n) => ctx.fillText(line.text, 72, 110 + n * title.px * 1.25))
          const top = 110 + title.lines.length * title.px * 1.25 + 30
          const body = fitText(ctx, bulletsOf(s.body), 1090, 640 - top, 30, px => `${px}px system-ui, sans-serif`, true)
          ctx.fillStyle = '#334155'
          body.lines.forEach((line, n) => {
            if (line.first) ctx.fillText('•', 78, top + n * body.px * 1.5)
            ctx.fillText(line.text, 108, top + n * body.px * 1.5)
          })
          ctx.fillStyle = '#64748b'; ctx.font = '18px system-ui, sans-serif'
          ctx.fillText(`${i + 1} / ${slides.length}`, 72, 684)
          const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
          if (!blob) throw new Error(`Could not draw slide ${i + 1}.`)
          const page = pdf.addPage([960, 540])
          page.drawImage(await pdf.embedPng(await blob.arrayBuffer()), { x: 0, y: 0, width: 960, height: 540 })
        }
        downloadBytes(await pdf.save(), 'presentation.pdf', 'application/pdf')
        setStatus(`Exported ${total} to presentation.pdf as pictures. Speaker notes are only included in the PPTX.`)
      } catch (cause) { setError(messageOf(cause, 'Could not export the presentation.')) }
    }
    return (
      <div className="form-stack">
        <div className="button-row">
          {slides.map((s, idx) => (
            <button key={idx} type="button" aria-pressed={idx === activeSlide} className={idx === activeSlide ? 'button button-primary' : 'button'} onClick={() => setActiveSlide(idx)}>
              {idx + 1}. {s.title.slice(0, 18) || 'Slide'}
            </button>
          ))}
          <button type="button" className="button" onClick={() => {
            setSlides(prev => [...prev, { title: `Slide ${prev.length + 1}`, body: 'Key point', notes: '' }])
            setActiveSlide(slides.length)
          }}><Plus size={14} /> Add slide</button>
          {slides.length > 1 && (
            <button type="button" className="button" onClick={() => {
              setSlides(prev => prev.filter((_, idx) => idx !== activeSlide))
              setActiveSlide(Math.max(0, activeSlide - 1))
            }}><Trash2 size={14} /> Remove</button>
          )}
        </div>
        <label className="field">Slide title<input value={slide.title} onChange={e => updateSlide({ title: e.target.value })} /></label>
        <TextField label="Bullet points (one per line)" rows={5} value={slide.body} onValueChange={v => updateSlide({ body: v })} />
        <TextField label="Speaker notes" rows={3} value={slide.notes} onValueChange={v => updateSlide({ notes: v })} />
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => void exportDeck('pptx')}><Download size={14} /> Export PPTX</button>
          <button type="button" className="button" onClick={() => void exportDeck('pdf')}><Download size={14} /> Export PDF</button>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'letter-generator') {
    const fullLetter = `${sender}\n\n${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}\n\n${recipient}\n\nSubject: ${subject}\n\n${letterBody}\n\n${sender.split('\n')[0] ?? ''}`
    return (
      <div className="form-stack">
        <label className="field">Letter template
          <select value={letterKind} onChange={e => {
            const k = e.target.value as keyof typeof LETTER_TEMPLATES
            setLetterKind(k)
            setSubject(LETTER_TEMPLATES[k].subject)
            setLetterBody(LETTER_TEMPLATES[k].body)
          }}>
            {Object.entries(LETTER_TEMPLATES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.75rem' }}>
          <TextField label="Sender details" rows={3} value={sender} onValueChange={setSender} />
          <TextField label="Recipient details" rows={3} value={recipient} onValueChange={setRecipient} />
        </div>
        <label className="field">Subject<input value={subject} onChange={e => setSubject(e.target.value)} /></label>
        <TextField label="Letter body" rows={7} value={letterBody} onValueChange={setLetterBody} />
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => void exportPdf(plainToBlocks(fullLetter), subject || 'Letter', 'letter.pdf')}><Download size={14} /> Download PDF</button>
          <button type="button" className="button" onClick={() => {
            downloadBytes(createDocxFromPages([fullLetter]), 'letter.docx', DOCX)
            setError(''); setStatus('Exported letter.docx locally.')
          }}><Download size={14} /> Download DOCX</button>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'document-scanner') {
    const runScan = async () => {
      setError(''); setStatus('')
      if (!scanFiles.length) { setError('Choose one or more document photos first.'); return }
      try {
        const pdf = await PDFDocument.create()
        const canvas = scanCanvas.current!
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        for (let i = 0; i < scanFiles.length; i++) {
          const url = URL.createObjectURL(scanFiles[i]!)
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image()
            im.onload = () => { URL.revokeObjectURL(url); resolve(im) }
            im.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not open ${scanFiles[i]!.name}. Use a PNG, JPEG or WebP photo.`)) }
            im.src = url
          })
          const scale = Math.min(1, 1800 / Math.max(img.width, img.height))
          canvas.width = Math.max(1, Math.round(img.width * scale))
          canvas.height = Math.max(1, Math.round(img.height * scale))
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const d = imgData.data
          for (let p = 0; p < d.length; p += 4) {
            const lum = 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!
            const val = bwMode ? (lum >= threshold ? 255 : 18) : Math.max(0, Math.min(255, (lum - 128) * 1.4 + 135))
            d[p] = val; d[p + 1] = val; d[p + 2] = val
          }
          ctx.putImageData(imgData, 0, 0)
          const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', 0.9))
          if (!blob) throw new Error('Could not encode scanned page.')
          if (i === 0) setScanPreview(URL.createObjectURL(blob))
          const jpg = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()))
          // The long edge matches A4, so pages print at a normal paper size.
          const fit = 841.89 / Math.max(canvas.width, canvas.height)
          const page = pdf.addPage([canvas.width * fit, canvas.height * fit])
          page.drawImage(jpg, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
        }
        downloadBytes(await pdf.save(), 'scanned-document.pdf', 'application/pdf')
        setStatus(`Saved ${scanFiles.length} ${scanFiles.length === 1 ? 'page' : 'pages'} to scanned-document.pdf.`)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not scan document.')
      }
    }
    return (
      <div className="form-stack">
        <label className="field">Choose document photo(s)<input type="file" accept="image/*" multiple onChange={e => { setScanFiles(Array.from(e.target.files ?? [])); setStatus(''); setError('') }} /></label>
        {scanFiles.length > 0 && <p className="muted" style={{ overflowWrap: 'anywhere' }}>{scanFiles.map(file => file.name).join(', ')}</p>}
        <p className="muted">Whitens the background and strengthens the text. Crop the photo first: edges are not detected or straightened, and the text is not made searchable.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">B&W threshold ({threshold})<input type="range" min={60} max={220} disabled={!bwMode} value={threshold} onChange={e => setThreshold(Number(e.target.value))} /></label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}><input type="checkbox" checked={bwMode} onChange={e => setBwMode(e.target.checked)} /> High-contrast B&W scan filter</label>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => void runScan()}><Download size={14} /> Scan & export PDF</button>
        </div>
        {status && <p className="muted" role="status">{status}</p>}
        <canvas ref={scanCanvas} style={{ display: 'none' }} />
        {scanPreview && <img src={scanPreview} alt="Scanned document preview" style={{ maxWidth: '100%', maxHeight: 380, border: '1px solid var(--line-mid)', borderRadius: 8 }} />}
      </div>
    )
  }

  // word-editor & document-templates
  const bodyBlocks = markdownToBlocks(docBody)
  const exportBlocks = withTitle(bodyBlocks, docTitle)
  const safeTitle = docTitle.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const previewHtml = DOMPurify.sanitize(`${exportBlocks.length > bodyBlocks.length ? `<h1>${safeTitle}</h1>` : ''}${marked.parse(docBody)}`)
  const slug = fileSlug(docTitle)
  return (
    <div className="form-stack">
      {toolId === 'document-templates' && (
        <label className="field">Choose a template
          <select value={selectedTemplate} onChange={e => {
            const tpl = DOCUMENT_TEMPLATES.find(t => t.id === e.target.value)
            setSelectedTemplate(e.target.value)
            if (tpl) { setDocTitle(tpl.name); setDocBody(tpl.content) }
          }}>
            {DOCUMENT_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      {toolId === 'word-editor' && <label className="field">Open a Markdown or text file<input type="file" accept=".md,.markdown,.txt,text/plain" onChange={e => { void openText(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} /></label>}
      <label className="field">Document title<input value={docTitle} onChange={e => setDocTitle(e.target.value)} /></label>
      <TextField label="Document content (Markdown supported)" format="markdown" rows={8} value={docBody} onValueChange={setDocBody} />
      <div role="region" aria-label="Document preview" style={{ overflowX: 'auto', overflowWrap: 'anywhere', padding: '1rem', border: '1px solid var(--line-soft)', borderRadius: 8, background: 'var(--paper-2)' }} dangerouslySetInnerHTML={{ __html: previewHtml }} />
      <div className="button-row">
        <button type="button" className="button button-primary" onClick={() => {
          downloadBytes(blocksToDocx(exportBlocks, docTitle), `${slug}.docx`, DOCX)
          setError(''); setStatus(`Exported ${slug}.docx.`)
        }}><Download size={14} /> Export DOCX</button>
        <button type="button" className="button" onClick={() => void exportPdf(exportBlocks, docTitle || 'Document', `${slug}.pdf`)}><Download size={14} /> Export PDF</button>
        <button type="button" className="button" onClick={() => {
          downloadBytes(new TextEncoder().encode(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safeTitle}</title></head><body>${previewHtml}</body></html>`), `${slug}.html`, 'text/html')
          setError(''); setStatus(`Exported ${slug}.html.`)
        }}><Download size={14} /> Export HTML</button>
      </div>
      {error && <p className="intake-error" role="alert">{error}</p>}
      {status && <p className="muted" role="status">{status}</p>}
    </div>
  )
}
