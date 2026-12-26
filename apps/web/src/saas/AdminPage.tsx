import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import catalog from '../tools.json'
import { ConfirmButton, useAction } from './actions'
import { adminApi, ApiError, ApiOfflineError, errorText, type AdminOverview } from './api'
import { ApiNotice } from './ApiNotice'
import { useDocumentTitle } from './hooks'

type Failure = 'offline' | 'signed-out' | 'forbidden' | 'other'
const AD_SLOTS = { 'directory-top': 'Top of the directory', 'workspace-bottom': 'Below a tool', 'footer-sponsor': 'Footer' }
const EMPTY_AD = { slot: 'workspace-bottom', title: '', body: '', ctaLabel: '', ctaUrl: '' }
const toolIds = new Set(catalog.map(t => t.id))

export default function AdminPage() {
  useDocumentTitle('Admin')
  const [data, setData] = useState<AdminOverview | null>(null)
  const [tab, setTab] = useState<'overview' | 'users' | 'monetization' | 'controls' | 'feedback'>('overview')
  const [failure, setFailure] = useState<{ kind: Failure; text: string } | null>(null)
  const [ad, setAd] = useState(EMPTY_AD)
  const [toolDisableId, setToolDisableId] = useState('')
  const [toolReason, setToolReason] = useState('')
  const { busy, error, status, run } = useAction()

  const load = useCallback(async () => {
    try {
      setData(await adminApi.overview())
      setFailure(null)
    } catch (e) {
      const kind: Failure = e instanceof ApiOfflineError || (e instanceof ApiError && e.code === 'accounts_unavailable') ? 'offline'
        : e instanceof ApiError && e.status === 401 ? 'signed-out'
          : e instanceof ApiError && e.status === 403 ? 'forbidden' : 'other'
      setFailure({ kind, text: errorText(e) })
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const change = (action: () => Promise<unknown>, done: string) => void run(async () => { await action(); await load() }, done)

  if (failure || !data) {
    return (
      <div className="form-stack">
        <header className="page-heading">
          <div className="eyebrow">PAPERCLIP / ADMIN</div>
          <h1>Admin Console</h1>
          <p>For the site owner: usage counts, subscriptions, feature flags and feedback.</p>
        </header>
        {!failure ? <p className="muted" role="status">Loading admin console…</p>
          : failure.kind === 'offline' ? <ApiNotice onRetry={load} />
            : (
              <div className="tool-panel form-stack">
                <p role="status">{failure.kind === 'signed-out' ? 'Sign in with an administrator account to continue.' : failure.text}</p>
                <div className="button-row">
                  {failure.kind === 'other'
                    ? <button type="button" className="button" onClick={() => void load()}>Try again</button>
                    : <Link className="button button-primary" to="/account">{failure.kind === 'forbidden' ? 'Go to your account' : 'Sign in'}</Link>}
                </div>
              </div>
            )}
      </div>
    )
  }

  return (
    <div className="form-stack">
      <header className="page-heading">
        <div className="eyebrow">PAPERCLIP / ADMIN</div>
        <h1>Operations & Revenue Console</h1>
        <p>Counts and account records only. Files and document contents never reach this server.</p>
      </header>

      <div className="admin-tabs" role="group" aria-label="Admin sections">
        {(['overview', 'users', 'monetization', 'controls', 'feedback'] as const).map(t => (
          <button key={t} type="button" aria-pressed={tab === t} className={tab === t ? 'button button-primary' : 'button'} onClick={() => setTab(t)}>
            {t[0]!.toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {error && <p className="intake-error" role="alert">{error}</p>}
      {status && <p className="muted" role="status">{status}</p>}

      {tab === 'overview' && (
        <div className="form-stack">
          <div className="utility-stats">
            <div><span>Total users</span><strong>{data.summary.totalUsers}</strong></div>
            <div><span>Active subscriptions</span><strong>{data.summary.activeSubscriptions}</strong></div>
            <div><span>Revenue (INR)</span><strong>₹{data.summary.revenueInr.toFixed(2)}</strong></div>
            <div><span>Revenue (USD)</span><strong>${data.summary.revenueUsd.toFixed(2)}</strong></div>
            <div><span>Test-mode invoices</span><strong>{data.summary.sandboxInvoices}</strong></div>
            <div><span>API heap / RSS</span><strong>{data.resources.heapUsedMiB} / {data.resources.rssMiB} MiB</strong></div>
            <div><span>API uptime</span><strong>{data.resources.uptimeSeconds} s</strong></div>
          </div>
          <section className="tool-panel">
            <h3>Popular Tools (Anonymous Aggregate Counts)</h3>
            {data.topTools.length ? (
              <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead><tr><th>Tool</th><th>Category</th><th>Runs</th></tr></thead>
                <tbody>{data.topTools.map(t => <tr key={t.toolId}><td><code>{t.toolId}</code></td><td>{t.category}</td><td>{t.runs}</td></tr>)}</tbody>
              </table>
              </div>
            ) : <p className="muted">No telemetry recorded yet.</p>}
          </section>
        </div>
      )}

      {tab === 'users' && (
        <section className="tool-panel">
          <h3>Users ({data.summary.totalUsers})</h3>
          {data.users.length < data.summary.totalUsers && <p className="muted">Showing the {data.users.length} newest.</p>}
          <p className="muted">Changing a plan here does not start or stop any payment.</p>
          <div style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead><tr><th>Email</th><th>Name</th><th>Plan</th><th>Role</th></tr></thead>
            <tbody>{data.users.map(u => (
              <tr key={u.id}>
                <td>{u.email}</td><td>{u.name}</td>
                <td>
                  <select aria-label={`Plan for ${u.email}`} value={u.plan} disabled={busy} onChange={e => { const plan = e.target.value as 'free' | 'pro' | 'business'; change(() => adminApi.updateUser(u.id, { plan }), `${u.email} is now on ${plan}.`) }}>
                    <option value="free">free</option><option value="pro">pro</option><option value="business">business</option>
                  </select>
                </td>
                <td>{u.role}</td>
              </tr>
            ))}</tbody>
          </table>
          </div>
        </section>
      )}

      {tab === 'monetization' && (
        <div className="form-stack">
          <section className="tool-panel form-stack">
            <h3>Sponsor & Ad Placements</h3>
            {!data.flags.find(f => f.key === 'ads_enabled')?.enabled && <p className="muted">Placements stay hidden until the ads_enabled flag is on (Controls tab).</p>}
            <form className="form-stack" onSubmit={e => {
              e.preventDefault()
              change(async () => { await adminApi.createAd({ ...ad, active: true }); setAd(EMPTY_AD) }, 'Placement added.')
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.65rem' }}>
                <label className="field">Position
                  <select value={ad.slot} onChange={e => setAd({ ...ad, slot: e.target.value })}>
                    {Object.entries(AD_SLOTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
                <label className="field">Title<input required minLength={2} maxLength={80} value={ad.title} onChange={e => setAd({ ...ad, title: e.target.value })} /></label>
                <label className="field">Copy<input required minLength={4} maxLength={180} value={ad.body} onChange={e => setAd({ ...ad, body: e.target.value })} /></label>
                <label className="field">Button text<input required minLength={2} maxLength={30} value={ad.ctaLabel} onChange={e => setAd({ ...ad, ctaLabel: e.target.value })} /></label>
                <label className="field">Link<input required type="url" pattern="https://.*" title="Starts with https://" placeholder="https://" value={ad.ctaUrl} onChange={e => setAd({ ...ad, ctaUrl: e.target.value })} /></label>
              </div>
              <div><button type="submit" className="button button-primary" disabled={busy}><Plus size={14} aria-hidden="true" /> Add sponsor placement</button></div>
            </form>
            {data.ads.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead><tr><th>Slot</th><th>Title</th><th>URL</th><th>Action</th></tr></thead>
                <tbody>{data.ads.map(a => <tr key={a.id}><td>{a.slot}</td><td>{a.title}</td><td>{a.ctaUrl}</td><td><ConfirmButton className="button button-ghost" label={`Delete placement ${a.title}`} disabled={busy} question="Delete it?" confirm="Delete" onConfirm={() => change(() => adminApi.deleteAd(a.id), 'Placement deleted.')}><Trash2 size={14} aria-hidden="true" /></ConfirmButton></td></tr>)}</tbody>
              </table>
              </div>
            )}
          </section>
          <section className="tool-panel">
            <h3>Invoices ({data.summary.totalInvoices})</h3>
            <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead><tr><th>ID</th><th>Plan</th><th>Provider</th><th>Amount</th><th>Issued</th></tr></thead>
              <tbody>{data.invoices.map(i => <tr key={i.id}><td><code>{i.id}</code></td><td>{i.plan}</td><td>{i.provider}</td><td>{i.currency} {(i.amountMinor / 100).toFixed(2)}</td><td>{i.issuedAt.slice(0, 10)}</td></tr>)}</tbody>
            </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'controls' && (
        <div className="form-stack">
          <section className="tool-panel form-stack">
            <h3>Feature Flags</h3>
            {data.flags.map(f => (
              <label key={f.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '.4rem 0', borderBottom: '1px solid var(--line-soft)' }}>
                <span><strong><code>{f.key}</code></strong> — <span className="muted">{f.description}</span></span>
                <input type="checkbox" checked={f.enabled} disabled={busy} onChange={e => { const enabled = e.target.checked; change(() => adminApi.setFlag(f.key, enabled), `${f.key} is ${enabled ? 'on' : 'off'}.`) }} />
              </label>
            ))}
          </section>
          <section className="tool-panel form-stack">
            <h3>Tool Availability Controls</h3>
            <form style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: '.5rem' }} onSubmit={e => {
              e.preventDefault()
              const id = toolDisableId.trim()
              change(async () => {
                await adminApi.setToolControl(id, false, toolReason.trim() || 'Temporarily paused by the site owner.')
                setToolDisableId(''); setToolReason('')
              }, `${id} is paused.`)
            }}>
              <label className="field">Tool ID<input required list="admin-tool-ids" placeholder="pdf-ocr" value={toolDisableId} onChange={e => setToolDisableId(e.target.value)} /></label>
              <datalist id="admin-tool-ids">{catalog.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</datalist>
              <label className="field">Reason shown to visitors<input maxLength={200} value={toolReason} onChange={e => setToolReason(e.target.value)} /></label>
              <button type="submit" className="button" disabled={busy || !toolIds.has(toolDisableId.trim())}>Disable tool</button>
            </form>
            {toolDisableId.trim() !== '' && !toolIds.has(toolDisableId.trim()) && <p className="muted" role="status">No tool has that ID yet.</p>}
            {data.toolControls.map(tc => (
              <div key={tc.toolId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span><code>{tc.toolId}</code> ({tc.enabled ? 'Enabled' : `Disabled: ${tc.reason || 'no reason given'}`})</span>
                <button type="button" className="button" disabled={busy} aria-label={`${tc.enabled ? 'Disable' : 'Re-enable'} ${tc.toolId}`} onClick={() => change(() => adminApi.setToolControl(tc.toolId, !tc.enabled), `${tc.toolId} is ${tc.enabled ? 'paused' : 'available again'}.`)}>{tc.enabled ? 'Disable' : 'Re-enable'}</button>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === 'feedback' && (
        <section className="tool-panel">
          <h3>Feedback & Client Error Logs</h3>
          {data.feedback.length === 0 && data.errorLogs.length === 0 && <p className="muted">Nothing here yet.</p>}
          {data.feedback.map(fb => (
            <div key={fb.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '.5rem 0', borderBottom: '1px solid var(--line-soft)' }}>
              <div style={{ overflowWrap: 'anywhere', minWidth: 0 }}><strong>{fb.toolId ?? 'General'}</strong>{fb.rating ? ` (${fb.rating} of 5)` : ''}: {fb.message} <small className="muted">({fb.status}{fb.contactEmail ? `, reply to ${fb.contactEmail}` : ''})</small></div>
              {fb.status !== 'resolved' && <button type="button" className="button" disabled={busy} onClick={() => change(() => adminApi.resolveFeedback(fb.id), 'Marked as resolved.')}>Resolve</button>}
            </div>
          ))}
          {data.errorLogs.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead><tr><th>Route</th><th>Error</th><th>Time</th></tr></thead>
              <tbody>{data.errorLogs.map(er => <tr key={er.id}><td><code>{er.route}</code></td><td>{er.message}</td><td>{er.createdAt.slice(0, 19)}</td></tr>)}</tbody>
            </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
