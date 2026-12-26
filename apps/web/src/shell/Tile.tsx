import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Star } from 'lucide-react'
import { cardDesc, slug, toolPath, type Tool } from '../catalog'
import { usePrefs } from '../preferences'
import { QR_PATH, QR_SIZE } from './qr-path'
import { WireGlyph } from './Wire'

const Hills = () => (
  <svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice">
    <rect width="320" height="240" fill="#bfe0ff" />
    <circle cx="232" cy="74" r="30" fill="#fff3c4" />
    <path d="M0 150 70 84l58 60 40-34 72 66 80-48v112H0Z" fill="#4f86c9" />
    <path d="M0 186c60-34 104-20 158-4s104 10 162-22v80H0Z" fill="#1f4f86" />
    <path d="M0 214c72-20 150 2 320-18v44H0Z" fill="#12315a" />
  </svg>
)

const WAVE = [18, 30, 52, 74, 46, 88, 62, 96, 70, 40, 58, 82, 100, 66, 36, 54, 78, 48, 28, 60, 42, 22]

/** Hand-drawn covers. Tools without one get their category's wire. */
const COVERS: Record<string, { size?: 'tall' | 'wide'; art: ReactNode }> = {
  'compress-image': {
    size: 'wide',
    art: (
      <div className="art-compress">
        <Hills />
        <div className="art-compress-after"><Hills /></div>
        <b>4.2 MB</b><b>612 KB</b>
      </div>
    ),
  },
  'merge-pdf': {
    art: <div className="art-merge">{['1', '2', '3'].map(n => <span key={n}>{n}</span>)}</div>,
  },
  'json-formatter': {
    size: 'tall',
    art: (
      <pre className="art-json">{'{'}{'\n  '}<i>"name"</i>: "clip",{'\n  '}<i>"wire"</i>: 1,{'\n  '}<i>"bends"</i>: [{'\n    '}3, 3, 3{'\n  '}],{'\n  '}<i>"holds"</i>: true{'\n'}{'}'}</pre>
    ),
  },
  'password-generator': {
    art: (
      <div className="art-password">
        {['7Kq', 'mR4', 'x9T', 'W2v', 'eB8', '5Zn'].map((reel, i) => (
          <span key={reel} style={{ transitionDelay: `${i * 40}ms` }}>{[...reel].map(c => <i key={c}>{c}</i>)}</span>
        ))}
      </div>
    ),
  },
  'qr-generator': {
    art: (
      <svg className="art-qr" viewBox={`-3 -3 ${QR_SIZE + 6} ${QR_SIZE + 6}`} shapeRendering="crispEdges">
        <rect x="-3" y="-3" width={QR_SIZE + 6} height={QR_SIZE + 6} fill="#fff" />
        <path d={QR_PATH} fill="#14161a" />
      </svg>
    ),
  },
  'gradient-generator': { size: 'tall', art: <div className="art-gradient"><i /><i /><i /></div> },
  'audio-trimmer': {
    size: 'wide',
    art: <div className="art-trim">{WAVE.map((h, i) => <i key={i} style={{ height: `${h}%` }} data-cut={i < 5 || i > 16 || undefined} />)}</div>,
  },
  'csv-studio': {
    art: (
      <div className="art-table">
        {['item', 'qty', 'nib', '12', 'ink', '48', 'pad', '96', 'pin', '140'].map((c, i) => <span key={c} data-num={i % 2 || undefined}>{c}</span>)}
      </div>
    ),
  },
  'unit-converter': {
    art: (
      <svg className="art-ruler" viewBox="0 0 254 120">
        <rect width="254" height="120" rx="6" />
        {Array.from({ length: 10 }, (_, i) => <g key={i}><path d={`M${i * 25.4} 0v22`} /><path d={`M${i * 25.4 + 12.7} 0v13`} />{i > 0 && <text x={i * 25.4} y="38">{i}</text>}</g>)}
        {Array.from({ length: 4 }, (_, i) => <g key={i}><path d={`M${i * 64.5} 120v-22`} /><path d={`M${i * 64.5 + 32.25} 120v-13`} />{i > 0 && <text x={i * 64.5} y="92">{i}</text>}</g>)}
        <text x="13" y="56">cm</text><text x="11" y="78">in</text>
      </svg>
    ),
  },
  'invoice-generator': {
    size: 'tall',
    art: (
      <div className="art-receipt">
        <b>Invoice 0042</b>
        <p><span>Bent wire</span><span>18.00</span></p>
        <p><span>Red coating</span><span>4.50</span></p>
        <p><span>Tax 10%</span><span>2.25</span></p>
        <p><strong>Total</strong><strong>24.75</strong></p>
      </div>
    ),
  },
  'regex-tester': {
    art: <div className="art-regex"><code>/\d{'{4}'}/g</code><p>Opened in <mark>2019</mark>, repainted in <mark>2026</mark>.</p></div>,
  },
  'video-to-gif': {
    size: 'wide',
    art: <div className="art-film">{[70, 34, 14, 34, 70].map((y, i) => <span key={i}><i style={{ top: `${y}%` }} /></span>)}</div>,
  },
  'pdf-sign': {
    art: (
      <div className="art-sign">
        <svg viewBox="0 0 220 90"><path pathLength={1} d="M12 62C30 20 44 8 48 22S30 78 38 76 62 38 70 40 62 68 72 66 88 40 94 42 86 66 96 64s18-40 28-46-6 48 4 46 16-24 24-22-2 22 8 20 20-14 46-20" /></svg>
        <span>Signature</span>
      </div>
    ),
  },
  'contrast-checker': { art: <div className="art-contrast"><span>Aa</span><span>Aa</span></div> },
  'color-tools': {
    size: 'tall',
    art: (
      <div className="art-swatches">
        {[['#1746d1', 'Cobalt'], ['#ff6a57', 'Signal red'], ['#ffc93d', 'Legal pad'], ['#3cc480', 'Go green']].map(([hex, name]) => (
          <span key={hex}><i style={{ background: hex }} /><b>{name}</b><small>{hex}</small></span>
        ))}
      </div>
    ),
  },
  'word-counter': {
    art: <div className="art-words"><b>9</b><p>Nine words fit inside this very small sentence, exactly.</p></div>,
  },
  'resize-image': { art: <div className="art-resize"><Hills /><i /><i /><i /><i /></div> },
  'zip-create': {
    art: (
      <svg className="art-zip" viewBox="0 0 240 150">
        {Array.from({ length: 12 }, (_, i) => <rect key={i} x={-4 + i * 11} y={i % 2 ? 73 : 59} width="8" height="18" rx="2" />)}
        {Array.from({ length: 6 }, (_, i) => <g key={i}><rect x={150 + i * 17} y={52 - i * 9} width="8" height="18" rx="2" transform={`rotate(-28 ${154 + i * 17} ${61 - i * 9})`} /><rect x={150 + i * 17} y={80 + i * 9} width="8" height="18" rx="2" transform={`rotate(28 ${154 + i * 17} ${89 + i * 9})`} /></g>)}
        <g className="art-zip-pull"><rect x="112" y="52" width="38" height="46" rx="9" /><rect x="62" y="66" width="62" height="18" rx="9" /></g>
      </svg>
    ),
  },
  'screenshot-studio': { size: 'wide', art: <div className="art-window"><header><i /><i /><i /></header><Hills /></div> },
  'markdown-editor': { art: <div className="art-md"><code># Hello, *desk*</code><p>Hello, <em>desk</em></p></div> },
  'word-editor': {
    art: (
      <div className="art-doc">
        <i className="art-doc-back" />
        <div className="art-doc-sheet">
          <div className="art-doc-bar"><b>B</b><b>I</b><b>U</b><span /></div>
          <strong>Q4 Memo</strong>
          <i className="art-doc-rule" />
          <i /><i /><i className="short" />
        </div>
      </div>
    ),
  },
  'spreadsheet-editor': {
    art: (
      <div className="art-sheet">
        <div className="art-sheet-fx"><b>fx</b><code>=SUM(B2:B4)</code></div>
        <div className="art-sheet-grid">
          <span className="hdr" /><span className="hdr">A</span><span className="hdr">B</span>
          <span className="hdr">2</span><span>Wire</span><span className="num">48</span>
          <span className="hdr">3</span><span>Pads</span><span className="num">72</span>
          <span className="hdr">4</span><span>Total</span><span className="num active">120</span>
        </div>
      </div>
    ),
  },
  'presentation-editor': {
    art: (
      <div className="art-slides">
        <i className="art-slides-back" />
        <div className="art-slides-card">
          <div className="art-slides-copy">
            <strong>Pitch</strong>
            <i /><i className="short" />
          </div>
          <div className="art-slides-bars">
            <b style={{ height: '42%' }} /><b style={{ height: '74%' }} /><b style={{ height: '100%' }} />
          </div>
          <small>01 / 08</small>
        </div>
      </div>
    ),
  },
  'letter-generator': {
    art: (
      <div className="art-letter">
        <div className="art-letter-sheet">
          <strong>Dear Sam,</strong>
          <i /><i /><i className="short" />
        </div>
        <svg className="art-letter-env" viewBox="0 0 220 112" preserveAspectRatio="none">
          <path d="M0 0L110 68L220 0V112H0Z" fill="#fff" />
          <path d="M0 0L110 68L220 0" fill="none" stroke="#14161a" strokeWidth="2.5" strokeLinejoin="round" opacity=".22" />
          <path d="M0 112L82 50M220 112L138 50" fill="none" stroke="#14161a" strokeWidth="2" opacity=".12" />
        </svg>
        <b className="art-letter-seal" />
      </div>
    ),
  },
  'document-templates': {
    size: 'wide',
    art: (
      <div className="art-templates">
        {[
          { tag: 'PRD', bg: '#14161a', fg: '#fff', bars: [78, 56, 68] },
          { tag: 'SOW', bg: '#ffc93d', fg: '#14161a', bars: [64, 86, 48] },
          { tag: 'NDA', bg: '#1746d1', fg: '#fff', bars: [82, 60, 52] },
          { tag: 'QBR', bg: '#ff6a57', fg: '#14161a', bars: [54, 78, 66] },
        ].map(card => (
          <div className="art-tpl-card" key={card.tag}>
            <span className="art-tpl-tag" style={{ background: card.bg, color: card.fg }}>{card.tag}</span>
            <div className="art-tpl-lines">{card.bars.map((w, i) => <i key={i} style={{ width: `${w}%` }} />)}</div>
          </div>
        ))}
      </div>
    ),
  },
  'resume-builder': {
    art: (
      <div className="art-resume">
        <div className="art-resume-side">
          <span className="art-resume-avatar" />
          <i /><i className="short" /><i />
        </div>
        <div className="art-resume-body">
          <strong>Ada L.</strong>
          <small>Engineer</small>
          <i className="art-resume-rule" />
          <i /><i /><i className="short" />
        </div>
      </div>
    ),
  },
}

export function Pin({ tool }: { tool: Tool }) {
  const pinned = usePrefs(s => s.favorites.includes(tool.id))
  const toggle = usePrefs(s => s.favorite)
  return (
    <button
      type="button"
      className="pin"
      aria-label={`${pinned ? 'Unpin' : 'Pin'} ${tool.name}`}
      aria-pressed={pinned}
      onClick={() => toggle(tool.id)}
    >
      <Star size={17} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  )
}

export function ToolCover({ id, category }: { id: string; category: string }) {
  return <span className="tile-cover" aria-hidden="true">{COVERS[id]?.art ?? <WireGlyph shape={slug(category)} />}</span>
}

/** Gallery tile: cover on top, plain caption under it. */
export function Tile({ tool }: { tool: Tool }) {
  const cover = COVERS[tool.id]
  return (
    <li className="tile" data-cat={slug(tool.category)} data-size={cover?.size}>
      <Link className="tile-link" to={toolPath(tool)}>
        <ToolCover id={tool.id} category={tool.category} />
        <span className="tile-name">{tool.name}</span>
        <span className="tile-cat">{tool.category}</span>
      </Link>
      <Pin tool={tool} />
    </li>
  )
}

/** Dense listing row for the directory, recents and related tools. */
export function Row({ tool }: { tool: Tool }) {
  return (
    <li className="row" data-cat={slug(tool.category)}>
      <Link className="row-link" to={toolPath(tool)}>
        <span className="row-mark"><WireGlyph shape={slug(tool.category)} /></span>
        <span className="row-text"><strong>{tool.name}</strong><span>{cardDesc(tool)}</span></span>
      </Link>
      <Pin tool={tool} />
    </li>
  )
}

export function Rows({ items, empty = 'Nothing here yet.' }: { items: Tool[]; empty?: string }) {
  return items.length
    ? <ul className="rows">{items.map(tool => <Row key={tool.id} tool={tool} />)}</ul>
    : <p className="empty-state">{empty}</p>
}
