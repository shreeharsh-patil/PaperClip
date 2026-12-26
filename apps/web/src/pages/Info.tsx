import { useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { byIds, catalog, categories } from '../catalog'
import { Button } from '../components/button'
import { clearAllLocalDb } from '../lib/idb'
import { NOTES } from '../notes'
import { usePrefs } from '../preferences'
import { isPaperclipKey, lastSaveFailed } from '../safe-storage'
import { feedbackApi } from '../saas/api'
import { displaySize } from '../shell/file-label'
import { CONTACT_EMAIL, NotFound, PageHead, SUPPORT_URL, usePageTitle } from '../shell/page'
import { Rows } from '../shell/Tile'
import { WireGlyph } from '../shell/Wire'

export function SettingsPage({ clearRecentFiles }: { clearRecentFiles: () => void }) {
  const pref = usePrefs()
  const [done, setDone] = useState('')
  const [sure, setSure] = useState(false)
  usePageTitle('Settings', 'Choose how Paperclip looks and what it remembers in this browser.')

  const bytes = useMemo(() => {
    try {
      return Object.keys(localStorage).filter(isPaperclipKey).reduce((n, k) => n + (k.length + (localStorage.getItem(k)?.length ?? 0)) * 2, 0)
    } catch { return 0 }
  }, [pref.theme, pref.favorites, pref.recent, pref.remember, done])

  const erase = () => {
    if (!sure) { setSure(true); return }
    void clearAllLocalDb()
    clearRecentFiles()
    pref.reset()
    try {
      for (const key of Object.keys(localStorage)) if (isPaperclipKey(key) && key !== 'paperclip-preferences-v1') localStorage.removeItem(key)
    } catch { /* storage is blocked, so there is nothing saved */ }
    setSure(false)
    setDone('Everything Paperclip saved in this browser has been erased.')
  }

  return (
    <>
      <PageHead title="Settings">Saved in this browser only.</PageHead>
      <div className="tool-panel form-stack narrow">
        <label className="field">
          Appearance
          <select value={pref.theme} onChange={e => pref.themeSet(e.target.value as typeof pref.theme)}>
            <option value="system">Match my device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={pref.remember} onChange={e => pref.setRemember(e.target.checked)} /> Remember recent tools and files</label>
        <div className="utility-stats">
          <div><span>Saved on this device</span><strong>{displaySize(bytes)}</strong></div>
          <div><span>Pinned tools</span><strong>{pref.favorites.length}</strong></div>
          <div><span>Recent tools</span><strong>{pref.recent.length}</strong></div>
        </div>
        <div className="button-row">
          <Button variant="secondary" onClick={() => { pref.clear(); clearRecentFiles(); setDone('History cleared.') }}>Clear history</Button>
          <Button variant="secondary" className="button-danger" onClick={erase} onBlur={() => setSure(false)}>{sure ? 'Erase pins, history and presets?' : 'Erase all local data'}</Button>
        </div>
        {lastSaveFailed() && <p className="intake-error" role="alert">This browser’s storage is full or switched off, so changes here last only until you reload.</p>}
        <p className="muted" role="status">{done}</p>
      </div>
    </>
  )
}

export function PrivacyPage() {
  usePageTitle('Privacy', 'What stays on your device and what Paperclip’s server receives.')
  return (
    <article className="prose">
      <PageHead title="Privacy">Files you open in a tool stay on your device.</PageHead>
      <h2>Your files</h2>
      <p>Tools read your file into this tab, process it there and save the result back to your device. Files you have open are held in the tab’s memory and are gone when you close or reload it.</p>
      <h2>Saved in this browser</h2>
      <p>Your theme, pinned tools, tool history and presets are kept in this browser’s storage. You can clear them, or turn history off, in <Link to="/settings">Settings</Link>. Paperclip reads your clipboard only when you paste.</p>
      <h2>What reaches our server</h2>
      <p>Your browser downloads the site’s own code. If you create an account, we store your name, email address, a scrambled (hashed) password, and your plan and invoices. If you send a message through the contact form, we store what you typed.</p>
      <p>If the person running this site has turned on usage counts, your browser also sends the name of each tool you open and, when something breaks, the page address and type of error. Your files, what you type and your account are never included. Nothing is sent if your browser asks sites not to track you.</p>
    </article>
  )
}

export function AboutPage() {
  usePageTitle('About', 'What Paperclip is and why it runs in your browser.')
  return (
    <article className="prose">
      <PageHead title="About">Small jobs, done where the file already is.</PageHead>
      <p>Most file jobs are tiny: shrink a photo, join two PDFs, tidy a spreadsheet. Sending the file to a stranger’s server first makes no sense when the browser you already have open can do it.</p>
      <p>Paperclip collects {catalog.length} of those jobs in {categories.length} categories. The tools are free and need no account. Paid plans are for people who want extras such as Business API keys.</p>
      <div className="button-row">
        <Link className="button button-primary" to="/directory">See all tools</Link>
        <Link className="button" to="/pricing">See plans</Link>
      </div>
    </article>
  )
}

export function BlogPage() {
  usePageTitle('Blog', 'Short, practical notes on files, formats and privacy.')
  return (
    <>
      <PageHead title="Blog">Short, practical notes on files, formats and privacy.</PageHead>
      <ul className="notes">
        {NOTES.map(n => (
          <li key={n.slug} data-cat={n.wire}>
            <Link to={`/blog/${n.slug}`}>
              <span className="tile-cover" aria-hidden="true"><WireGlyph shape={n.wire} /></span>
              <h2>{n.title}</h2>
              <p>{n.summary}</p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

export function NotePage() {
  const { note } = useParams()
  const n = NOTES.find(x => x.slug === note)
  if (!n) return <NotFound title="Post not found" description="That post doesn’t exist. The blog has the full list." />
  return <NoteBody key={n.slug} n={n} />
}

function NoteBody({ n }: { n: (typeof NOTES)[number] }) {
  usePageTitle(n.title, n.summary)
  return (
    <>
      <article className="prose">
        <PageHead title={n.title}>{n.summary}</PageHead>
        {n.body.map(b => <section key={b.text}>{b.heading && <h2>{b.heading}</h2>}<p>{b.text}</p></section>)}
      </article>
      <section className="block"><header><h2>Tools for this</h2></header><Rows items={byIds(n.tools)} /></section>
    </>
  )
}

export function ContactPage() {
  usePageTitle('Contact', 'Report a bug, ask for a tool or ask a question.')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'failed'>('idle')
  const send = async (e: FormEvent) => {
    e.preventDefault()
    setState('busy')
    try {
      await feedbackApi.submit({ message: message.trim(), ...(email.trim() ? { contactEmail: email.trim() } : {}) })
      setMessage('')
      setState('sent')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <PageHead title="Contact">Report a bug, ask for a tool, or ask a question.</PageHead>
      <form className="tool-panel form-stack narrow" onSubmit={e => void send(e)}>
        <label className="field">
          Message
          <textarea required minLength={3} maxLength={1000} value={message} onChange={e => { setMessage(e.target.value); if (state !== 'busy') setState('idle') }} placeholder="Which tool, what you did, and what happened" />
        </label>
        <label className="field">
          Email, if you’d like a reply
          <input type="email" value={email} autoComplete="email" onChange={e => setEmail(e.target.value)} />
        </label>
        <div className="button-row"><Button type="submit" disabled={state === 'busy'}>{state === 'busy' ? 'Sending…' : 'Send message'}</Button></div>
        <p role="status" className={state === 'failed' ? 'intake-error' : 'muted'} hidden={state === 'idle' || state === 'busy'}>
          {state === 'sent' ? 'Sent. Thank you.' : 'Your message couldn’t be sent because our server isn’t responding. It’s still in the box above, so you can try again later.'}
        </p>
        {CONTACT_EMAIL && <p className="muted">Or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      </form>
    </>
  )
}

export function SupportPage() {
  usePageTitle('Support Paperclip', 'Ways to help keep Paperclip going.')
  return (
    <article className="prose">
      <PageHead title="Support Paperclip">The tools are free. These are the ways to help.</PageHead>
      <ul>
        {SUPPORT_URL && <li><a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">Buy the maker a coffee</a>.</li>}
        <li>Choose a <Link to="/pricing">paid plan</Link> if the extras are useful to you.</li>
        <li><Link to="/contact">Report a tool that gets something wrong</Link>. A clear bug report is worth a lot.</li>
        <li>Send a tool’s link to someone who needs it.</li>
      </ul>
      <p><Link className="button button-primary" to="/directory">See all tools<ArrowRight aria-hidden="true" /></Link></p>
    </article>
  )
}
