import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { catalog, categories, categoryDescriptions, matching, slug, toolFormatGroups, toolsByCategory } from '../catalog'
import { usePrefs } from '../preferences'
import { Rows } from '../shell/Tile'
import { WireGlyph } from '../shell/Wire'
import { NotFound, usePageTitle } from '../shell/page'

const PAGE = 48

export function Category() {
  const { category } = useParams()
  const cat = categories.find(c => slug(c) === category?.toLowerCase())
  if (!cat) return <NotFound title="Category not found" description="That category doesn’t exist. Open the Tools menu to see all of them." />
  return <Directory key={cat} category={cat} />
}

export function Directory({ category }: { category?: string }) {
  // The query lives in the URL so a search can be linked to, and survives Back.
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const wanted = params.get('category') ?? ''
  const filter = categories.find(c => slug(c) === wanted.toLowerCase()) ?? ''
  const format = params.get('format') ?? ''
  const sort = params.get('sort') ?? 'best'
  const [visible, setVisible] = useState(PAGE)
  const recentIds = usePrefs(s => s.recent)
  const cat = category ?? (filter || undefined)
  const deferred = useDeferredValue(query)

  const set = (key: string, value: string) => {
    setParams(old => {
      const next = new URLSearchParams(old)
      if (value) next.set(key, value)
      else next.delete(key)
      if (key === 'category') next.delete('format')
      return next
    }, { replace: true, preventScrollReset: true })
  }
  useEffect(() => setVisible(PAGE), [query, filter, format, sort])

  const base = useMemo(() => matching(deferred, cat), [deferred, cat])
  const formats = useMemo(() => {
    const counts = new Map<string, number>()
    for (const tool of base) for (const g of toolFormatGroups(tool)) counts.set(g, (counts.get(g) ?? 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [base])
  const list = useMemo(() => {
    const kept = format ? base.filter(t => toolFormatGroups(t).includes(format)) : base
    if (sort === 'az') return [...kept].sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'recent') {
      const place = (id: string) => { const i = recentIds.indexOf(id); return i < 0 ? Infinity : i }
      return [...kept].sort((a, b) => { const x = place(a.id), y = place(b.id); return x === y ? 0 : x - y })
    }
    return kept
  }, [base, format, sort, recentIds])

  const name = category ? `${category} tools` : 'All tools'
  usePageTitle(name, category ? categoryDescriptions[category] : 'Find a tool by name, action or file type.')

  return (
    <>
      <header className="banner" data-cat={category ? slug(category) : 'text'}>
        <div>
          <h1>{name}</h1>
          <p>{category ? categoryDescriptions[category] : 'Search by name, by what you want to do, or by file type.'}</p>
        </div>
        <WireGlyph shape={category ? slug(category) : 'clip'} />
      </header>

      <div className="finder">
        <label className="finder-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search {name}</span>
          <input type="search" maxLength={120} placeholder={`Search ${category ? toolsByCategory.get(category)?.length : catalog.length} tools`} value={query} onChange={e => set('q', e.target.value)} />
        </label>
        {!category && (
          <label className="finder-select">
            <span>Category</span>
            <select value={filter && slug(filter)} onChange={e => set('category', e.target.value)}>
              <option value="">All</option>
              {categories.map(c => <option key={c} value={slug(c)}>{c}</option>)}
            </select>
          </label>
        )}
        <label className="finder-select">
          <span>File type</span>
          <select value={format} onChange={e => set('format', e.target.value)}>
            <option value="">Any</option>
            {format && !formats.some(([g]) => g === format) && <option value={format}>{format} (0)</option>}
            {formats.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}
          </select>
        </label>
        <label className="finder-select">
          <span>Sort</span>
          <select value={sort} onChange={e => set('sort', e.target.value === 'best' ? '' : e.target.value)}>
            <option value="best">Best match</option>
            <option value="az">A to Z</option>
            <option value="recent">Recently used</option>
          </select>
        </label>
      </div>
      <p className="finder-count" role="status">{list.length} {list.length === 1 ? 'tool' : 'tools'}</p>

      {list.length > 0 ? <Rows items={list.slice(0, visible)} /> : (
        <div className="empty-state">
          <p>No tools match. Try a file type like “csv”, or an action like “merge”.</p>
          <button type="button" className="button" onClick={() => setParams({}, { replace: true })}>Clear filters</button>
        </div>
      )}
      {list.length > visible && (
        <p className="wall-more"><button type="button" className="button" onClick={() => setVisible(n => n + PAGE)}>Show {Math.min(PAGE, list.length - visible)} more</button></p>
      )}

      {category && (
        <nav className="hop" aria-label="Other categories">
          {categories.filter(c => c !== category).map(c => <Link key={c} data-cat={slug(c)} to={`/categories/${slug(c)}`}>{c}</Link>)}
        </nav>
      )}
    </>
  )
}
