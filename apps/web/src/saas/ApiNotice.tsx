import { useState } from 'react'
import { Link } from 'react-router-dom'
import { OFFLINE_MESSAGE } from './api'

/** Calm notice for pages that need the optional accounts API. */
export function ApiNotice({ onRetry }: { onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="tool-panel form-stack">
      <p role="status">{OFFLINE_MESSAGE}</p>
      <div className="button-row">
        <button type="button" className="button" disabled={busy} onClick={() => { setBusy(true); void onRetry().finally(() => setBusy(false)) }}>{busy ? 'Checking…' : 'Check again'}</button>
        <Link className="button" to="/directory">Open the tools</Link>
      </div>
    </div>
  )
}
