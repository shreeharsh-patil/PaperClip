import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import * as Dialog from '@radix-ui/react-dialog'
import { Copy, FileText, Search } from 'lucide-react'
import { byIds, catalog, categories, matching, slug, toolsByCategory } from '../catalog'
import type { IntakeFile } from '../intake'
import { usePrefs } from '../preferences'
import { quickAnswer } from '../quick-answer'
import { WireGlyph } from './Wire'

const chips = 'command-chips'

export function SearchBody({ launch, close, recentFiles, reopen }: {
  launch: (id: string) => void
  close: () => void
  recentFiles: IntakeFile[]
  reopen: (file: IntakeFile) => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [copied, setCopied] = useState(false)
  const recents = usePrefs(s => s.recent)
  const answer = useMemo(() => quickAnswer(query), [query])
  const q = query.trim().toLowerCase()

  const entries = useMemo(() => {
    const found = matching(query)
    return q ? found.slice(0, 30) : [...new Set([...byIds(recents), ...found])].slice(0, 20)
  }, [query, q, recents])
  const cats = q ? categories.filter(c => c.toLowerCase().includes(q)).slice(0, 4) : []
  const files = recentFiles.filter(f => !q || f.file.name.toLowerCase().includes(q)).slice(0, 3)
  const entry = entries[active]

  useEffect(() => {
    if (entry) document.getElementById('search-option-' + entry.id)?.scrollIntoView({ block: 'nearest' })
  }, [entry])

  const copy = async () => {
    if (!answer) return
    try { await navigator.clipboard.writeText(answer.value); setCopied(true) } catch { /* the value stays on screen to select */ }
  }

  return (
    <>
      <Dialog.Title className="sr-only">Search tools</Dialog.Title>
      <Dialog.Description className="sr-only">Find a tool. Use up and down arrows and press Enter to open.</Dialog.Description>
      <div className="command-search">
        <Search size={20} aria-hidden="true" />
        <input
          placeholder="Search tools, or try 5 km to miles"
          aria-label="Search tools"
          role="combobox"
          aria-expanded="true"
          aria-controls="paperclip-search-results"
          aria-autocomplete="list"
          aria-activedescendant={entry ? 'search-option-' + entry.id : undefined}
          maxLength={120}
          value={query}
          onChange={e => { setQuery(e.target.value); setActive(0); setCopied(false) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (entries.length) setActive(v => (v + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length)
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              if (entry) { e.preventDefault(); launch(entry.id) }
              else if (answer) { e.preventDefault(); void copy() }
            }
          }}
        />
        <Dialog.Close className="button button-ghost" aria-label="Close search">Esc</Dialog.Close>
      </div>

      {answer && (
        <div className="command-answer" role="status">
          <span>{answer.detail} =</span>
          <strong>{answer.value}</strong>
          <button type="button" className="button" onClick={() => void copy()}><Copy aria-hidden="true" />{copied ? 'Copied' : 'Copy'}</button>
        </div>
      )}
      {(cats.length > 0 || files.length > 0) && (
        <div className={chips}>
          {cats.map(c => <Link key={c} data-cat={slug(c)} to={`/categories/${slug(c)}`} onClick={close}>All {toolsByCategory.get(c)?.length} {c} tools</Link>)}
          {files.map(f => <button key={f.id} type="button" onClick={() => { close(); reopen(f) }}><FileText size={14} aria-hidden="true" />{f.file.name}</button>)}
        </div>
      )}
      <ul className="command-results" id="paperclip-search-results" role="listbox" aria-label="Matching tools">
        {entries.map((t, i) => (
          <li
            key={t.id}
            id={'search-option-' + t.id}
            role="option"
            aria-selected={i === active}
            data-cat={slug(t.category)}
            onMouseDown={e => e.preventDefault()}
            onClick={() => launch(t.id)}
          >
            <span className="row-mark"><WireGlyph shape={slug(t.category)} /></span>
            <span>{t.name}</span>
            <small>{t.category}</small>
          </li>
        ))}
      </ul>
      {!entries.length && !answer && <p className="empty-state">No tools match. Try a file type or an action.</p>}
      <div className="command-footer"><span>↑ ↓ to move</span><span>Enter to open</span><span>{catalog.length} tools</span></div>
    </>
  )
}
