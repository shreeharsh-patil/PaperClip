import { useState } from 'react'
import { errorText, feedbackApi } from './api'

/** Sends a message to the site owner. Pass the state from useSaasSession; it renders nothing without an API. */
export function FeedbackForm({ state, toolId }: { state: string; toolId?: string }) {
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [rating, setRating] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  if (state !== 'online' && state !== 'disabled') return null
  if (sent) return <p className="muted" role="status">Thanks, your feedback was sent.</p>

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await feedbackApi.submit({
        message: message.trim(),
        ...(toolId ? { toolId } : {}),
        ...(rating ? { rating: Number(rating) } : {}),
        ...(email.trim() ? { contactEmail: email.trim() } : {}),
      })
      setSent(true)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="tool-panel form-stack" aria-label="Send feedback" onSubmit={e => void submit(e)}>
      <label className="field">What went wrong, or what is missing?
        <textarea required minLength={3} maxLength={1000} rows={4} value={message} onChange={e => setMessage(e.target.value)} />
      </label>
      <label className="field">Rating (optional)
        <select value={rating} onChange={e => setRating(e.target.value)}>
          <option value="">No rating</option>
          {[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} of 5</option>)}
        </select>
      </label>
      <label className="field">Email, if you want a reply (optional)
        <input type="email" autoComplete="email" maxLength={180} value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <p className="muted">Only what you type here{toolId ? ' and the tool name' : ''} is sent. Your files are not.</p>
      {error && <p className="intake-error" role="alert">{error}</p>}
      <div className="button-row"><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Sending…' : 'Send feedback'}</button></div>
    </form>
  )
}
