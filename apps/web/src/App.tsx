import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import * as Dialog from '@radix-ui/react-dialog'
import { ArrowRight, Dices, FileText, History, House, LayoutGrid, Menu, Moon, Search, Star, Sun, Upload, UserRound, X } from 'lucide-react'
import { catalog, categories, lookup, slug, toolForRoute, toolPath, toolsByCategory } from './catalog'
import { Button } from './components/button'
import { usePrefs } from './preferences'
import { useClientErrorReports, useSaasSession } from './saas/hooks'
import { SponsorSlot } from './saas/SponsorSlot'
import { SEO_SHORTCUT_ROUTES } from './seo/tool-guides'
import {
  acceptsIntake, clipboardFiles, clipboardTextFile, editableTarget,
  inspectIntakeFile, MAX_INTAKE_FILES, readClipboardIntake, suggestIntake, type IntakeFile,
} from './intake'
import { ErrorBoundary } from './shell/ErrorBoundary'
import { displaySize, formatLabel } from './shell/file-label'
import { MOD, NotFound, SUPPORT_URL } from './shell/page'
import { SearchBody } from './shell/SearchDialog'
import { WireGlyph } from './shell/Wire'
import Home from './pages/Home'
import { Category, Directory } from './pages/Directory'
import { PinnedPage, RecentPage } from './pages/Lists'
import { Workspace } from './pages/Workspace'
import { AboutPage, BlogPage, ContactPage, NotePage, PrivacyPage, SettingsPage, SupportPage } from './pages/Info'

const PricingPage = lazy(() => import('./saas/PricingPage'))
const AccountPage = lazy(() => import('./saas/AccountPage'))
const AdminPage = lazy(() => import('./saas/AdminPage'))

const NO_INTAKE: File[] = []

function ThemeToggle() {
  const theme = usePrefs(s => s.theme)
  const themeSet = usePrefs(s => s.themeSet)
  const [system, setSystem] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystem(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const dark = theme === 'system' ? system : theme === 'dark'
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  return (
    <button type="button" className="top-icon" aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`} onClick={() => themeSet(dark ? 'light' : 'dark')}>
      {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  )
}

const SHORTCUTS = [
  [`${MOD} K`, 'Search, or do a quick sum'],
  ['/', 'Search'],
  [`${MOD} O`, 'Open a file'],
  [`${MOD} V`, 'Paste a picture or file'],
  ['?', 'Show this list'],
] as const

export default function App() {
  const [palette, setPalette] = useState(false)
  const [menu, setMenu] = useState(false)
  const [help, setHelp] = useState(false)
  const [files, setFiles] = useState<IntakeFile[]>([])
  const [recentFiles, setRecentFiles] = useState<IntakeFile[]>([])
  const [drag, setDrag] = useState(false)
  const [notice, setNotice] = useState('')
  const [intakeError, setIntakeError] = useState('')
  const [heldSource, holdSource] = useState<{ path: string; input: File[] } | null>(null)
  const [showAll, setShowAll] = useState(false)

  const addToIntake = useRef(false)
  const intakeHeading = useRef<HTMLHeadingElement>(null)
  const focusIntake = useRef(false)
  const serial = useRef(0)
  const fileSeq = useRef(0)
  const dragDepth = useRef(0)
  const field = useRef<HTMLInputElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const selectionNavigated = useRef(false)

  const navigate = useNavigate()
  const location = useLocation()
  const remember = usePrefs(s => s.remember)

  const saas = useSaasSession()
  const { refresh, state: apiState } = saas
  useClientErrorReports(saas)
  // Signing in or changing plan happens on /account and /pricing, so look again on the way out.
  const lastPath = useRef(location.pathname)
  useEffect(() => {
    const from = lastPath.current
    lastPath.current = location.pathname
    if (from !== location.pathname && apiState === 'online' && /^\/(account|pricing|admin)/.test(from)) void refresh()
  }, [location.pathname, apiState, refresh])

  useEffect(() => setShowAll(false), [files])

  const openSearch = useCallback(() => {
    const el = document.activeElement
    returnFocus.current = el instanceof HTMLElement && el !== document.body ? el : null
    selectionNavigated.current = false
    setMenu(false)
    setHelp(false)
    setPalette(true)
  }, [])

  const staged = useMemo(() => files.map(({ file }) => file), [files])
  const activeTool = location.pathname.startsWith('/tools/') ? toolForRoute(location.pathname.slice(7)) : undefined
  const activeAccepts = Boolean(activeTool && acceptsIntake(activeTool, files))
  const workspaceFiles = heldSource?.path === location.pathname ? heldSource.input : activeAccepts ? staged : NO_INTAKE
  const candidates = useMemo(() => suggestIntake(catalog, files), [files])

  const load = useCallback(async (batch: File[], options: { append?: boolean; preview?: string; handoff?: boolean } = {}) => {
    if (!batch.length) return
    const prev = options.append ? files : []
    if (prev.length + batch.length > MAX_INTAKE_FILES) {
      setIntakeError(`You can have up to ${MAX_INTAKE_FILES} files open at once. Remove some, then add more.`)
      return
    }
    const seq = ++fileSeq.current
    setIntakeError('')
    try {
      const checked = await Promise.all(batch.map((file, i) => inspectIntakeFile(file, ++serial.current, i === 0 ? options.preview : undefined)))
      if (seq !== fileSeq.current) return
      if (options.handoff) holdSource({ path: location.pathname, input: workspaceFiles })
      else holdSource(null)
      focusIntake.current = true
      const next = [...prev, ...checked]
      setFiles(next)
      setNotice(`${next.length} file${next.length === 1 ? '' : 's'} ready in this tab.`)
      if (remember) setRecentFiles(old => [...checked, ...old].slice(0, MAX_INTAKE_FILES))
    } catch {
      if (seq === fileSeq.current) setIntakeError('One of these files could not be read.')
    }
  }, [files, remember, location.pathname, workspaceFiles])

  const openFiles = useCallback((append = false) => { addToIntake.current = append; field.current?.click() }, [])

  const pasteFromClipboard = async () => {
    const seq = ++fileSeq.current
    setIntakeError('')
    try {
      const pasted = await readClipboardIntake()
      if (seq !== fileSeq.current) return
      if (!pasted.files.length) { setIntakeError('There’s no picture or text on your clipboard.'); return }
      void load(pasted.files, { preview: pasted.preview })
    } catch (error) {
      if (seq === fileSeq.current) {
        setIntakeError(error instanceof Error && error.message.includes('MiB') ? error.message : `The browser didn’t allow access to your clipboard. Press ${MOD} V on this page to paste instead.`)
      }
    }
  }

  const reopen = (file: IntakeFile) => {
    fileSeq.current++
    focusIntake.current = true
    holdSource(null)
    setIntakeError('')
    setFiles([file])
    setNotice('File reopened in this tab.')
  }

  const clearIntake = () => { fileSeq.current++; setFiles([]); setIntakeError(''); setNotice('Files cleared.') }
  const closeIntake = (id: number) => { fileSeq.current++; setFiles(s => s.filter(x => x.id !== id)); setIntakeError('') }
  const clearRecentFiles = () => setRecentFiles([])

  const surprise = useCallback(() => navigate(toolPath(catalog[Math.floor(Math.random() * catalog.length)])), [navigate])

  useEffect(() => { if (!remember) setRecentFiles([]) }, [remember])
  useEffect(() => { if (heldSource && heldSource.path !== location.pathname) holdSource(null) }, [heldSource, location.pathname])
  useEffect(() => {
    if (focusIntake.current && intakeHeading.current) {
      focusIntake.current = false
      intakeHeading.current.focus({ preventScroll: true })
      intakeHeading.current.scrollIntoView({ block: 'center' })
    }
  }, [files])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => { setMenu(false); setIntakeError(''); window.scrollTo(0, 0) }, [location.pathname])

  // After picking a tool in search, move focus to that tool's heading.
  useEffect(() => {
    if (!selectionNavigated.current || palette || !location.pathname.startsWith('/tools/')) return
    let attempts = 0
    let frame = 0
    const focus = () => {
      const heading = document.querySelector<HTMLElement>('.workspace-header h1')
      if (heading && !document.querySelector('[data-paperclip-search]')) {
        heading.focus({ preventScroll: true })
        if (document.activeElement === heading) return
      }
      if (++attempts < 60) frame = requestAnimationFrame(focus)
    }
    frame = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(frame)
  }, [location.key, location.pathname, palette])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          if (document.querySelector('[data-paperclip-search]')) setPalette(false)
          else openSearch()
        }
        if (e.key.toLowerCase() === 'o') { e.preventDefault(); openFiles() }
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey || editableTarget(e.target) || document.querySelector('[role="dialog"]')) return
      if (document.querySelector('[data-every-key]')) return // the keyboard tester wants these keys itself
      if (e.key === '/') { e.preventDefault(); openSearch() }
      if (e.key === '?') { e.preventDefault(); setHelp(true) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [openSearch, openFiles])

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !e.clipboardData || editableTarget(e.target) || document.querySelector('[role="dialog"]')) return
      const batch = clipboardFiles(e.clipboardData)
      if (batch.length) { e.preventDefault(); void load(batch); return }
      if (location.pathname !== '/') return
      try {
        const text = e.clipboardData.getData('text/plain')
        const file = clipboardTextFile(text)
        if (file) { e.preventDefault(); void load([file], { preview: text.slice(0, 180) }) }
      } catch (err) {
        setIntakeError(err instanceof Error ? err.message : 'That text could not be opened.')
      }
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [load, location.pathname])

  const launch = (id: string) => {
    selectionNavigated.current = true
    setPalette(false)
    const tool = lookup.get(id)
    navigate(tool ? toolPath(tool) : `/tools/${id}`)
  }

  // Once a tool has taken the files, shrink the panel to one line above it.
  const settled = activeAccepts && heldSource?.path !== location.pathname
  const intake = (intakeError || files.length > 0) && (
    <div className="intake-wrap">
      {intakeError && (
        <div className="intake-error" role="alert">
          <span>{intakeError}</span>
          <button type="button" className="pin" aria-label="Dismiss message" onClick={() => setIntakeError('')}><X size={16} aria-hidden="true" /></button>
        </div>
      )}
      {settled ? (
        <p className="intake-line"><FileText size={16} aria-hidden="true" /><span>{files.length === 1 ? files[0].file.name : `${files.length} files`} open in this tool</span><button type="button" onClick={clearIntake}>Clear</button></p>
      ) : files.length > 0 && (
        <section className="staging-panel intake-panel" aria-label="Open files">
          <header className="intake-header">
            <h2 ref={intakeHeading} tabIndex={-1}>{files.length === 1 ? 'What should we do with this?' : `What should we do with these ${files.length} files?`}</h2>
            <div className="button-row">
              <Button variant="secondary" onClick={() => openFiles(true)}><Upload aria-hidden="true" />Add files</Button>
              <Button variant="ghost" onClick={clearIntake}>Clear</Button>
            </div>
          </header>
          <ul className="intake-files">
            {files.map(f => (
              <li key={f.id}>
                <FileText size={18} aria-hidden="true" />
                <div className="intake-file-name">
                  <strong>{f.file.name}</strong>
                  <small>{formatLabel(f)}, {displaySize(f.file.size)}</small>
                </div>
                <button type="button" className="pin" aria-label={`Remove ${f.file.name}`} onClick={() => closeIntake(f.id)}><X size={16} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
          {files.length === 1 && files[0].preview && <pre className="intake-preview" aria-label="Pasted text preview">{files[0].preview}</pre>}
          {activeTool && !activeAccepts && <p className="muted">{activeTool.name} can’t open {files.length === 1 ? 'this file' : 'these files together'}. These tools can:</p>}
          {candidates.length > 0 ? (
            <div className="button-row intake-suggestions" id="intake-compatible-tools">
              {candidates.slice(0, showAll ? undefined : 6).map((t, i) => (
                <Button variant={i === 0 ? 'default' : 'secondary'} asChild key={t.id}><Link to={toolPath(t)}>{t.name}</Link></Button>
              ))}
              {candidates.length > 6 && (
                <Button type="button" variant="ghost" aria-controls="intake-compatible-tools" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
                  {showAll ? 'Show fewer' : `${candidates.length - 6} more`}
                </Button>
              )}
            </div>
          ) : <p className="muted">No tool opens {files.length === 1 ? 'this kind of file' : 'this mix of files'} yet.</p>}
        </section>
      )}
    </div>
  )

  const home = location.pathname === '/'

  return (
    <div
      className="app-shell"
      onDragEnter={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); dragDepth.current++; setDrag(true) } }}
      onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDrag(false) }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={e => {
        dragDepth.current = 0
        setDrag(false)
        if (e.defaultPrevented) return
        const batch = Array.from(e.dataTransfer.files)
        if (batch.length) { e.preventDefault(); void load(batch) }
      }}
    >
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="top">
        <Link className="top-brand" to="/" aria-label="Paperclip home"><img src="/paperclip.svg" alt="" width={30} height={30} /><span>Paperclip</span></Link>
        <button type="button" className="top-menu" aria-label="Tools menu" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={18} aria-hidden="true" /><span>Tools</span></button>
        <button type="button" className="top-search" aria-label="Search tools" aria-haspopup="dialog" aria-expanded={palette} onClick={openSearch}>
          <Search size={18} aria-hidden="true" /><span>Search {catalog.length} tools</span><kbd>{MOD} K</kbd>
        </button>
        <nav className="top-links" aria-label="Site">
          <NavLink to="/pricing">Pricing</NavLink>
          <NavLink to="/blog">Blog</NavLink>
        </nav>
        <NavLink className="top-icon top-pinned" to="/favorites" aria-label="Pinned tools"><Star size={18} aria-hidden="true" /></NavLink>
        <ThemeToggle />
        <NavLink className="top-icon" to="/account" aria-label="Account"><UserRound size={18} aria-hidden="true" /></NavLink>
      </header>

      <nav className="phone-navbar" aria-label="Quick navigation">
        <NavLink end to="/"><House size={20} aria-hidden="true" /><span>Home</span></NavLink>
        <NavLink to="/directory"><LayoutGrid size={20} aria-hidden="true" /><span>Tools</span></NavLink>
        <button type="button" aria-label="Search tools" aria-haspopup="dialog" aria-expanded={palette} onClick={openSearch}><Search size={20} aria-hidden="true" /><span>Search</span></button>
        <NavLink to="/recent"><History size={20} aria-hidden="true" /><span>Recent</span></NavLink>
        <NavLink to="/favorites"><Star size={20} aria-hidden="true" /><span>Pinned</span></NavLink>
      </nav>

      <main id="main" tabIndex={-1} className={home ? 'main main--home' : 'main'}>
        <input
          type="file"
          multiple
          hidden
          ref={field}
          onChange={e => { void load(Array.from(e.currentTarget.files ?? []), { append: addToIntake.current }); e.currentTarget.value = '' }}
          aria-label="Open local files"
        />
        {intake}
        <ErrorBoundary key={location.pathname} what="This page">
          <Suspense fallback={<p className="workspace-loading" role="status">Loading…</p>}>
            <Routes>
              <Route path="/" element={<Home openFiles={() => openFiles()} paste={() => void pasteFromClipboard()} recentFiles={recentFiles} reopen={reopen} />} />
              <Route path="/directory" element={<><SponsorSlot slot="directory-top" config={saas.config} userPlan={saas.user?.plan} /><Directory /></>} />
              <Route path="/categories/:category" element={<Category />} />
              <Route path="/tools/:tool" element={<Workspace saas={saas} files={workspaceFiles} onOutput={f => void load([f], { handoff: true })} />} />
              {SEO_SHORTCUT_ROUTES.map(r => <Route key={r.from} path={r.from} element={<Navigate to={r.to} replace />} />)}
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/account" element={<AccountPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/recent" element={<RecentPage files={recentFiles} reopen={reopen} clearFiles={clearRecentFiles} />} />
              <Route path="/favorites" element={<PinnedPage />} />
              <Route path="/settings" element={<SettingsPage clearRecentFiles={clearRecentFiles} />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/support" element={<SupportPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/blog/:note" element={<NotePage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="*" element={<NotFound title="Page not found" description={`Nothing lives at this address. Press ${MOD} K to search for a tool.`} />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>

      <footer className="foot">
        <strong>Paperclip</strong>
        <SponsorSlot slot="footer-sponsor" config={saas.config} userPlan={saas.user?.plan} />
        <nav aria-label="Categories">{categories.map(c => <Link key={c} to={`/categories/${slug(c)}`}>{c}</Link>)}</nav>
        <nav aria-label="Site links">
          <Link to="/directory">All tools</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/blog">Blog</Link>
          <Link to="/about">About</Link>
          <Link to="/contact">Contact</Link>
          <Link to="/support">Support</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/settings">Settings</Link>
          <button type="button" onClick={() => setHelp(true)}>Keyboard shortcuts</button>
          {SUPPORT_URL && <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">Buy a coffee</a>}
        </nav>
        <p className="foot-credit">
          Shreeharsh Did This
          <a href="https://github.com/shreeharsh-patil" target="_blank" rel="noopener noreferrer" aria-label="Shreeharsh on GitHub (opens in a new tab)">
            {/* The icon set has no brand marks, so GitHub's is drawn here. */}
            <svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>
            GitHub
          </a>
        </p>
      </footer>

      {drag && <div className="drop-overlay" aria-hidden="true"><WireGlyph shape="clip" /><strong>Let go to open</strong></div>}
      <div className="sr-only" role="status">{notice}</div>
      {!files.length && notice && <div className="toast-notice" aria-hidden="true">{notice}</div>}

      <Dialog.Root open={menu} onOpenChange={setMenu}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="drawer" aria-describedby={undefined}>
            <header><Dialog.Title>Tools</Dialog.Title><Dialog.Close className="pin" aria-label="Close menu"><X size={18} aria-hidden="true" /></Dialog.Close></header>
            <ul className="drawer-cats">
              {categories.map(c => (
                <li key={c} data-cat={slug(c)}>
                  <Link to={`/categories/${slug(c)}`} onClick={() => setMenu(false)}><WireGlyph shape={slug(c)} /><span>{c}</span><small>{toolsByCategory.get(c)?.length}</small></Link>
                </li>
              ))}
            </ul>
            <div className="button-row">
              <Button asChild><Link to="/directory" onClick={() => setMenu(false)}>All {catalog.length} tools<ArrowRight aria-hidden="true" /></Link></Button>
              <Button variant="secondary" onClick={() => { setMenu(false); surprise() }}><Dices aria-hidden="true" />Surprise me</Button>
            </div>
            <nav className="drawer-links" aria-label="More pages">
              {[['Recent', '/recent'], ['Pinned', '/favorites'], ['Pricing', '/pricing'], ['Blog', '/blog'], ['Contact', '/contact'], ['Settings', '/settings']].map(([word, to]) => <Link key={to} to={to} onClick={() => setMenu(false)}>{word}</Link>)}
            </nav>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={help} onOpenChange={setHelp}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="sheet" aria-describedby={undefined}>
            <header><Dialog.Title>Keyboard shortcuts</Dialog.Title><Dialog.Close className="pin" aria-label="Close shortcuts"><X size={18} aria-hidden="true" /></Dialog.Close></header>
            <dl>{SHORTCUTS.map(([keys, what]) => <div key={keys}><dt>{what}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={palette} onOpenChange={setPalette}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            data-paperclip-search
            className="command-dialog"
            onCloseAutoFocus={e => { e.preventDefault(); if (!selectionNavigated.current) returnFocus.current?.focus() }}
          >
            <SearchBody launch={launch} close={() => setPalette(false)} recentFiles={recentFiles} reopen={reopen} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
