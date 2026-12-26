import { Suspense, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronRight, Link2, Maximize2, Minimize2 } from 'lucide-react'
import { cardDesc, catalog, slug, toolForRoute } from '../catalog'
import { engines } from '../engines'
import { usePrefs } from '../preferences'
import { disabledToolReason, useToolTelemetry, type SaasSession } from '../saas/hooks'
import { SponsorSlot } from '../saas/SponsorSlot'
import { buildToolGuide } from '../seo/tool-guides'
import { ErrorBoundary } from '../shell/ErrorBoundary'
import { Pin, Rows } from '../shell/Tile'
import { WireGlyph } from '../shell/Wire'
import { NotFound, usePageTitle } from '../shell/page'

const PDF_NEXT = ['pdf-studio', 'pdf-page-numbers', 'images-to-pdf', 'pdf-viewer']

type Tool = NonNullable<ReturnType<typeof toolForRoute>>

type Props = { files: File[]; onOutput: (file: File) => void; saas: SaasSession }

export function Workspace({ files, onOutput, saas }: Props) {
  const { tool } = useParams()
  const item = tool ? toolForRoute(tool) : undefined
  if (!item) return <NotFound title="Tool not found" description="That address doesn’t match any tool. Try searching for what you want to do." />
  return <Bench key={item.id} item={item} files={files} onOutput={onOutput} saas={saas} />
}

function Bench({ item, files, onOutput, saas }: Props & { item: Tool }) {
  useToolTelemetry(saas, item)
  const paused = disabledToolReason(saas.config, item.id)
  const visit = usePrefs(s => s.visit)
  const [wide, setWide] = useState(false)
  const [copied, setCopied] = useState('')
  useEffect(() => { visit(item.id) }, [item.id, visit])
  usePageTitle(item.name, item.desc)

  useEffect(() => {
    document.documentElement.toggleAttribute('data-focus', wide)
    if (!wide) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) setWide(false)
    }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc); document.documentElement.removeAttribute('data-focus') }
  }, [wide])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied('Link copied')
    } catch {
      setCopied('Copy the address bar instead')
    }
    setTimeout(() => setCopied(''), 2200)
  }

  const Engine = engines[item.engine as keyof typeof engines]
  const peers = catalog.filter(t => t.id !== item.id && t.category === item.category)
  const first = item.category === 'PDF' ? PDF_NEXT.flatMap(id => peers.find(t => t.id === id) ?? []) : []
  const related = [...new Set([...first, ...peers])].slice(0, 6)
  const guide = buildToolGuide(item)

  return (
    <>
      <header className="banner banner--tool workspace-header" data-cat={slug(item.category)}>
        <div>
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link to="/directory">Tools</Link>
            <ChevronRight size={14} aria-hidden="true" />
            <Link to={`/categories/${slug(item.category)}`}>{item.category}</Link>
          </nav>
          <h1 tabIndex={-1}>{item.name}</h1>
          <p>{cardDesc(item)}</p>
        </div>
        <WireGlyph shape={slug(item.category)} />
        <div className="banner-actions">
          <button type="button" className="pin" aria-label={copied || 'Copy link to this tool'} title="Copy link" onClick={() => void copyLink()}><Link2 size={17} aria-hidden="true" /></button>
          <button type="button" className="pin" aria-label={wide ? 'Leave full width' : 'Work at full width'} title={wide ? 'Leave full width (Esc)' : 'Full width'} aria-pressed={wide} onClick={() => setWide(v => !v)}>
            {wide ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
          </button>
          <Pin tool={item} />
          <span className="banner-note" role="status">{copied}</span>
        </div>
      </header>

      <div className="tool-panel bench">
        {paused ? <p className="empty-state" role="status">{item.name} is paused for now. {paused}</p> : <ErrorBoundary what={item.name}>
          <Suspense fallback={<p className="workspace-loading" role="status">Opening {item.name}…</p>}>
            {Engine
              ? <Engine toolId={item.id} files={files} onOutput={onOutput} />
              : <p className="empty-state">This tool isn’t available in this version.</p>}
          </Suspense>
        </ErrorBoundary>}
      </div>
      <SponsorSlot slot="workspace-bottom" config={saas.config} userPlan={saas.user?.plan} />

      <section className="howto" aria-labelledby="howto-h">
        <h2 id="howto-h">How it works</h2>
        <div>
          <p>{guide.summary}</p>
          <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
          <p className="muted">{guide.fidelityNote}</p>
          {guide.faqs.map(f => <details key={f.question}><summary>{f.question}</summary><p>{f.answer}</p></details>)}
        </div>
      </section>

      {related.length > 0 && (
        <section className="block">
          <header><h2>More {item.category} tools</h2><Link to={`/categories/${slug(item.category)}`}>See all</Link></header>
          <Rows items={related} />
        </section>
      )}
    </>
  )
}
