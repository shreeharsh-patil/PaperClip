import { useCallback, useState, type ReactNode } from 'react'
import { errorText } from './api'

/** Runs one click handler at a time and turns a failure into text, so no rejection goes unhandled. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const run = useCallback(async (action: () => Promise<unknown>, done = '') => {
    setBusy(true); setError(''); setStatus('')
    try {
      await action()
      setStatus(done)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, status, run }
}

/** Asks once more in place before doing something that cannot be undone. */
export function ConfirmButton({ children, question, confirm, disabled, label, className = 'button', onConfirm }: {
  children: ReactNode
  question: string
  confirm: string
  disabled?: boolean
  label?: string
  className?: string
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <button type="button" className={className} aria-label={label} disabled={disabled} onClick={() => setAsking(true)}>{children}</button>
  return (
    <span className="button-row" role="group" aria-label={question}>
      <span>{question}</span>
      <button type="button" autoFocus className="button" onClick={() => setAsking(false)}>Keep</button>
      <button type="button" className="button button-primary" disabled={disabled} onClick={() => { setAsking(false); onConfirm() }}>{confirm}</button>
    </span>
  )
}
