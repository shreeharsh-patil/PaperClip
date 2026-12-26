import { useEffect, useState } from 'react'
import { Copy, RotateCcw } from 'lucide-react'
import { TextField } from '../../components/text-workspace/TextField'
import type { Field, Output, Spec, Values } from './calc-specs'

const initial = (spec: Spec): Values => Object.fromEntries(spec.fields.map(f => [f.key, typeof f.value === 'function' ? f.value() : f.value]))

function FieldInput({ field, value, set }: { field: Field; value: string; set: (value: string) => void }) {
  if (field.kind === 'list') return <TextField fieldClassName="calc-wide" label={field.label} rows={4} value={value} onValueChange={set} />
  const choices = typeof field.choices === 'function' ? field.choices() : field.choices
  return <label className="field">{field.label}
    {choices
      ? <select value={value} onChange={e => set(e.target.value)}>{choices.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
      : <input type={field.kind === 'date' || field.kind === 'datetime-local' ? field.kind : 'text'} inputMode={field.kind === 'number' ? 'decimal' : undefined}
          autoComplete="off" maxLength={60} value={value} onChange={e => set(e.target.value)} />}
  </label>
}

/** Remount with a key when the spec changes. */
export default function CalcPanel({ spec }: { spec: Spec }) {
  const [values, setValues] = useState(() => initial(spec))
  const [now, setNow] = useState(Date.now)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!spec.live) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [spec])

  let output: Output | undefined, error = ''
  try { output = spec.compute(values, now) } catch (e) { error = e instanceof Error ? e.message : 'Check the values you entered.' }
  const copy = () => {
    const text = [...output!.rows, ...(output!.long ? [output!.long] : [])].map(([k, v]) => `${k}: ${v}`).join('\n')
    void navigator.clipboard.writeText(text).then(() => setNotice('Results copied.'), () => setNotice('Copying was blocked. Select the results to copy them.'))
  }
  return <div className="form-stack">
    {spec.note && <p className="muted">{spec.note}</p>}
    <div className="calc-fields">
      {spec.fields.filter(f => !f.when || f.when(values)).map(field => <FieldInput key={field.key} field={field} value={values[field.key]}
        set={value => { setNotice(''); setValues(prev => ({ ...prev, [field.key]: value })) }} />)}
    </div>
    {error && <p className="intake-error" role="alert">{error}</p>}
    {output && <>
      {/* Results that tick every second must not be re-announced every second. */}
      <div className="utility-stats calc-stats" role="status" aria-live={spec.live ? 'off' : 'polite'}>
        {output.rows.map(([label, value], i) => <div key={i}><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      {output.note && <p className="muted">{output.note}</p>}
      {output.long && <TextField label={output.long[0]} readOnly rows={5} value={output.long[1]} />}
    </>}
    <div className="button-row">
      <button type="button" className="button" disabled={!output} onClick={copy}><Copy size={15} /> Copy results</button>
      <button type="button" className="button" onClick={() => { setValues(initial(spec)); setNotice('') }}><RotateCcw size={15} /> Reset</button>
      <span className="muted" role="status">{notice}</span>
    </div>
  </div>
}
