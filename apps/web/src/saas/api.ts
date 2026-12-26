export type PublicConfig = {
  pricing: { proInr: number; businessInr: number; proUsd: number; businessUsd: number }
  providers: { razorpayConfigured: boolean; razorpayKeyId: string | null; stripeConfigured: boolean; sandbox: boolean }
  accountsEnabled: boolean
  flags: Record<string, boolean>
  ads: { id: string; slot: string; title: string; body: string; ctaLabel: string; ctaUrl: string; active: boolean }[]
  disabledTools: { toolId: string; enabled: boolean; reason: string }[]
}

export type AuthUser = {
  id: string
  email: string
  name: string
  role: 'user' | 'admin'
  plan: 'free' | 'pro' | 'business'
  createdAt: string
}

export type SubscriptionInfo = {
  id: string
  plan: 'pro' | 'business'
  provider: string
  status: string
  amountMinor: number
  currency: string
  currentPeriodEnd: string
  cancelAtPeriodEnd: boolean
}

export type InvoiceInfo = {
  id: string
  plan: string
  provider: string
  amountMinor: number
  currency: string
  status: string
  issuedAt: string
}

export const DEFAULT_PUBLIC_CONFIG: PublicConfig = {
  pricing: { proInr: 199, businessInr: 799, proUsd: 5, businessUsd: 15 },
  providers: { razorpayConfigured: false, razorpayKeyId: null, stripeConfigured: false, sandbox: false },
  accountsEnabled: false,
  flags: { ads_enabled: false, pro_billing_enabled: true, business_api_enabled: false, telemetry_enabled: false },
  ads: [],
  disabledTools: [],
}

/** `offline`: no API answered. `disabled`: it answered, but runs without accounts. */
export type ApiState = 'online' | 'offline' | 'disabled'

export const OFFLINE_MESSAGE = 'Accounts are offline right now; every tool still works.'

const ERROR_TEXT: Record<string, string> = {
  accounts_unavailable: OFFLINE_MESSAGE,
  active_subscription: 'You already have a renewing subscription. Cancel it on the Account page before starting another.',
  api_keys_disabled: 'API key creation is switched off right now.',
  billing_disabled: 'Upgrades are switched off right now.',
  business_plan_required: 'API keys need the Business plan.',
  cancel_needs_support: 'This subscription cannot be canceled from here. Please contact support, so you are not charged again.',
  cannot_demote_self: 'You cannot remove your own administrator role.',
  checkout_unavailable: 'Payments are not set up on this site, so nothing was charged.',
  csrf_required: 'The request was blocked for safety. Reload the page and try again.',
  email_exists: 'That email already has an account. Sign in instead.',
  forbidden: 'This account is not an administrator.',
  internal_error: 'Something failed on the server. Try again in a moment.',
  invalid_ad: 'Check the placement: title and copy are required, and the link must start with https://.',
  invalid_credentials: 'Wrong email or password.',
  invalid_feedback: 'Write at least 3 characters, and check the email address if you added one.',
  invalid_label: 'Give the key a label of up to 60 characters.',
  invalid_payment_signature: 'This payment link could not be verified. If you were charged, contact support with your payment ID.',
  invalid_registration: 'Check your details: a name, a valid email, and a password of 8 to 128 characters.',
  invalid_tool_control: 'Tool IDs use lowercase letters, numbers and hyphens.',
  no_active_subscription: 'There is no active subscription to cancel.',
  not_found: 'That item no longer exists.',
  payment_belongs_to_other_account: 'This payment was made from a different account. Sign in to that account to use it.',
  payment_not_completed: 'The payment has not been completed, so your plan is unchanged.',
  rate_limited: 'Too many requests. Wait a minute and try again.',
  razorpay_unreachable: 'Razorpay could not be reached. Try again in a moment.',
  razorpay_upstream_error: 'Razorpay could not start the checkout. Nothing was charged.',
  stripe_unreachable: 'Stripe could not be reached. Try again in a moment.',
  stripe_upstream_error: 'Stripe could not complete the request. Try again in a moment.',
  too_many_api_keys: 'You have 20 active keys. Revoke one first.',
  too_many_attempts: 'Too many failed sign-ins. Try again in 15 minutes.',
  unauthorized: 'Your session has ended. Sign in again.',
}

export class ApiError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(ERROR_TEXT[code] ?? `The request failed (${status}).`)
    this.name = 'ApiError'
  }
}

export class ApiOfflineError extends Error {
  constructor() {
    super(OFFLINE_MESSAGE)
    this.name = 'ApiOfflineError'
  }
}

export const errorText = (error: unknown, fallback = 'Something went wrong. Try again.') =>
  error instanceof ApiError || error instanceof ApiOfflineError ? error.message : fallback

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.method && init.method !== 'GET' && init.method !== 'HEAD') {
    headers.set('X-Paperclip-CSRF', '1')
    if (!headers.has('Content-Type') && typeof init.body === 'string') {
      headers.set('Content-Type', 'application/json')
    }
  }
  let res: Response
  try {
    res = await fetch(`/api${path}`, { signal: AbortSignal.timeout(20_000), ...init, headers, credentials: 'same-origin' })
  } catch {
    throw new ApiOfflineError()
  }
  if (res.status === 204) return undefined as T
  // A static host or a proxy without an API behind it answers with HTML or plain text.
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new ApiOfflineError()
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const code = data && typeof data === 'object' && 'error' in data ? String(data.error) : ''
    throw new ApiError(code, res.status)
  }
  return data as T
}

export type PublicSession = { state: ApiState; config: PublicConfig }

/** One request tells a page both the configuration and whether the API is there at all. */
export async function loadPublicSession(): Promise<PublicSession> {
  try {
    const data = await apiFetch<Partial<PublicConfig>>('/config/public')
    if (!data?.pricing || !data.flags || !data.providers) return { state: 'offline', config: DEFAULT_PUBLIC_CONFIG }
    const config = { ...DEFAULT_PUBLIC_CONFIG, ...data }
    return { state: config.accountsEnabled ? 'online' : 'disabled', config }
  } catch {
    return { state: 'offline', config: DEFAULT_PUBLIC_CONFIG }
  }
}

export type Me = { user: AuthUser | null; subscription: SubscriptionInfo | null }

export const fetchMe = () => apiFetch<Me>('/auth/me')

export const authApi = {
  register: (payload: { email: string; name: string; password: string }) =>
    apiFetch<{ user: AuthUser }>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: AuthUser }>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
}

export const billingApi = {
  createRazorpayOrder: (plan: 'pro' | 'business') =>
    apiFetch<{ mode: 'live' | 'sandbox'; url?: string; orderId?: string; sandboxPaymentId?: string; sandboxSignature?: string; amount: number; currency: string }>(
      '/billing/razorpay/order',
      { method: 'POST', body: JSON.stringify({ plan, currency: 'INR' }) }
    ),
  verifyRazorpay: (payload: { plan: 'pro' | 'business'; orderId: string; paymentId: string; signature: string }) =>
    apiFetch<{ subscription: SubscriptionInfo; invoice: InvoiceInfo }>('/billing/razorpay/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  confirmRazorpay: (payload: { paymentId: string; paymentLinkId: string; referenceId: string; status: string; signature: string }) =>
    apiFetch<{ subscription: SubscriptionInfo; invoice: InvoiceInfo }>('/billing/razorpay/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createStripeCheckout: (plan: 'pro' | 'business') =>
    apiFetch<{ mode: 'live' | 'sandbox'; url?: string; subscription?: SubscriptionInfo; invoice?: InvoiceInfo }>(
      '/billing/stripe/checkout',
      { method: 'POST', body: JSON.stringify({ plan, currency: 'USD' }) }
    ),
  cancel: () => apiFetch<{ subscription: SubscriptionInfo }>('/billing/cancel', { method: 'POST' }),
  invoices: () => apiFetch<{ invoices: InvoiceInfo[] }>('/billing/invoices'),
}

export const accountApi = {
  listKeys: () => apiFetch<{ keys: { id: string; label: string; keyPrefix: string; createdAt: string; revokedAt?: string }[] }>('/account/api-keys'),
  createKey: (label: string) => apiFetch<{ key: { id: string; label: string; keyPrefix: string; createdAt: string }; rawKey: string }>('/account/api-keys', { method: 'POST', body: JSON.stringify({ label }) }),
  revokeKey: (id: string) => apiFetch<{ ok: boolean }>(`/account/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

export const feedbackApi = {
  submit: (payload: { toolId?: string; rating?: number; message: string; contactEmail?: string }) =>
    apiFetch('/feedback', { method: 'POST', body: JSON.stringify(payload) }),
}

export const telemetryApi = {
  toolUse: (toolId: string, category: string) =>
    apiFetch<void>('/telemetry/tool-use', { method: 'POST', body: JSON.stringify({ toolId, category }) }),
  clientError: (route: string, message: string) =>
    apiFetch<void>('/telemetry/client-error', { method: 'POST', body: JSON.stringify({ route, message }) }),
}

export type AdminOverview = {
  summary: { totalUsers: number; activeSubscriptions: number; proUsers: number; businessUsers: number; revenueInr: number; revenueUsd: number; totalInvoices: number; sandboxInvoices: number }
  resources: { uptimeSeconds: number; rssMiB: number; heapUsedMiB: number; nodeVersion: string }
  users: AuthUser[]
  subscriptions: SubscriptionInfo[]
  invoices: InvoiceInfo[]
  topTools: { toolId: string; category: string; runs: number; lastRunAt: string }[]
  flags: { key: string; enabled: boolean; description: string }[]
  ads: PublicConfig['ads']
  toolControls: { toolId: string; enabled: boolean; reason: string }[]
  feedback: { id: string; toolId?: string; rating?: number; message: string; contactEmail?: string; status: string; createdAt: string }[]
  errorLogs: { id: string; route: string; message: string; createdAt: string }[]
}

export const adminApi = {
  overview: () => apiFetch<AdminOverview>('/admin/overview'),
  updateUser: (id: string, patch: { role?: 'user' | 'admin'; plan?: 'free' | 'pro' | 'business' }) =>
    apiFetch(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  setFlag: (key: string, enabled: boolean) =>
    apiFetch(`/admin/flags/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  setToolControl: (toolId: string, enabled: boolean, reason = '') =>
    apiFetch(`/admin/tools/${encodeURIComponent(toolId)}`, { method: 'PUT', body: JSON.stringify({ enabled, reason }) }),
  createAd: (ad: { slot: string; title: string; body: string; ctaLabel: string; ctaUrl: string; active: boolean }) =>
    apiFetch('/admin/ads', { method: 'POST', body: JSON.stringify(ad) }),
  deleteAd: (id: string) => apiFetch(`/admin/ads/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  resolveFeedback: (id: string) => apiFetch(`/admin/feedback/${encodeURIComponent(id)}`, { method: 'PATCH' }),
}
