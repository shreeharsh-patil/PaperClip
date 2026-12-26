import '../utility-workbench.css'
import '../office-suite/office-suite.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react'
import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import { safeStorage } from '../../safe-storage'
import { OfficeNav } from '../office-suite/OfficeNav'
import { calcDocumentTotals } from './business-core'
import { documentErrors, documentHtml, documentKinds, documentMoney, fileSlug, localDay, numericItems, printHtml, saveBlob, type DocConfig, type DocState, type DocumentKind, type Item } from './document-core'

const makeDefaultDoc = (config: DocConfig): DocState => ({
  number: `${config.prefix}-${new Date().getFullYear()}-001`, date: localDay(), second: localDay(config.secondDays), reference: '',
  from: config.layout === 'expense' ? 'Your name' : 'Your business', fromDetails: '', to: config.layout === 'expense' ? 'Finance team' : 'Client name', toDetails: '',
  currency: '$', tax: config.tax, discount: '0', notes: config.notes,
  items: config.items.map((item, i) => ({ id: i + 1, description: '', qty: '1', rate: '0', date: localDay(), category: '', ordered: '1', ...item })),
})

function loadDraft(key: string, fallback: DocState): DocState {
  const raw = safeStorage.getItem(key)
  if (typeof raw !== 'string') return fallback
  try {
    const parsed = JSON.parse(raw) as Partial<DocState>
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items) || !parsed.items.length) return fallback
    return {
      ...fallback,
      ...parsed,
      items: parsed.items.map((item, idx) => ({
        id: typeof item?.id === 'number' ? item.id : idx + 1,
        description: typeof item?.description === 'string' ? item.description : '',
        qty: typeof item?.qty === 'string' ? item.qty : '1',
        rate: typeof item?.rate === 'string' ? item.rate : '0',
        date: typeof item?.date === 'string' ? item.date : localDay(),
        category: typeof item?.category === 'string' ? item.category : '',
        ordered: typeof item?.ordered === 'string' ? item.ordered : '1',
      })),
    }
  } catch { return fallback }
}

export default function DocumentBuilder({ kind }: { kind: DocumentKind }) {
  const config: DocConfig = documentKinds[kind], { layout } = config
  const draftKey = `paperclip:draft:doc:${kind}`
  const initialDoc = useMemo(() => loadDraft(draftKey, makeDefaultDoc(config)), [draftKey, config])
  const nextId = useRef(Math.max(0, ...initialDoc.items.map(i => i.id)) + 1)
  const [printError, setPrintError] = useState('')
  const [status, setStatus] = useState('')
  const [doc, setDoc] = useState<DocState>(initialDoc)

  useEffect(() => {
    safeStorage.setItem(draftKey, JSON.stringify(doc))
  }, [draftKey, doc])

  const set = (patch: Partial<DocState>) => { setStatus(''); setDoc(prev => ({ ...prev, ...patch })) }
  const setItem = (id: number, patch: Partial<Item>) => { setStatus(''); setDoc(prev => ({ ...prev, items: prev.items.map(i => i.id === id ? { ...i, ...patch } : i) })) }
  const resetSample = () => {
    safeStorage.removeItem(draftKey)
    const fresh = makeDefaultDoc(config)
    nextId.current = fresh.items.length + 1
    setDoc(fresh)
    setPrintError('')
    setStatus('Reset to sample.')
  }
  const errors = documentErrors(layout, doc)
  const items = numericItems(layout, doc.items)
  const totals = calcDocumentTotals(items, Number(doc.tax), Number(doc.discount))
  const cash = (n: number) => documentMoney(doc.currency, n)
  const units = () => Number(items.reduce((sum, i) => sum + i.qty, 0).toPrecision(12)).toLocaleString('en-US')
  const html = errors.length ? '' : documentHtml(kind, doc)
  const taxed = layout === 'priced' || layout === 'hours'
  const stats: [string, string][] = layout === 'slip' ? [['Lines', String(items.length)], [config.total, units()]]
    : taxed ? [['Subtotal', cash(totals.subtotal)], ['Discount', cash(-totals.discount)], ['Tax', cash(totals.tax)], ...(layout === 'hours' ? [['Total hours', units()] as [string, string]] : []), [config.total, cash(totals.total)]]
      : [[config.total, cash(totals.total)]]

  const cell = (item: Item, key: 'description' | 'qty' | 'rate' | 'ordered' | 'category' | 'date', label: string, wide = false) =>
    <label className={`field${wide ? ' doc-line-wide' : ''}`}>{label}<input type={key === 'date' ? 'date' : 'text'} inputMode={['qty', 'rate', 'ordered'].includes(key) ? 'decimal' : undefined}
      value={item[key]} onChange={e => setItem(item.id, { [key]: e.target.value })} /></label>

  return <div className="pc-office">
    {kind === 'invoice-generator' && <OfficeNav toolId={kind} />}
    <div className="pc-doc-split">
      <div className="form-stack">
        <div className="calc-fields">
          <label className="field">{config.title} number<input value={doc.number} onChange={e => set({ number: e.target.value })} /></label>
          <label className="field">Date<input type="date" value={doc.date} onChange={e => set({ date: e.target.value })} /></label>
          {config.second && <label className="field">{config.second}<input type="date" value={doc.second} onChange={e => set({ second: e.target.value })} /></label>}
          {config.reference && <label className="field">{config.reference}<input value={doc.reference} onChange={e => set({ reference: e.target.value })} /></label>}
          {layout !== 'slip' && <label className="field">Currency symbol or code<input value={doc.currency} maxLength={5} onChange={e => set({ currency: e.target.value })} /></label>}
        </div>
        <div className="calc-fields">
          <div className="form-stack">
            <label className="field">{config.from}<input value={doc.from} onChange={e => set({ from: e.target.value })} /></label>
            <TextField label={`${config.from}: address and details`} rows={3} value={doc.fromDetails} onValueChange={fromDetails => set({ fromDetails })} />
          </div>
          <div className="form-stack">
            <label className="field">{config.to}<input value={doc.to} onChange={e => set({ to: e.target.value })} /></label>
            <TextField label={`${config.to}: address and details`} rows={3} value={doc.toDetails} onValueChange={toDetails => set({ toDetails })} />
          </div>
        </div>

        <div className="form-stack" role="group" aria-label="Line items">
          <strong>{layout === 'hours' ? 'Time entries' : layout === 'expense' ? 'Expenses' : 'Line items'}</strong>
          {doc.items.map((item, i) => <div key={item.id} className="doc-line">
            {cell(item, 'description', layout === 'hours' ? 'Work done' : 'Description', true)}
            {(layout === 'hours' || layout === 'expense') && cell(item, 'date', 'Date')}
            {layout === 'expense' && cell(item, 'category', 'Category')}
            {layout === 'slip' && cell(item, 'ordered', 'Ordered')}
            {layout !== 'expense' && cell(item, 'qty', layout === 'hours' ? 'Hours' : layout === 'slip' ? 'Shipped' : 'Quantity')}
            {layout !== 'slip' && cell(item, 'rate', layout === 'expense' ? 'Amount' : layout === 'hours' ? 'Hourly rate' : 'Unit price')}
            <button type="button" className="button button-ghost icon-button" aria-label={`Remove line ${i + 1}`} disabled={doc.items.length === 1} onClick={() => setDoc(prev => ({ ...prev, items: prev.items.filter(x => x.id !== item.id) }))}><Trash2 size={16} /></button>
          </div>)}
          <div><button type="button" className="button" onClick={() => { const id = nextId.current++; setDoc(prev => ({ ...prev, items: [...prev.items, { id, description: '', qty: '1', rate: layout === 'hours' ? prev.items.at(-1)!.rate : '0', date: localDay(), category: '', ordered: '1' }] })) }}><Plus size={15} /> Add line</button></div>
        </div>

        {taxed && <div className="calc-fields">
          <label className="field">Discount (%)<input inputMode="decimal" value={doc.discount} onChange={e => set({ discount: e.target.value })} /></label>
          <label className="field">Tax (%), after discount<input inputMode="decimal" value={doc.tax} onChange={e => set({ tax: e.target.value })} /></label>
        </div>}
        <TextField label="Notes" format="prose" rows={2} value={doc.notes} onValueChange={notes => set({ notes })} onStyledChange={notesHtml => set({ notesHtml })} />

        {errors.length ? <div className="intake-error" role="alert">{errors.slice(0, 5).map(e => <p key={e}>{e}</p>)}</div>
          : <div className="utility-stats calc-stats" role="status">{stats.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>}
        <div className="button-row">
          <button type="button" className="button button-primary" disabled={!html} onClick={() => setPrintError(printHtml(html))}><Printer size={15} /> Print or save as PDF</button>
          <button type="button" className="button" disabled={!html} onClick={() => saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${fileSlug(doc.number, kind)}.html`)}><Download size={15} /> Download HTML</button>
          <TextWorkspaceAction name={config.title} format="html" value={html} />
          <button type="button" className="button button-ghost" onClick={resetSample}><RotateCcw size={14} aria-hidden="true" /> Reset sample</button>
        </div>
        {printError && <p className="intake-error" role="alert">{printError}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>

      <div className="pc-doc-frame-wrap">
        <div className="pc-doc-frame-head">
          <span>Live preview</span>
          <span>Draft saved locally</span>
        </div>
        {html ? (
          <iframe className="pc-doc-frame" title={`${config.title} live preview`} srcDoc={html} sandbox="" />
        ) : (
          <div className="empty-state">Fix the numbers on the left to update the preview.</div>
        )}
      </div>
    </div>
  </div>
}
