import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight, Clipboard, Pause, Play, Upload } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { byIds, catalog, categories, categoryDescriptions, inCategory, lookup, slug, toolPath, toolsByCategory } from '../catalog'
import type { IntakeFile } from '../intake'
import { usePrefs } from '../preferences'
import { BendingWire, WireGlyph } from '../shell/Wire'
import { Pin, Tile, ToolCover } from '../shell/Tile'
import { usePageTitle } from '../shell/page'
import { RecentFiles } from './Lists'

// What the hero wire bends into, and the tool each shape opens.
const BENDS = [
  ['clip', 'files', 'zip-create'],
  ['images', 'images', 'compress-image'],
  ['pdf', 'pdf', 'merge-pdf'],
  ['media', 'media', 'audio-trimmer'],
  ['developer', 'developer', 'json-formatter'],
  ['security', 'security', 'password-generator'],
  ['data', 'data', 'csv-studio'],
  ['design', 'design', 'gradient-generator'],
] as const
const HOLD_MS = 3600

const WALL = [
  'compress-image', 'merge-pdf', 'word-editor', 'spreadsheet-editor', 'presentation-editor', 'document-templates',
  'json-formatter', 'password-generator', 'qr-generator', 'invoice-generator',
  'audio-trimmer', 'pdf-editor', 'gradient-generator', 'word-counter', 'csv-studio', 'color-tools',
  'pdf-sign', 'screenshot-studio', 'regex-tester', 'unit-converter', 'video-to-gif', 'contrast-checker',
  'resize-image', 'resume-builder', 'markdown-editor', 'zip-create',
]

const CREATE_ITEMS = [
  { id: 'word-editor', label: 'Word document', ext: '.docx / .pdf', coat: 'images' },
  { id: 'spreadsheet-editor', label: 'Excel workbook', ext: '.xlsx / .csv', coat: 'data' },
  { id: 'presentation-editor', label: 'Presentation', ext: '.pptx / .pdf', coat: 'pdf' },
  { id: 'letter-generator', label: 'Letter', ext: '8 formats', coat: 'text' },
  { id: 'document-templates', label: 'Templates', ext: '14+ starters', coat: 'developer', size: 'wide' },
  { id: 'invoice-generator', label: 'Invoice', ext: 'PDF / print', coat: 'business' },
  { id: 'resume-builder', label: 'Resume / CV', ext: 'PDF / print', coat: 'career' },
] as const satisfies readonly { id: string; label: string; ext: string; coat: string; size?: 'wide' }[]

const FAQS = [
  ['Are my files uploaded?', 'No. A file you open is read into this browser tab, processed on your device and saved back to it. Our server never receives it.'],
  ['Do I need an account?', 'No. Every tool works without one. Accounts exist only for people who want a paid plan or Business API keys.'],
  ['Does it work offline?', 'A tool keeps working offline once it has loaded. On a secure (HTTPS) site your browser also saves the tools you have opened, so you can come back to them without a connection.'],
  ['Is there a file size limit?', 'Your device does the work, so its memory is the real limit. Some tools stop at a fixed size and tell you, so that a huge file does not crash the tab.'],
] as const

function Hero({ openFiles, paste }: { openFiles: () => void; paste: () => void }) {
  const reduced = useReducedMotion() ?? false
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const running = playing && !reduced
  const [shape, coat, toolId] = BENDS[at]
  const tool = lookup.get(toolId)

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => { if (!document.hidden) setAt(i => (i + 1) % BENDS.length) }, HOLD_MS)
    return () => clearInterval(id)
  }, [running, at])

  return (
    <section className="hero" data-cat={coat} aria-label="Introduction">
      <div className="hero-copy">
        <h1>Bend any file into shape</h1>
        <p>{catalog.length} tools for PDFs, images, audio, data and code. They run in this tab, so your files stay on your device.</p>
        <div className="hero-actions">
          <button type="button" className="button button-primary" onClick={openFiles}><Upload aria-hidden="true" />Open a file</button>
          <button type="button" className="button" onClick={paste}><Clipboard aria-hidden="true" />Paste</button>
          <span>or drop one anywhere</span>
        </div>
      </div>
      <div className="hero-stage">
        <BendingWire shape={shape} still={reduced} />
        <div className="hero-bar">
          {tool && <Link to={toolPath(tool)}>{tool.name}<ArrowRight size={18} aria-hidden="true" /></Link>}
          <div className="hero-coats" role="group" aria-label="Choose a shape">
            {BENDS.map(([key, cat], i) => (
              <button key={key} type="button" data-cat={cat} aria-label={key === 'clip' ? 'Paperclip' : categories.find(c => slug(c) === cat) ?? key} aria-pressed={i === at} onClick={() => { setAt(i); setPlaying(false) }} />
            ))}
            {!reduced && (
              <button type="button" className="hero-pause" aria-label={playing ? 'Pause animation' : 'Play animation'} onClick={() => setPlaying(v => !v)}>
                {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function Wall() {
  const recent = usePrefs(s => s.recent)
  const pinned = usePrefs(s => s.favorites)
  const [view, setView] = useState<'picks' | 'recent' | 'pinned'>('picks')
  const [cat, setCat] = useState('')
  const rail = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })

  const measure = () => {
    const el = rail.current
    if (el) setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 4 })
  }
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const items = useMemo(() => {
    if (view === 'picks') {
      if (!cat) return byIds(WALL)
      const all = toolsByCategory.get(cat) ?? []
      const first = byIds(WALL).filter(t => inCategory(t, cat))
      return [...first, ...all.filter(t => !first.includes(t))].slice(0, 20)
    }
    return byIds(view === 'recent' ? recent : pinned).filter(t => !cat || inCategory(t, cat))
  }, [view, cat, recent, pinned])

  const slide = (by: number) => rail.current?.scrollBy({ left: by * rail.current.clientWidth * .7, behavior: 'smooth' })

  return (
    <section className="wall" aria-label="Tools">
      <div className="wall-bar">
        <div className="segment" role="group" aria-label="Show">
          {([['picks', 'Picks'], ['recent', 'Recent'], ['pinned', 'Pinned']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
          ))}
        </div>
        <div className="rail-wrap">
          {!edge.start && <button type="button" className="rail-step" data-side="start" tabIndex={-1} aria-hidden="true" onClick={() => slide(-1)}><ChevronLeft size={18} /></button>}
          <div className="rail" ref={rail} onScroll={measure} role="group" aria-label="Filter by category">
            <button type="button" aria-pressed={!cat} onClick={() => setCat('')}>All</button>
            {categories.map(c => <button key={c} type="button" data-cat={slug(c)} aria-pressed={cat === c} onClick={() => setCat(v => v === c ? '' : c)}>{c}</button>)}
          </div>
          {!edge.end && <button type="button" className="rail-step" data-side="end" tabIndex={-1} aria-hidden="true" onClick={() => slide(1)}><ChevronRight size={18} /></button>}
        </div>
      </div>
      {items.length > 0
        ? <ul className="tiles">{items.map(tool => <Tile key={tool.id} tool={tool} />)}</ul>
        : (
          <p className="empty-state">
            {view === 'recent' ? 'Tools you open will show up here.' : 'Use the star on any tool to pin it here.'}
            {cat && ` Nothing in ${cat} yet.`}
          </p>
        )}
      <p className="wall-more">
        <Link className="button" to={cat ? `/categories/${slug(cat)}` : '/directory'}>
          {cat ? `All ${toolsByCategory.get(cat)?.length} ${cat} tools` : `All ${catalog.length} tools`}<ArrowRight aria-hidden="true" />
        </Link>
      </p>
    </section>
  )
}

export default function Home({ openFiles, paste, recentFiles, reopen }: {
  openFiles: () => void
  paste: () => void
  recentFiles: IntakeFile[]
  reopen: (file: IntakeFile) => void
}) {
  usePageTitle(`Paperclip: ${catalog.length} browser tools`, 'Free browser tools for PDFs, images, documents, data, and code. Files stay on your device.')
  return (
    <div className="home">
      <Hero openFiles={openFiles} paste={paste} />
      {recentFiles.length > 0 && (
        <section className="home-files" aria-labelledby="files-h">
          <h2 id="files-h">Files in this tab</h2>
          <RecentFiles files={recentFiles.slice(0, 4)} reopen={reopen} />
        </section>
      )}
      <section className="home-create" aria-labelledby="create-h">
        <div className="home-create-head">
          <h2 id="create-h">Create from scratch</h2>
          <p>Make Word docs, Excel sheets, PowerPoint decks, letters, invoices, and resumes in your browser.</p>
        </div>
        <ul className="home-create-grid">
          {CREATE_ITEMS.map(item => {
            const tool = lookup.get(item.id)
            if (!tool) return null
            return (
              <li key={item.id} className="home-create-tile" data-cat={item.coat} data-size={'size' in item ? item.size : undefined}>
                <Link to={toolPath(tool)} className="tile-link">
                  <ToolCover id={tool.id} category={tool.category} />
                  <span className="tile-name">{item.label}</span>
                  <span className="tile-cat">{item.ext}</span>
                </Link>
                <Pin tool={tool} />
              </li>
            )
          })}
        </ul>
      </section>
      <Wall />

      <section className="cats" aria-labelledby="cats-h">
        <h2 id="cats-h">{categories.length} boxes of tools</h2>
        <ul>
          {categories.map(c => (
            <li key={c} data-cat={slug(c)}>
              <Link to={`/categories/${slug(c)}`}>
                <strong>{c}</strong>
                <span className="cats-desc">{categoryDescriptions[c]}</span>
                <WireGlyph shape={slug(c)} />
                <span className="cats-count">{toolsByCategory.get(c)?.length}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="proof" aria-labelledby="proof-h">
        <h2 id="proof-h">Turn off your Wi-Fi. It still works.</h2>
        <div>
          <p>Open a tool, let it load, then disconnect and run it. The work happens on your device, so there is no server to wait for and nowhere for your file to go.</p>
          <p><Link to="/blog/what-runs-locally-means">What runs locally, and what doesn’t<ArrowRight size={17} aria-hidden="true" /></Link></p>
        </div>
      </section>

      <section className="faq" aria-labelledby="faq-h">
        <h2 id="faq-h">Questions</h2>
        <div>
          {FAQS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
    </div>
  )
}
