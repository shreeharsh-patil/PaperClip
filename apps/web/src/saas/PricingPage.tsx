import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check } from 'lucide-react'
import { billingApi, errorText } from './api'
import { ApiNotice } from './ApiNotice'
import { useDocumentTitle, useSaasSession } from './hooks'

type Plan = 'pro' | 'business'
const PLAN_NAME = { free: 'Free', pro: 'Pro', business: 'Business' }

export default function PricingPage() {
  useDocumentTitle('Pricing')
  const { state, config, user, subscription, refresh } = useSaasSession()
  const [params] = useSearchParams()
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR')
  const [busy, setBusy] = useState<Plan | ''>('')
  const [status, setStatus] = useState(params.get('checkout') === 'canceled' ? 'Checkout canceled. Nothing was charged.' : '')
  const [error, setError] = useState('')

  const provider = currency === 'INR' ? 'Razorpay' : 'Stripe'
  const live = currency === 'INR' ? config.providers.razorpayConfigured : config.providers.stripeConfigured
  const sandbox = !live && config.providers.sandbox
  const billingOn = state === 'online' && config.flags.pro_billing_enabled !== false
  const canPay = billingOn && (live || sandbox)

  const checkout = async (plan: Plan) => {
    setError(''); setStatus(''); setBusy(plan)
    try {
      const order = currency === 'INR' ? await billingApi.createRazorpayOrder(plan) : await billingApi.createStripeCheckout(plan)
      if (order.mode === 'live') {
        if (!order.url) throw new Error('missing checkout url')
        window.location.assign(order.url)
        return
      }
      let invoiceId: string | undefined
      if ('orderId' in order && order.orderId && order.sandboxPaymentId && order.sandboxSignature) {
        invoiceId = (await billingApi.verifyRazorpay({
          plan,
          orderId: order.orderId,
          paymentId: order.sandboxPaymentId,
          signature: order.sandboxSignature,
        })).invoice.id
      } else if ('invoice' in order) {
        invoiceId = order.invoice?.id
      }
      await refresh()
      setStatus(`Test checkout complete: ${PLAN_NAME[plan]} is active. No money was charged.${invoiceId ? ` Invoice ${invoiceId}.` : ''}`)
    } catch (e) {
      setError(errorText(e, 'Checkout could not start. Nothing was charged.'))
    }
    setBusy('')
  }

  const planButton = (plan: Plan, featured: boolean) => {
    const className = featured ? 'button button-primary' : 'button'
    const style = { marginTop: 'auto' }
    if (state === 'loading') return <button type="button" className={className} style={style} disabled>Loading…</button>
    if (!canPay) return <button type="button" className={className} style={style} disabled>Not available right now</button>
    if (!user) return <Link className={className} style={style} to="/account">Sign in to upgrade</Link>
    if (user.plan === plan && !(subscription?.provider === 'razorpay' && live)) {
      return <button type="button" className={className} style={style} disabled>Your current plan</button>
    }
    const label = user.plan === plan ? 'Add 30 days' : `Get ${PLAN_NAME[plan]}`
    return (
      <button type="button" className={className} style={style} disabled={busy !== ''} onClick={() => void checkout(plan)}>
        {busy === plan ? 'Starting…' : `${label} ${sandbox ? '(test mode)' : `with ${provider}`}`}
      </button>
    )
  }

  const price = (inr: number, usd: number) => currency === 'INR' ? `₹${inr}` : `$${usd}`
  const period = currency === 'INR' ? '/ 30 days' : '/ month'

  return (
    <div className="form-stack">
      <header className="page-heading">
        <div className="eyebrow">PAPERCLIP / PRICING</div>
        <h1>Every tool is free. Paid plans are optional.</h1>
        <p>No tool is locked behind a plan, and none needs an account. Pro and Business help pay for the work and add a few account features.</p>
      </header>

      {(state === 'offline' || state === 'disabled') && <ApiNotice onRetry={refresh} />}

      <div className="button-row">
        <button type="button" aria-pressed={currency === 'INR'} className={currency === 'INR' ? 'button button-primary' : 'button'} onClick={() => setCurrency('INR')}>INR (₹ Razorpay)</button>
        <button type="button" aria-pressed={currency === 'USD'} className={currency === 'USD' ? 'button button-primary' : 'button'} onClick={() => setCurrency('USD')}>USD ($ Stripe)</button>
        {user && <span className="muted" style={{ overflowWrap: 'anywhere' }}>Signed in as <strong>{user.email}</strong> ({PLAN_NAME[user.plan]})</span>}
        {state === 'online' && !user && <Link className="button" to="/account">Sign in / Create account</Link>}
      </div>

      {state === 'online' && !billingOn && <p className="muted" role="status">Upgrades are switched off right now.</p>}
      {billingOn && !live && !sandbox && <p className="muted" role="status">{provider} payments are not set up on this site, so {currency} plans cannot be bought yet.</p>}
      {billingOn && sandbox && <p className="muted" role="status">Test mode: checkout activates the plan without charging anything.</p>}
      {billingOn && live && <p className="muted">{currency === 'INR'
        ? 'You pay on Razorpay’s own page. One payment covers 30 days and does not renew by itself.'
        : 'You pay on Stripe’s own page. The plan renews every month until you cancel it on the Account page.'}</p>}

      {error && <p className="intake-error" role="alert">{error}</p>}
      {status && <p className="muted" role="status">{status}</p>}

      <div className="pricing-grid">
        <section className="pricing-card">
          <span className="index-label">FREE</span>
          <h2>Personal</h2>
          <div className="pricing-price">{price(0, 0)} <small>/ forever</small></div>
          <ul className="pricing-features">
            <li><Check size={15} aria-hidden="true" /> Every browser tool</li>
            <li><Check size={15} aria-hidden="true" /> No account needed</li>
            <li><Check size={15} aria-hidden="true" /> Files stay on your device</li>
            <li><Check size={15} aria-hidden="true" /> No watermarks added</li>
          </ul>
          <Link className="button" to="/directory" style={{ marginTop: 'auto' }}>Use free tools</Link>
        </section>

        <section className="pricing-card pricing-card-featured">
          <span className="index-label">PRO</span>
          <h2>Paperclip Pro</h2>
          <div className="pricing-price">{price(config.pricing.proInr, config.pricing.proUsd)} <small>{period}</small></div>
          <ul className="pricing-features">
            <li><Check size={15} aria-hidden="true" /> Sponsor placements hidden while signed in</li>
            <li><Check size={15} aria-hidden="true" /> Payment history in your account</li>
            <li><Check size={15} aria-hidden="true" /> Helps fund new tools</li>
          </ul>
          <p className="muted">Pro adds no extra tools: the free plan already has them all.</p>
          {planButton('pro', true)}
        </section>

        <section className="pricing-card">
          <span className="index-label">BUSINESS</span>
          <h2>Paperclip Business</h2>
          <div className="pricing-price">{price(config.pricing.businessInr, config.pricing.businessUsd)} <small>{period}</small></div>
          <ul className="pricing-features">
            <li><Check size={15} aria-hidden="true" /> Everything in Pro</li>
            <li><Check size={15} aria-hidden="true" /> Create and revoke API keys</li>
          </ul>
          <p className="muted">There is no public API to call with these keys yet. Buy this plan only if you want keys reserved for when there is.</p>
          {planButton('business', false)}
        </section>
      </div>
    </div>
  )
}
