import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Copy, KeyRound, LogOut, Trash2 } from 'lucide-react'
import { deleteLocalPreset, listLocalPresets, type LocalPreset } from '../lib/idb'
import { ConfirmButton, useAction } from './actions'
import { accountApi, authApi, billingApi, errorText, type InvoiceInfo, type SubscriptionInfo } from './api'
import { ApiNotice } from './ApiNotice'
import { useDocumentTitle, useSaasSession } from './hooks'

type KeyInfo = { id: string; label: string; keyPrefix: string; createdAt: string; revokedAt?: string | null }

const PROVIDER_NAME: Record<string, string> = { razorpay: 'Razorpay', stripe: 'Stripe', sandbox: 'Test mode' }
const providerName = (id: string) => PROVIDER_NAME[id] ?? id

const cancelMessage = (sub: SubscriptionInfo) => sub.status === 'active'
  ? `Renewal canceled. Your plan stays active until ${sub.currentPeriodEnd.slice(0, 10)}.`
  : 'Subscription canceled. You are on the Free plan.'

export default function AccountPage() {
  useDocumentTitle('Account')
  const { state, config, user, subscription: sub, refresh } = useSaasSession()
  const [params, setParams] = useSearchParams()
  const [invoices, setInvoices] = useState<InvoiceInfo[]>([])
  const [keys, setKeys] = useState<KeyInfo[]>([])
  const [detailError, setDetailError] = useState('')
  const [presets, setPresets] = useState<LocalPreset[]>([])
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [keyLabel, setKeyLabel] = useState('')
  const [newRawKey, setNewRawKey] = useState('')
  const [notice, setNotice] = useState('')
  const { busy, error, status, run } = useAction()
  const confirmed = useRef('')

  const loadDetails = useCallback(async () => {
    const [inv, k] = await Promise.all([billingApi.invoices(), accountApi.listKeys()])
    setInvoices(inv.invoices)
    setKeys(k.keys)
  }, [])

  const userId = user?.id
  const planName = user?.plan
  useEffect(() => {
    setInvoices([]); setKeys([]); setDetailError(''); setNewRawKey('')
    if (!userId) return
    loadDetails().catch(e => setDetailError(errorText(e)))
  }, [userId, planName, loadDetails])

  useEffect(() => { void listLocalPresets().then(setPresets) }, [])

  // Razorpay sends the buyer back here with the payment result in the query string.
  const linkId = params.get('razorpay_payment_link_id')
  useEffect(() => {
    if (!linkId || !userId || confirmed.current === linkId) return
    confirmed.current = linkId
    void run(async () => {
      const result = await billingApi.confirmRazorpay({
        paymentId: params.get('razorpay_payment_id') ?? '',
        paymentLinkId: linkId,
        referenceId: params.get('razorpay_payment_link_reference_id') ?? '',
        status: params.get('razorpay_payment_link_status') ?? '',
        signature: params.get('razorpay_signature') ?? '',
      })
      setParams({}, { replace: true })
      await refresh()
      await loadDetails()
      setNotice(`Payment received. ${result.invoice.plan === 'pro' ? 'Pro' : 'Business'} is active${result.subscription ? ` until ${result.subscription.currentPeriodEnd.slice(0, 10)}` : ''}.`)
    })
  }, [linkId, userId, params, run, setParams, refresh, loadDetails])

  const submitAuth = (e: React.FormEvent) => {
    e.preventDefault()
    setNotice('')
    void run(async () => {
      if (mode === 'register') await authApi.register({ email, name, password })
      else await authApi.login({ email, password })
      setPassword(''); setMode('login')
      await refresh()
    }, mode === 'register' ? 'Account created. You are signed in.' : 'Signed in.')
  }

  const stripeReturn = params.get('checkout') === 'success'

  return (
    <div className="form-stack">
      <header className="page-heading">
        <div className="eyebrow">PAPERCLIP / ACCOUNT</div>
        <h1>Account & Billing</h1>
        <p>Accounts are optional. They hold your plan, invoices and API keys, never your files.</p>
      </header>

      {state === 'loading' && <p className="muted" role="status">Loading account…</p>}
      {(state === 'offline' || state === 'disabled') && <ApiNotice onRetry={refresh} />}

      {user && stripeReturn && (
        <p className="muted" role="status">
          {user.plan === 'free'
            ? <>Stripe is confirming your payment. This usually takes less than a minute. <button type="button" className="button" disabled={busy} onClick={() => void run(refresh)}>Check now</button></>
            : 'Payment received. Your plan is active.'}
        </p>
      )}
      {!user && linkId && state === 'online' && <p className="muted" role="status">Sign in to finish activating your Razorpay payment.</p>}
      {error && <p className="intake-error" role="alert">{error}</p>}
      {(notice || status) && <p className="muted" role="status">{notice || status}</p>}

      {state === 'online' && !user && (
        <form className="tool-panel form-stack" aria-label={mode === 'register' ? 'Create account' : 'Sign in'} onSubmit={submitAuth}>
          <div className="button-row">
            <button type="button" aria-pressed={mode === 'login'} className={mode === 'login' ? 'button button-primary' : 'button'} onClick={() => setMode('login')}>I have an account</button>
            <button type="button" aria-pressed={mode === 'register'} className={mode === 'register' ? 'button button-primary' : 'button'} onClick={() => setMode('register')}>I am new here</button>
          </div>
          {mode === 'register' && <label className="field">Name<input required maxLength={80} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></label>}
          <label className="field">Email<input type="email" required maxLength={180} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label className="field">{mode === 'register' ? 'Password (at least 8 characters)' : 'Password'}<input type="password" required minLength={mode === 'register' ? 8 : 1} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'One moment…' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
          <p className="muted">Password reset by email is not available yet, so keep your password safe.</p>
        </form>
      )}

      {user && (
        <div className="tool-panel form-stack">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.75rem', alignItems: 'center' }}>
            <div style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
              <strong>{user.name}</strong> ({user.email}) · Plan: <strong>{user.plan.toUpperCase()}</strong>
            </div>
            <div className="button-row">
              {user.role === 'admin' && <Link className="button" to="/admin">Admin console</Link>}
              <Link className="button" to="/pricing">{user.plan === 'free' ? 'See plans' : 'Change plan'}</Link>
              <button type="button" className="button" disabled={busy} onClick={() => { setNotice(''); void run(async () => { await authApi.logout(); await refresh() }, 'Signed out.') }}><LogOut size={14} aria-hidden="true" /> Sign out</button>
            </div>
          </div>

          {sub && (
            <div className="utility-stats">
              <div><span>Active plan</span><strong>{sub.plan === 'pro' ? 'Pro' : 'Business'}</strong></div>
              <div><span>Paid with</span><strong>{providerName(sub.provider)}</strong></div>
              <div><span>{sub.cancelAtPeriodEnd || sub.provider === 'sandbox' ? 'Ends' : 'Renews'}</span><strong>{sub.currentPeriodEnd.slice(0, 10)}</strong></div>
            </div>
          )}
          {sub && !sub.cancelAtPeriodEnd && (
            <div>
              <ConfirmButton disabled={busy} question={sub.provider === 'sandbox' ? 'End this plan now?' : 'Stop the next renewal?'} confirm="Yes, cancel" onConfirm={() => {
                setNotice('')
                void run(async () => {
                  const { subscription } = await billingApi.cancel()
                  await refresh()
                  setNotice(cancelMessage(subscription))
                })
              }}>Cancel subscription</ConfirmButton>
            </div>
          )}

          {detailError && <p className="intake-error" role="alert">Invoices and keys could not be loaded. {detailError}</p>}

          {invoices.length > 0 && (
            <>
              <h3>Invoices</h3>
              <div style={{ overflowX: 'auto' }}>
                <table className="admin-table">
                  <thead><tr><th>Invoice</th><th>Plan</th><th>Paid with</th><th>Amount</th><th>Date</th></tr></thead>
                  <tbody>{invoices.map(i => <tr key={i.id}><td><code>{i.id}</code></td><td>{i.plan.toUpperCase()}</td><td>{providerName(i.provider)}</td><td>{i.currency} {(i.amountMinor / 100).toFixed(2)}</td><td>{i.issuedAt.slice(0, 10)}</td></tr>)}</tbody>
                </table>
              </div>
            </>
          )}

          {(user.plan === 'business' || user.role === 'admin' || keys.length > 0) && (
            <div className="form-stack">
              <h3><KeyRound size={15} aria-hidden="true" /> Business API Keys</h3>
              <p className="muted">There is no public API to call with these keys yet.</p>
              {(user.plan === 'business' || user.role === 'admin') && (config.flags.business_api_enabled === false
                ? <p className="muted">Key creation is switched off right now.</p>
                : (
                  <form style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }} onSubmit={e => {
                    e.preventDefault()
                    setNotice('')
                    void run(async () => {
                      const created = await accountApi.createKey(keyLabel)
                      setNewRawKey(created.rawKey)
                      setKeyLabel('')
                      await loadDetails()
                    })
                  }}>
                    <input aria-label="API key label" placeholder="Label, such as Build server" required maxLength={60} style={{ flex: '1 1 12rem', minWidth: 0 }} value={keyLabel} onChange={e => setKeyLabel(e.target.value)} />
                    <button type="submit" className="button button-primary" disabled={busy}>Create key</button>
                  </form>
                ))}
              {newRawKey && (
                <div className="intake-preview" role="status">
                  <p>Copy this key now. It is shown only once.</p>
                  <code style={{ overflowWrap: 'anywhere' }}>{newRawKey}</code>
                  <div className="button-row">
                    <button type="button" className="button" onClick={() => void navigator.clipboard.writeText(newRawKey).then(() => setNotice('Key copied.'), () => setNotice('Copying was blocked. Select the key and copy it by hand.'))}><Copy size={14} aria-hidden="true" /> Copy</button>
                    <button type="button" className="button" onClick={() => setNewRawKey('')}>Hide</button>
                  </div>
                </div>
              )}
              {keys.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table className="admin-table">
                    <thead><tr><th>Label</th><th>Prefix</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>{keys.map(k => (
                      <tr key={k.id}>
                        <td>{k.label}</td><td><code>{k.keyPrefix}…</code></td><td>{k.revokedAt ? 'Revoked' : 'Active'}</td>
                        <td>{!k.revokedAt && <ConfirmButton disabled={busy} label={`Revoke ${k.label}`} question="Revoke for good?" confirm="Revoke" onConfirm={() => { setNotice(''); void run(async () => { await accountApi.revokeKey(k.id); await loadDetails() }, 'Key revoked.') }}>Revoke</ConfirmButton>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {presets.length > 0 && (
        <section className="tool-panel form-stack">
          <h3>Old saved presets</h3>
          <p className="muted">An earlier version of this page saved these in your browser. No tool uses them, so you can delete them.</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '.4rem' }}>
            {presets.map(p => (
              <li key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '.45rem .65rem', border: '1px solid var(--line-soft)', borderRadius: 6 }}>
                <span><strong>{p.name}</strong> <small className="muted">({p.toolId})</small></span>
                <button type="button" className="button button-ghost" aria-label={`Delete ${p.name}`} onClick={() => void run(async () => { await deleteLocalPreset(p.id); setPresets(await listLocalPresets()) }, 'Preset deleted.')}><Trash2 size={14} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
