import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download, Plus, Trash2 } from 'lucide-react'
import { TextField } from '../../components/text-workspace/TextField'
import { loadLocalDraft, saveLocalDraft } from '../../lib/idb'
import { calculateGpa, describeCron, nextRuns, parseCron, ppfMaturity, readNumber } from './core'

type Props = { toolId: string; files?: File[] }

function downloadText(content: string, filename: string, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

const rupees = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`
const cronExpression = (fields: string[]) => fields.map(field => field.trim() || '?').join(' ')

export default function ProductivitySuiteTool({ toolId, files }: Props) {
  const [copied, setCopied] = useState('')
  const copy = async (val: string) => {
    try { await navigator.clipboard.writeText(val); setCopied('Copied') }
    catch { setCopied('Copy blocked') }
    setTimeout(() => setCopied(''), 1600)
  }

  // GPA / CGPA state
  const [courses, setCourses] = useState([
    { name: toolId === 'cgpa-calculator' ? 'Semester 1' : 'Mathematics', credits: '4', gradePoints: '9' },
    { name: toolId === 'cgpa-calculator' ? 'Semester 2' : 'Computer Science', credits: '4', gradePoints: '9.5' },
    { name: toolId === 'cgpa-calculator' ? 'Semester 3' : 'Physics', credits: '3', gradePoints: '8.5' },
  ])
  const [scale, setScale] = useState<10 | 4>(10)

  // Notepad & Checklist state (IndexedDB-backed)
  const [noteText, setNoteText] = useState('Paperclip local scratchpad — stored in IndexedDB on this device.')
  const [checklist, setChecklist] = useState([
    { id: '1', label: 'Verify local privacy headers', done: true },
    { id: '2', label: 'Export final PDF report', done: false },
  ])
  const [newItem, setNewItem] = useState('')
  const [savedNotice, setSavedNotice] = useState('')

  const [storeError, setStoreError] = useState('')
  const touched = useRef(false), saveId = useRef(0), openedFile = useRef<File | undefined>(undefined)

  const saveNote = (value: string) => {
    touched.current = true
    setNoteText(value); setSavedNotice('Saving…')
    const id = ++saveId.current
    void saveLocalDraft({ id: 'tool:notepad', toolId: 'notepad', title: 'Notepad', content: value }).then(
      () => { if (id === saveId.current) setSavedNotice(typeof indexedDB === 'undefined' ? 'Kept until you close this tab. This browser has no local storage.' : 'Saved on this device.') },
      () => { if (id === saveId.current) setSavedNotice('Could not save. Download a copy to keep your text.') })
  }
  const openNote = async (file?: File) => {
    if (!file) return
    setStoreError('')
    if (file.size > 2 * 1024 * 1024) { setStoreError('Choose a text file up to 2 MiB.'); return }
    try { saveNote(await file.text()) } catch { setStoreError('Could not read that file.') }
  }

  useEffect(() => {
    if (toolId === 'notepad') {
      // An empty saved note is still a saved note, and typing beats a slow load.
      void loadLocalDraft('tool:notepad').then(d => { if (d && !touched.current) setNoteText(d.content) })
    }
    if (toolId === 'checklist-generator') {
      void loadLocalDraft('tool:checklist').then(d => {
        if (!d?.content || touched.current) return
        try {
          const items: unknown = JSON.parse(d.content)
          if (Array.isArray(items)) setChecklist(items.filter(item => typeof item?.label === 'string').map((item, i) => ({ id: String(item.id ?? i), label: item.label, done: item.done === true })))
        } catch { /* a damaged draft keeps the sample list */ }
      })
    }
  }, [toolId])
  useEffect(() => {
    const file = files?.[0]
    if (toolId === 'notepad' && file && openedFile.current !== file) { openedFile.current = file; void openNote(file) }
  }, [files, toolId])

  // Expense calculator state
  const [expenses, setExpenses] = useState([
    { label: 'Hosting & Domain', amount: '1200' },
    { label: 'Design Assets', amount: '800' },
  ])
  const [splitPeople, setSplitPeople] = useState('2')
  const [taxPct, setTaxPct] = useState('0')

  // Financial / Comparison state
  const [ppfMonthly, setPpfMonthly] = useState('5000')
  const [ppfRate, setPpfRate] = useState('7.1')
  const [ppfYears, setPpfYears] = useState('15')
  const [hraBasic, setHraBasic] = useState('50000')
  const [hraReceived, setHraReceived] = useState('20000')
  const [hraRent, setHraRent] = useState('18000')
  const [hraMetro, setHraMetro] = useState(true)
  const [packs, setPacks] = useState({ aPrice: '120', aQty: '250', bPrice: '210', bQty: '500' })

  // Cron builder
  const [cronMin, setCronMin] = useState('0')
  const [cronHour, setCronHour] = useState('9')
  const [cronDom, setCronDom] = useState('*')
  const [cronMon, setCronMon] = useState('*')
  const [cronDow, setCronDow] = useState('1-5')

  // JWT Generator
  const [jwtPayload, setJwtPayload] = useState('{"sub":"demo-user","role":"pro"}')
  const [jwtSecret, setJwtSecret] = useState('local-dev-secret')
  const [jwtToken, setJwtToken] = useState('')
  const [jwtError, setJwtError] = useState('')
  const cron = useMemo(() => {
    try { const schedule = parseCron([cronMin, cronHour, cronDom, cronMon, cronDow]); return { summary: describeCron(schedule), runs: nextRuns(schedule, new Date()) } }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'This schedule is not valid.' } }
  }, [cronMin, cronHour, cronDom, cronMon, cronDow])

  if (toolId === 'gpa-calculator' || toolId === 'cgpa-calculator') {
    const isCgpa = toolId === 'cgpa-calculator'
    const problem = courses.map(({ name, credits, gradePoints }, i) => {
      const label = name.trim() || `Row ${i + 1}`, c = readNumber(credits), g = readNumber(gradePoints)
      return c === null || c <= 0 ? `${label}: enter credits above 0.` : g === null || g < 0 || g > scale ? `${label}: enter a grade from 0 to ${scale}.` : ''
    }).find(Boolean) ?? (courses.length ? '' : 'Add at least one row.')
    const { gpa, totalCredits } = calculateGpa(problem ? [] : courses.map(row => ({ name: row.name, credits: Number(row.credits), gradePoints: Number(row.gradePoints) })))
    const pct = scale === 10 ? (gpa * 9.5).toFixed(1) : ((gpa / 4) * 100).toFixed(1)
    return (
      <div className="form-stack">
        <label className="field">Grading scale
          <select value={scale} onChange={e => setScale(Number(e.target.value) as 10 | 4)}>
            <option value={10}>10.0 Scale (India / CBCS)</option>
            <option value={4}>4.0 Scale (US / Standard)</option>
          </select>
        </label>
        {courses.map((c, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto', gap: '.5rem', alignItems: 'end' }}>
            <label className="field">{isCgpa ? 'Semester / Subject' : 'Course'}<input value={c.name} onChange={e => setCourses(prev => prev.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))} /></label>
            <label className="field">Credits<input type="number" min={0.5} step={0.5} value={c.credits} onChange={e => setCourses(prev => prev.map((x, idx) => idx === i ? { ...x, credits: e.target.value } : x))} /></label>
            <label className="field">{isCgpa ? 'SGPA / Grade' : 'Grade Points'}<input type="number" min={0} max={scale} step={0.1} value={c.gradePoints} onChange={e => setCourses(prev => prev.map((x, idx) => idx === i ? { ...x, gradePoints: e.target.value } : x))} /></label>
            <button type="button" className="button" aria-label={`Remove ${c.name || `row ${i + 1}`}`} onClick={() => setCourses(prev => prev.filter((_, idx) => idx !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <div className="button-row">
          <button type="button" className="button" onClick={() => setCourses(prev => [...prev, { name: `${isCgpa ? 'Semester' : 'Course'} ${prev.length + 1}`, credits: '3', gradePoints: scale === 10 ? '8.5' : '3.5' }])}><Plus size={14} /> Add row</button>
        </div>
        {problem ? <p className="intake-error" role="alert">{problem}</p> : <div className="utility-stats" role="status">
          <div><span>{isCgpa ? 'CGPA' : 'GPA'}</span><strong>{gpa.toFixed(2)} / {scale}</strong></div>
          <div><span>Total credits</span><strong>{Number(totalCredits.toFixed(2))}</strong></div>
          <div><span>Approx. percentage</span><strong>{pct}%</strong></div>
        </div>}
        <p className="muted">{scale === 10 ? 'Percentage uses the common grade × 9.5 rule. Some universities publish their own formula.' : 'Percentage is the simple share of 4.0.'}</p>
      </div>
    )
  }

  if (toolId === 'notepad') {
    const words = noteText.trim() ? noteText.trim().split(/\s+/).length : 0
    return (
      <div className="form-stack">
        <label className="field">Open a text file (replaces this note)<input type="file" accept=".txt,.md,text/plain" onChange={e => { void openNote(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} /></label>
        {storeError && <p className="intake-error" role="alert">{storeError}</p>}
        <TextField label="Local notepad" rows={12} value={noteText} onValueChange={saveNote} />
        <div className="utility-stats" role="status">
          <div><span>Words</span><strong>{words}</strong></div>
          <div><span>Characters</span><strong>{[...noteText].length}</strong></div>
        </div>
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => downloadText(noteText, 'notepad.txt')}><Download size={14} /> Download TXT</button>
          <button type="button" className="button" onClick={() => void copy(noteText)}><Copy size={14} /> {copied || 'Copy'}</button>
        </div>
        {savedNotice && <p className="muted" role="status">{savedNotice}</p>}
      </div>
    )
  }

  if (toolId === 'checklist-generator') {
    const persistList = (next: typeof checklist) => {
      touched.current = true
      setChecklist(next)
      void saveLocalDraft({ id: 'tool:checklist', toolId: 'checklist-generator', title: 'Checklist', content: JSON.stringify(next) })
    }
    const doneCount = checklist.filter(i => i.done).length
    const md = checklist.map(i => `- [${i.done ? 'x' : ' '}] ${i.label}`).join('\n')
    return (
      <div className="form-stack">
        <form style={{ display: 'flex', gap: '.5rem' }} onSubmit={e => {
          e.preventDefault()
          if (!newItem.trim()) return
          persistList([...checklist, { id: crypto.randomUUID(), label: newItem.trim(), done: false }])
          setNewItem('')
        }}>
          <input aria-label="New checklist item" style={{ minWidth: 0 }} value={newItem} placeholder="Add a checklist item…" onChange={e => setNewItem(e.target.value)} />
          <button type="submit" className="button button-primary"><Plus size={14} /> Add</button>
        </form>
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '.4rem' }}>
          {checklist.map(item => (
            <li key={item.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '.45rem .65rem', border: '1px solid var(--line-soft)', borderRadius: 6 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem', minWidth: 0, overflowWrap: 'anywhere', textDecoration: item.done ? 'line-through' : 'none' }}>
                <input type="checkbox" checked={item.done} onChange={() => persistList(checklist.map(x => x.id === item.id ? { ...x, done: !x.done } : x))} />
                {item.label}
              </label>
              <button type="button" className="button button-ghost" aria-label={`Delete ${item.label}`} onClick={() => persistList(checklist.filter(x => x.id !== item.id))}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
        <div className="utility-stats" role="status">
          <div><span>Completed</span><strong>{doneCount} / {checklist.length}</strong></div>
        </div>
        <div className="button-row">
          <button type="button" className="button" onClick={() => downloadText(md, 'checklist.md', 'text/markdown')}><Download size={14} /> Export Markdown</button>
          <button type="button" className="button" onClick={() => void copy(md)}><Copy size={14} /> {copied || 'Copy Markdown'}</button>
        </div>
      </div>
    )
  }

  if (toolId === 'expense-calculator') {
    const amounts = expenses.map(e => readNumber(e.amount)), tax = readNumber(taxPct), people = readNumber(splitPeople)
    const wrong = amounts.findIndex(amount => amount === null || amount < 0)
    const problem = wrong >= 0 ? `${expenses[wrong]!.label || `Item ${wrong + 1}`}: enter an amount of 0 or more.` : tax === null || tax < 0 || tax > 100 ? 'Enter a tax or tip from 0 to 100%.'
      : people === null || !Number.isInteger(people) || people < 1 ? 'Split between a whole number of people, 1 or more.' : ''
    const subtotal = amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
    const total = subtotal * (1 + (tax ?? 0) / 100)
    const perPerson = total / (people || 1)
    return (
      <div className="form-stack">
        {expenses.map((ex, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) auto', gap: '.5rem', alignItems: 'end' }}>
            <label className="field">Expense item<input value={ex.label} onChange={e => setExpenses(prev => prev.map((x, idx) => idx === i ? { ...x, label: e.target.value } : x))} /></label>
            <label className="field">Amount<input type="number" min={0} step={0.01} value={ex.amount} onChange={e => setExpenses(prev => prev.map((x, idx) => idx === i ? { ...x, amount: e.target.value } : x))} /></label>
            <button type="button" className="button" aria-label={`Remove ${ex.label || `item ${i + 1}`}`} onClick={() => setExpenses(prev => prev.filter((_, idx) => idx !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.75rem' }}>
          <label className="field">Tax / tip (%)<input type="number" min={0} max={100} value={taxPct} onChange={e => setTaxPct(e.target.value)} /></label>
          <label className="field">Split between (people)<input type="number" min={1} value={splitPeople} onChange={e => setSplitPeople(e.target.value)} /></label>
        </div>
        <div className="button-row">
          <button type="button" className="button" onClick={() => setExpenses(prev => [...prev, { label: 'New item', amount: '0' }])}><Plus size={14} /> Add expense</button>
          <button type="button" className="button button-primary" disabled={!!problem} onClick={() => downloadText(`\ufeff${['Item,Amount', ...expenses.map((e, i) => `"${e.label.replace(/"/g, '""')}",${amounts[i]}`), `Subtotal,${subtotal.toFixed(2)}`, `Tax / tip,${(total - subtotal).toFixed(2)}`, `Total,${total.toFixed(2)}`, `Per person,${perPerson.toFixed(2)}`].join('\r\n')}`, 'expenses.csv', 'text/csv')}><Download size={14} /> Export CSV</button>
        </div>
        {problem ? <p className="intake-error" role="alert">{problem}</p> : <div className="utility-stats" role="status">
          <div><span>Subtotal</span><strong>{subtotal.toFixed(2)}</strong></div>
          <div><span>Total</span><strong>{total.toFixed(2)}</strong></div>
          <div><span>Per person</span><strong>{perPerson.toFixed(2)}</strong></div>
        </div>}
      </div>
    )
  }

  const formGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.75rem' }

  if (toolId === 'ppf-calculator') {
    const monthly = readNumber(ppfMonthly), rate = readNumber(ppfRate), years = readNumber(ppfYears)
    const problem = monthly === null || monthly * 12 < 500 || monthly > 12500 ? 'Enter a monthly deposit from ₹42 to ₹12,500. PPF allows ₹500 to ₹1,50,000 a year.'
      : rate === null || rate <= 0 || rate > 15 ? 'Enter an interest rate above 0 and up to 15%.'
        : years === null || !Number.isInteger(years) || years < 15 || years > 50 || years % 5 ? 'Enter 15 years, or 20, 25 and so on up to 50. PPF is extended in blocks of 5 years.' : ''
    const result = problem ? null : ppfMaturity(monthly!, rate!, years!)
    return (
      <div className="form-stack">
        <div style={formGrid}>
          <label className="field">Monthly deposit (₹)<input type="number" min={42} max={12500} value={ppfMonthly} onChange={e => setPpfMonthly(e.target.value)} /></label>
          <label className="field">PPF interest rate (%)<input type="number" min={0.1} max={15} step={0.1} value={ppfRate} onChange={e => setPpfRate(e.target.value)} /></label>
          <label className="field">Tenure (15–50 years)<input type="number" min={15} max={50} step={5} value={ppfYears} onChange={e => setPpfYears(e.target.value)} /></label>
        </div>
        {result ? <div className="utility-stats" role="status">
          <div><span>Total invested</span><strong>{rupees(result.invested)}</strong></div>
          <div><span>Total interest</span><strong>{rupees(result.interest)}</strong></div>
          <div><span>Maturity value</span><strong>{rupees(result.maturity)}</strong></div>
        </div> : <p className="intake-error" role="alert">{problem}</p>}
        <p className="muted">Assumes you deposit by the 5th of each month, interest is worked out monthly and credited yearly, and the rate never changes. The government reviews the rate every quarter, so check the current one.</p>
      </div>
    )
  }

  if (toolId === 'hra-calculator') {
    const basic = readNumber(hraBasic), received = readNumber(hraReceived), rent = readNumber(hraRent)
    const valid = [basic, received, rent].every(value => value !== null && value >= 0)
    const limits: [string, number][] = [['HRA received', received! * 12], ['Rent paid minus 10% of salary', Math.max(0, rent! * 12 - 0.1 * basic! * 12)], [`${hraMetro ? 50 : 40}% of salary`, (hraMetro ? 0.5 : 0.4) * basic! * 12]]
    const exempt = Math.min(...limits.map(([, value]) => value))
    return (
      <div className="form-stack">
        <div style={formGrid}>
          <label className="field">Monthly Basic + DA (₹)<input type="number" min={0} value={hraBasic} onChange={e => setHraBasic(e.target.value)} /></label>
          <label className="field">Monthly HRA received (₹)<input type="number" min={0} value={hraReceived} onChange={e => setHraReceived(e.target.value)} /></label>
          <label className="field">Monthly rent paid (₹)<input type="number" min={0} value={hraRent} onChange={e => setHraRent(e.target.value)} /></label>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}><input type="checkbox" checked={hraMetro} onChange={e => setHraMetro(e.target.checked)} /> Metro city (Delhi, Mumbai, Kolkata, Chennai and, since April 2026, Bengaluru, Hyderabad, Pune and Ahmedabad: 50% limit)</label>
        {valid ? <div className="utility-stats" role="status">
          <div><span>Annual HRA exempt</span><strong>{rupees(exempt)}</strong></div>
          <div><span>Annual taxable HRA</span><strong>{rupees(limits[0]![1] - exempt)}</strong></div>
          {limits.map(([name, value]) => <div key={name}><span>{name}</span><strong>{rupees(value)}</strong></div>)}
        </div> : <p className="intake-error" role="alert">Enter salary, HRA and rent as amounts of 0 or more.</p>}
        <p className="muted">The exemption is the smallest of the three limits, for a full year of rent. It applies only under the old tax regime.</p>
      </div>
    )
  }

  if (toolId === 'unit-price-calculator') {
    const values = { aPrice: readNumber(packs.aPrice), aQty: readNumber(packs.aQty), bPrice: readNumber(packs.bPrice), bQty: readNumber(packs.bQty) }
    const problem = [values.aPrice, values.bPrice].some(value => value === null || value < 0) ? 'Enter both prices as 0 or more.' : [values.aQty, values.bQty].some(value => value === null || value <= 0) ? 'Enter both quantities as more than 0.' : ''
    const unitA = values.aPrice! / values.aQty!, unitB = values.bPrice! / values.bQty!
    const gap = Math.abs(unitA - unitB) / Math.max(unitA, unitB, Number.MIN_VALUE)
    const winner = gap < 1e-9 ? 'Equal value' : `Option ${unitA < unitB ? 'A' : 'B'} is ${(gap * 100).toFixed(1)}% cheaper per unit`
    const show = (value: number) => value > 0 && value < .01 ? value.toPrecision(3) : value.toFixed(4)
    return (
      <div className="form-stack">
        <div style={formGrid}>
          {([['aPrice', 'Option A price'], ['aQty', 'Option A quantity'], ['bPrice', 'Option B price'], ['bQty', 'Option B quantity']] as const).map(([key, label]) =>
            <label className="field" key={key}>{label}<input type="number" min={0} step="any" value={packs[key]} onChange={e => setPacks({ ...packs, [key]: e.target.value })} /></label>)}
        </div>
        <p className="muted">Use the same unit for both quantities, such as grams or sheets.</p>
        {problem ? <p className="intake-error" role="alert">{problem}</p> : <div className="utility-stats" role="status">
          <div><span>Option A / unit</span><strong>{show(unitA)}</strong></div>
          <div><span>Option B / unit</span><strong>{show(unitB)}</strong></div>
          <div><span>Best value</span><strong>{winner}</strong></div>
        </div>}
      </div>
    )
  }

  if (toolId === 'cron-builder') {
    const expr = cronExpression([cronMin, cronHour, cronDom, cronMon, cronDow])
    return (
      <div className="form-stack">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '.65rem' }}>
          <label className="field">Minute<input value={cronMin} onChange={e => setCronMin(e.target.value)} /></label>
          <label className="field">Hour<input value={cronHour} onChange={e => setCronHour(e.target.value)} /></label>
          <label className="field">Day (month)<input value={cronDom} onChange={e => setCronDom(e.target.value)} /></label>
          <label className="field">Month<input value={cronMon} onChange={e => setCronMon(e.target.value)} /></label>
          <label className="field">Weekday<input value={cronDow} onChange={e => setCronDow(e.target.value)} /></label>
        </div>
        <div className="utility-stats" role="status">
          <div><span>Cron expression</span><strong><code>{expr}</code></strong></div>
          {cron.summary && <div><span>Runs</span><strong style={{ fontSize: '.95rem' }}>{cron.summary}</strong></div>}
        </div>
        {cron.error ? <p className="intake-error" role="alert">{cron.error}</p>
          : <p className="muted">{cron.runs?.length ? `Next runs in your time zone: ${cron.runs.map(run => run.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })).join(' · ')}. Servers often use UTC.` : 'This date never occurs, so the job would never run.'}</p>}
        <p className="muted">Use * for every, 1-5 for a range, 1,15 for a list and */10 for steps. Weekday 0 is Sunday.</p>
        <div className="button-row">
          <button type="button" className="button" onClick={() => { setCronMin('0'); setCronHour('9'); setCronDom('*'); setCronMon('*'); setCronDow('1-5') }}>Weekdays 09:00</button>
          <button type="button" className="button" onClick={() => { setCronMin('*/15'); setCronHour('*'); setCronDom('*'); setCronMon('*'); setCronDow('*') }}>Every 15 min</button>
          <button type="button" className="button" onClick={() => { setCronMin('0'); setCronHour('0'); setCronDom('1'); setCronMon('*'); setCronDow('*') }}>Monthly on the 1st</button>
          <button type="button" className="button button-primary" disabled={!!cron.error} onClick={() => void copy(expr)}><Copy size={14} /> {copied || 'Copy expression'}</button>
        </div>
      </div>
    )
  }

  // jwt-generator-local
  const signJwt = async () => {
    setJwtToken(''); setJwtError('')
    let claims: unknown
    try { claims = JSON.parse(jwtPayload) } catch (cause) { setJwtError(`The payload is not valid JSON. ${cause instanceof Error ? cause.message : ''}`); return }
    if (!claims || typeof claims !== 'object' || Array.isArray(claims)) { setJwtError('The payload must be a JSON object, such as {"sub":"demo-user"}.'); return }
    if (!jwtSecret) { setJwtError('Enter a secret to sign with.'); return }
    const enc = new TextEncoder()
    const header = base64UrlEncode(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
    const payload = base64UrlEncode(enc.encode(jwtPayload.trim()))
    const key = await crypto.subtle.importKey('raw', enc.encode(jwtSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${payload}`))
    setJwtToken(`${header}.${payload}.${base64UrlEncode(new Uint8Array(sig))}`)
  }
  return (
    <div className="form-stack">
      <TextField label="JWT payload (JSON)" format="json" rows={4} value={jwtPayload} onValueChange={v => { setJwtPayload(v); setJwtToken(''); setJwtError('') }} />
      <label className="field">HMAC-SHA256 secret (local test only)<input value={jwtSecret} onChange={e => { setJwtSecret(e.target.value); setJwtToken(''); setJwtError('') }} /></label>
      {jwtSecret.length > 0 && new TextEncoder().encode(jwtSecret).length < 32 && <p className="muted">This secret is shorter than the 32 bytes HS256 calls for. Fine for a test, not for real tokens.</p>}
      {jwtError && <p className="intake-error" role="alert">{jwtError}</p>}
      <div className="button-row">
        <button type="button" className="button button-primary" onClick={() => void signJwt()}>Sign HS256 JWT</button>
        {jwtToken && <button type="button" className="button" onClick={() => void copy(jwtToken)}><Copy size={14} /> {copied || 'Copy JWT'}</button>}
      </div>
      {jwtToken && <TextField label="Generated JWT" readOnly rows={4} value={jwtToken} />}
    </div>
  )
}
