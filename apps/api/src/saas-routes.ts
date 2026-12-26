import { randomBytes, randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { SaasConfig } from './saas-config.js';
import {
  hashApiKey,
  hashSessionToken,
  hashPassword,
  parseCookieHeader,
  rejectUnknownUser,
  signSandboxOrder,
  signSessionToken,
  verifyPassword,
  verifyRazorpayLinkSignature,
  verifyRazorpayWebhookSignature,
  verifySandboxOrder,
  verifySessionToken,
  verifyStripeWebhookSignature,
} from './security.js';
import { DEFAULT_FLAGS, type PaymentActivation, type SaasStore, type UserRecord } from './store.js';

const COOKIE_NAME = 'paperclip_session';
const PERIOD_DAYS = 30;
/** Time allowed for a late renewal webhook before a renewing plan lapses. */
const RENEWAL_GRACE_MS = 3 * 86400_000;
const PROVIDER_TIMEOUT_MS = 10_000;

const registerSchema = z.object({
  email: z.string().trim().email().max(180),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8).max(128),
}).strict();

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
}).strict();

const orderSchema = z.object({
  plan: z.enum(['pro', 'business']),
  currency: z.enum(['INR', 'USD']).default('INR'),
}).strict();

const razorpayVerifySchema = z.object({
  plan: z.enum(['pro', 'business']),
  orderId: z.string().min(4).max(120),
  paymentId: z.string().min(4).max(120),
  signature: z.string().min(4).max(200),
}).strict();

const razorpayConfirmSchema = z.object({
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{4,60}$/),
  paymentLinkId: z.string().regex(/^plink_[A-Za-z0-9]{4,60}$/),
  referenceId: z.string().max(40),
  status: z.string().max(20),
  signature: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

const telemetrySchema = z.object({
  toolId: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
  category: z.string().trim().min(1).max(40),
}).strict();

const feedbackSchema = z.object({
  toolId: z.string().trim().max(80).optional(),
  rating: z.number().int().min(1).max(5).optional(),
  message: z.string().trim().min(3).max(1000),
  contactEmail: z.string().trim().email().max(180).optional(),
}).strict();

const clientErrorSchema = z.object({
  route: z.string().trim().min(1).max(140),
  message: z.string().trim().min(1).max(300),
}).strict();

const apiKeySchema = z.object({
  label: z.string().trim().min(1).max(60),
}).strict();

const adminUserPatchSchema = z.object({
  role: z.enum(['user', 'admin']).optional(),
  plan: z.enum(['free', 'pro', 'business']).optional(),
}).strict();

const adminFlagSchema = z.object({
  enabled: z.boolean(),
  description: z.string().max(200).optional(),
}).strict();

const adminToolSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().max(200).optional(),
}).strict();

const toolIdSchema = z.string().max(80).regex(/^[a-z0-9-]+$/);

const adminAdSchema = z.object({
  slot: z.enum(['directory-top', 'workspace-bottom', 'footer-sponsor']),
  title: z.string().trim().min(2).max(80),
  body: z.string().trim().min(4).max(180),
  ctaLabel: z.string().trim().min(2).max(30),
  ctaUrl: z.string().trim().url().refine(u => u.startsWith('https://'), 'Must use HTTPS URL'),
  active: z.boolean().default(true),
}).strict();

function serializeCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function publicUser(u: UserRecord) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, plan: u.plan, createdAt: u.createdAt };
}

export function createSaasRouter(store: SaasStore, config: SaasConfig) {
  const router = express.Router();

  const authRateLimiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'rate_limited' },
  });

  const reportRateLimiter = rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'rate_limited' },
  });

  const failedLoginLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    // Per address and email, so guessing one account is slowed without locking its owner out elsewhere.
    keyGenerator: req => `${ipKeyGenerator(req.ip ?? '')}|${String((req.body as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase().slice(0, 180)}`,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'too_many_attempts' },
  });

  const logEvent = (event: string, detail: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...detail }));
  const priceMinor = (plan: 'pro' | 'business', currency: 'INR' | 'USD') => 100 * (currency === 'INR'
    ? (plan === 'pro' ? config.pricing.proInr : config.pricing.businessInr)
    : (plan === 'pro' ? config.pricing.proUsd : config.pricing.businessUsd));
  const razorpayAuth = () => `Basic ${Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64')}`;
  const stripeFetch = (path: string, params: URLSearchParams) => fetch(`https://api.stripe.com${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.stripeSecretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  const isPaidPlan = (plan: unknown): plan is 'pro' | 'business' => plan === 'pro' || plan === 'business';

  const activate = async (input: PaymentActivation) => {
    const result = await store.activatePaidPlan(input);
    if (result.outcome === 'unknown_user' || result.outcome === 'payment_belongs_to_other_user') {
      logEvent('payment_not_applied', { reason: result.outcome, provider: input.provider, paymentId: input.paymentId });
    }
    return result;
  };

  // Without a trustworthy secret and database, sessions could be forged or paid plans lost.
  // Health checks, public config, feedback and telemetry keep working.
  router.use(['/auth', '/billing', '/account', '/admin', '/webhooks'], (req, res, next) => {
    if (!config.accountsDisabledReason) return next();
    if (req.method === 'GET' && req.baseUrl.endsWith('/auth') && req.path === '/me') {
      res.json({ user: null, subscription: null });
      return;
    }
    res.status(503).json({ error: 'accounts_unavailable' });
  });

  // Webhook routes receive raw Buffer bodies for HMAC verification BEFORE express.json().
  // A failure while storing answers 500 so the provider retries; replays are ignored by payment ID.
  router.post('/webhooks/razorpay', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    const signature = req.header('x-razorpay-signature') ?? '';
    const secret = config.razorpayWebhookSecret;
    if (!secret || !Buffer.isBuffer(req.body) || !verifyRazorpayWebhookSignature(req.body, signature, secret)) {
      res.status(400).json({ error: 'invalid_webhook_signature' });
      return;
    }
    type Notes = { userId?: string; plan?: string };
    let event: { event?: string; payload?: { payment?: { entity?: { id?: string; notes?: Notes; amount?: number; currency?: string } }; payment_link?: { entity?: { id?: string; notes?: Notes } } } };
    try {
      event = JSON.parse(req.body.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'invalid_webhook_payload' });
      return;
    }
    if (event?.event === 'payment.captured' || event?.event === 'payment_link.paid') {
      const payment = event.payload?.payment?.entity;
      const link = event.payload?.payment_link?.entity;
      const notes = link?.notes ?? payment?.notes;
      if (payment?.id && notes?.userId && isPaidPlan(notes.plan)) {
        // Notes on a payment can be written by whoever opens a checkout with the public key ID,
        // so the amount must match the plan being claimed.
        if (payment.currency !== 'INR' || payment.amount !== priceMinor(notes.plan, 'INR')) {
          logEvent('payment_not_applied', { reason: 'amount_mismatch', provider: 'razorpay', paymentId: payment.id });
        } else {
          await activate({
            userId: notes.userId,
            plan: notes.plan,
            provider: 'razorpay',
            providerSubId: link?.id,
            paymentId: payment.id,
            amountMinor: payment.amount,
            currency: 'INR',
            days: PERIOD_DAYS,
            renews: false,
          });
        }
      }
    }
    res.json({ received: true });
  });

  router.post('/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    const header = req.header('stripe-signature') ?? '';
    const secret = config.stripeWebhookSecret;
    if (!secret || !Buffer.isBuffer(req.body) || !verifyStripeWebhookSignature(req.body, header, secret)) {
      res.status(400).json({ error: 'invalid_webhook_signature' });
      return;
    }
    type Meta = { userId?: string; plan?: string };
    type StripeObject = {
      id?: string; metadata?: Meta; amount_total?: number; amount_paid?: number; currency?: string; payment_status?: string;
      billing_reason?: string; subscription?: string | null;
      subscription_details?: { metadata?: Meta };
      parent?: { subscription_details?: { metadata?: Meta; subscription?: string } };
    };
    let event: { type?: string; data?: { object?: StripeObject } };
    try {
      event = JSON.parse(req.body.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'invalid_webhook_payload' });
      return;
    }
    const obj = event?.data?.object;
    if (event?.type === 'checkout.session.completed' && obj?.id && obj.payment_status !== 'unpaid') {
      const { userId, plan } = obj.metadata ?? {};
      if (userId && isPaidPlan(plan)) {
        await activate({
          userId,
          plan,
          provider: 'stripe',
          providerSubId: obj.subscription ?? undefined,
          paymentId: obj.id,
          amountMinor: obj.amount_total ?? priceMinor(plan, 'USD'),
          currency: (obj.currency ?? 'usd').toUpperCase(),
          days: PERIOD_DAYS,
          renews: true,
        });
      }
    } else if (event?.type === 'invoice.paid' && obj?.id && obj.billing_reason === 'subscription_cycle') {
      // Monthly renewal. The first invoice is already covered by checkout.session.completed.
      const details = obj.parent?.subscription_details;
      const { userId, plan } = details?.metadata ?? obj.subscription_details?.metadata ?? {};
      if (userId && isPaidPlan(plan)) {
        await activate({
          userId,
          plan,
          provider: 'stripe',
          providerSubId: details?.subscription ?? obj.subscription ?? undefined,
          paymentId: obj.id,
          amountMinor: obj.amount_paid ?? priceMinor(plan, 'USD'),
          currency: (obj.currency ?? 'usd').toUpperCase(),
          days: PERIOD_DAYS,
          renews: true,
        });
      }
    } else if (event?.type === 'customer.subscription.deleted' && obj?.id) {
      await store.endProviderSubscription('stripe', obj.id);
    }
    res.json({ received: true });
  });

  router.use(express.json({ limit: '64kb' }));

  const requireCsrf = (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    if (req.header('x-paperclip-csrf') !== '1') {
      res.status(403).json({ error: 'csrf_required' });
      return;
    }
    next();
  };

  const resolveAuthUser = async (req: Request): Promise<UserRecord | null> => {
    const cookies = parseCookieHeader(req.header('cookie'));
    const token = cookies[COOKIE_NAME];
    if (!token) return null;
    const claims = verifySessionToken(token, config.sessionSecret);
    if (!claims || await store.isSessionRevoked(hashSessionToken(token))) return null;
    const user = await store.findUserById(claims.uid);
    if (!user || user.plan === 'free') return user;
    // A paid period that ran out ends here; plans granted by an admin have no subscription.
    const sub = await store.getActiveSubscription(user.id);
    if (!sub) return user;
    const endsAt = new Date(sub.currentPeriodEnd).getTime() + (sub.cancelAtPeriodEnd ? 0 : RENEWAL_GRACE_MS);
    if (endsAt > Date.now()) return user;
    await store.cancelSubscription(user.id);
    return store.findUserById(user.id);
  };

  const flagEnabled = async (key: string) => (await store.listFlags()).find(f => f.key === key)?.enabled !== false;

  /** Answers the request and returns true when a new checkout must not start. */
  const refuseCheckout = async (user: UserRecord, plan: 'pro' | 'business', res: Response): Promise<boolean> => {
    if (!await flagEnabled('pro_billing_enabled')) {
      res.status(403).json({ error: 'billing_disabled' });
      return true;
    }
    // Business is only worth selling once its API keys can be used.
    if (plan === 'business' && !await flagEnabled('business_api_enabled')) {
      res.status(403).json({ error: 'plan_unavailable' });
      return true;
    }
    const sub = await store.getActiveSubscription(user.id);
    // A second checkout would leave the first Stripe subscription charging as well.
    if (sub && sub.provider === 'stripe' && !sub.cancelAtPeriodEnd) {
      res.status(409).json({ error: 'active_subscription' });
      return true;
    }
    return false;
  };

  const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    (req as Request & { authUser: UserRecord }).authUser = user;
    next();
  };

  const requireAdmin = async (req: Request, res: Response, next: NextFunction) => {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    if (user.role !== 'admin') {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    (req as Request & { authUser: UserRecord }).authUser = user;
    next();
  };

  // Public runtime configuration (no secrets!)
  router.get('/config/public', async (_req, res) => {
    const [flags, ads, controls] = await Promise.all([store.listFlags(), store.listAds(true), store.listToolControls()]);
    const flagMap = Object.fromEntries(flags.map(f => [f.key, f.enabled]));
    res.json({
      pricing: config.pricing,
      providers: {
        razorpayConfigured: config.razorpayReady,
        razorpayKeyId: config.razorpayKeyId ?? null,
        stripeConfigured: config.stripeReady,
        sandbox: config.sandboxPayments,
      },
      accountsEnabled: !config.accountsDisabledReason,
      flags: flagMap,
      ads: flagMap.ads_enabled ? ads : [],
      disabledTools: controls.filter(c => !c.enabled),
    });
  });

  // Privacy-safe anonymous tool run counter
  router.post('/telemetry/tool-use', requireCsrf, async (req, res) => {
    const parsed = telemetrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_telemetry' });
      return;
    }
    if (await flagEnabled('telemetry_enabled')) {
      await store.recordToolRun(parsed.data.toolId, parsed.data.category);
    }
    res.status(204).end();
  });

  router.post('/telemetry/client-error', reportRateLimiter, requireCsrf, async (req, res) => {
    const parsed = clientErrorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_error_report' });
      return;
    }
    await store.recordErrorLog(parsed.data.route, parsed.data.message);
    res.status(204).end();
  });

  router.post('/feedback', reportRateLimiter, requireCsrf, async (req, res) => {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_feedback' });
      return;
    }
    const item = await store.createFeedback(parsed.data);
    res.status(201).json({ feedback: item });
  });

  // Auth routes
  router.post('/auth/register', authRateLimiter, requireCsrf, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_registration' });
      return;
    }
    const existing = await store.findUserByEmail(parsed.data.email);
    // The administrator address is reserved, so nobody can claim it before the account is seeded.
    if (existing || parsed.data.email.toLowerCase() === config.adminEmail) {
      res.status(409).json({ error: 'email_exists' });
      return;
    }
    const user = await store.createUser({
      email: parsed.data.email,
      name: parsed.data.name,
      passwordHash: hashPassword(parsed.data.password),
    });
    const token = signSessionToken({ uid: user.id, role: user.role, exp: Date.now() + 7 * 86400_000 }, config.sessionSecret);
    res.setHeader('Set-Cookie', serializeCookie(COOKIE_NAME, token, 7 * 86400, config.cookieSecure));
    res.status(201).json({ user: publicUser(user) });
  });

  router.post('/auth/login', authRateLimiter, requireCsrf, failedLoginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_credentials' });
      return;
    }
    const user = await store.findUserByEmail(parsed.data.email);
    if (!(user ? verifyPassword(parsed.data.password, user.passwordHash) : rejectUnknownUser(parsed.data.password)) || !user) {
      res.status(401).json({ error: 'invalid_credentials' });
      return;
    }
    const token = signSessionToken({ uid: user.id, role: user.role, exp: Date.now() + 7 * 86400_000 }, config.sessionSecret);
    res.setHeader('Set-Cookie', serializeCookie(COOKIE_NAME, token, 7 * 86400, config.cookieSecure));
    res.json({ user: publicUser(user) });
  });

  router.post('/auth/logout', requireCsrf, async (req, res) => {
    const token = parseCookieHeader(req.header('cookie'))[COOKIE_NAME];
    const claims = token ? verifySessionToken(token, config.sessionSecret) : null;
    // Only tokens we signed are stored, so junk cookies cannot fill the table.
    if (token && claims) await store.revokeSession(hashSessionToken(token), claims.exp);
    res.setHeader('Set-Cookie', serializeCookie(COOKIE_NAME, '', 0, config.cookieSecure));
    res.json({ ok: true });
  });

  router.get('/auth/me', async (req, res) => {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.json({ user: null, subscription: null });
      return;
    }
    const subscription = await store.getActiveSubscription(user.id);
    res.json({ user: publicUser(user), subscription });
  });

  // Billing & Subscriptions
  // Live Razorpay uses a hosted Payment Link: the buyer leaves for razorpay.com and comes back.
  // The embedded checkout.js needs third-party script, which the site's CSP forbids on purpose.
  router.post('/billing/razorpay/order', authRateLimiter, requireCsrf, requireAuth, async (req, res) => {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_plan' });
      return;
    }
    const user = (req as Request & { authUser: UserRecord }).authUser;
    const { plan } = parsed.data;
    const amountMinor = priceMinor(plan, 'INR');
    if (await refuseCheckout(user, plan, res)) return;

    if (config.razorpayReady) {
      try {
        const rpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
          method: 'POST',
          headers: { Authorization: razorpayAuth(), 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
          body: JSON.stringify({
            amount: amountMinor,
            currency: 'INR',
            accept_partial: false,
            description: `Paperclip ${plan === 'pro' ? 'Pro' : 'Business'}, ${PERIOD_DAYS} days`,
            reference_id: `pc_${randomUUID().replaceAll('-', '')}`,
            expire_by: Math.floor(Date.now() / 1000) + 30 * 60,
            notes: { userId: user.id, plan },
            callback_url: `${config.publicUrl}/account`,
            callback_method: 'get',
          }),
        });
        const link = rpRes.ok ? await rpRes.json() as { id?: string; short_url?: string } : null;
        if (!link?.short_url?.startsWith('https://')) {
          logEvent('razorpay_upstream_error', { status: rpRes.status });
          res.status(502).json({ error: 'razorpay_upstream_error' });
          return;
        }
        res.json({ mode: 'live', url: link.short_url, amount: amountMinor, currency: 'INR' });
      } catch {
        res.status(502).json({ error: 'razorpay_unreachable' });
      }
      return;
    }

    if (!config.sandboxPayments) {
      res.status(503).json({ error: 'checkout_unavailable' });
      return;
    }
    const orderId = `order_sandbox_${randomUUID().slice(0, 10)}`;
    const sandboxPaymentId = `pay_sandbox_${randomUUID().slice(0, 10)}`;
    res.json({
      mode: 'sandbox',
      orderId,
      sandboxPaymentId,
      sandboxSignature: signSandboxOrder({ orderId, paymentId: sandboxPaymentId, userId: user.id, plan }, config.sessionSecret),
      amount: amountMinor,
      currency: 'INR',
    });
  });

  // Completes a sandbox order. Live payments are confirmed by /confirm or the webhook.
  router.post('/billing/razorpay/verify', authRateLimiter, requireCsrf, requireAuth, async (req, res) => {
    if (!config.sandboxPayments) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    const parsed = razorpayVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_verification_payload' });
      return;
    }
    const user = (req as Request & { authUser: UserRecord }).authUser;
    const { plan, orderId, paymentId, signature } = parsed.data;
    if (!verifySandboxOrder({ orderId, paymentId, userId: user.id, plan }, signature, config.sessionSecret)) {
      res.status(400).json({ error: 'invalid_payment_signature' });
      return;
    }
    const result = await activate({
      userId: user.id, plan, provider: 'sandbox', providerSubId: orderId, paymentId,
      amountMinor: priceMinor(plan, 'INR'), currency: 'INR', days: PERIOD_DAYS, renews: true,
    });
    if (!('invoice' in result)) {
      res.status(409).json({ error: 'payment_not_applied' });
      return;
    }
    res.json({ subscription: result.subscription, invoice: result.invoice });
  });

  // The buyer returned from a Razorpay Payment Link. The query string is only a hint:
  // plan, owner and amount come from Razorpay itself.
  router.post('/billing/razorpay/confirm', authRateLimiter, requireCsrf, requireAuth, async (req, res) => {
    if (!config.razorpayReady) {
      res.status(503).json({ error: 'checkout_unavailable' });
      return;
    }
    const parsed = razorpayConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_verification_payload' });
      return;
    }
    const user = (req as Request & { authUser: UserRecord }).authUser;
    const { paymentId, paymentLinkId, referenceId, status, signature } = parsed.data;
    if (!verifyRazorpayLinkSignature({ linkId: paymentLinkId, referenceId, status, paymentId }, signature, config.razorpayKeySecret!)) {
      res.status(400).json({ error: 'invalid_payment_signature' });
      return;
    }
    let link: { status?: string; amount_paid?: number; currency?: string; notes?: { userId?: string; plan?: string } };
    try {
      const rpRes = await fetch(`https://api.razorpay.com/v1/payment_links/${paymentLinkId}`, {
        headers: { Authorization: razorpayAuth() },
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      if (!rpRes.ok) throw new Error('razorpay_upstream_error');
      link = await rpRes.json();
    } catch {
      res.status(502).json({ error: 'razorpay_unreachable' });
      return;
    }
    const plan = link.notes?.plan;
    if (link.notes?.userId !== user.id || !isPaidPlan(plan)) {
      res.status(403).json({ error: 'payment_belongs_to_other_account' });
      return;
    }
    if (link.status !== 'paid' || link.currency !== 'INR' || !link.amount_paid) {
      res.status(409).json({ error: 'payment_not_completed' });
      return;
    }
    const result = await activate({
      userId: user.id, plan, provider: 'razorpay', providerSubId: paymentLinkId, paymentId,
      amountMinor: link.amount_paid, currency: 'INR', days: PERIOD_DAYS, renews: false,
    });
    if (!('invoice' in result)) {
      res.status(409).json({ error: 'payment_not_applied' });
      return;
    }
    res.json({ subscription: result.subscription, invoice: result.invoice });
  });

  router.post('/billing/stripe/checkout', authRateLimiter, requireCsrf, requireAuth, async (req, res) => {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_plan' });
      return;
    }
    const user = (req as Request & { authUser: UserRecord }).authUser;
    const { plan } = parsed.data;
    const amountMinor = priceMinor(plan, 'USD');
    if (await refuseCheckout(user, plan, res)) return;

    if (config.stripeReady) {
      try {
        const params = new URLSearchParams({
          mode: 'subscription',
          success_url: `${config.publicUrl}/account?checkout=success`,
          cancel_url: `${config.publicUrl}/pricing?checkout=canceled`,
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][unit_amount]': String(amountMinor),
          'line_items[0][price_data][recurring][interval]': 'month',
          'line_items[0][price_data][product_data][name]': `Paperclip ${plan === 'pro' ? 'Pro' : 'Business'}`,
          'line_items[0][quantity]': '1',
          'metadata[userId]': user.id,
          'metadata[plan]': plan,
          // Copied onto the subscription so renewal invoices can be matched to the account.
          'subscription_data[metadata][userId]': user.id,
          'subscription_data[metadata][plan]': plan,
        });
        const stripeRes = await stripeFetch('/v1/checkout/sessions', params);
        const session = stripeRes.ok ? await stripeRes.json() as { id?: string; url?: string } : null;
        if (!session?.url?.startsWith('https://')) {
          logEvent('stripe_upstream_error', { status: stripeRes.status });
          res.status(502).json({ error: 'stripe_upstream_error' });
          return;
        }
        res.json({ mode: 'live', sessionId: session.id, url: session.url });
      } catch {
        res.status(502).json({ error: 'stripe_unreachable' });
      }
      return;
    }

    if (!config.sandboxPayments) {
      res.status(503).json({ error: 'checkout_unavailable' });
      return;
    }
    const sandboxId = `cs_sandbox_${randomUUID().slice(0, 10)}`;
    const result = await activate({
      userId: user.id, plan, provider: 'sandbox', providerSubId: sandboxId, paymentId: sandboxId,
      amountMinor, currency: 'USD', days: PERIOD_DAYS, renews: true,
    });
    if (!('invoice' in result)) {
      res.status(409).json({ error: 'payment_not_applied' });
      return;
    }
    res.json({ mode: 'sandbox', subscription: result.subscription, invoice: result.invoice });
  });

  router.post('/billing/cancel', authRateLimiter, requireCsrf, requireAuth, async (req, res) => {
    const user = (req as Request & { authUser: UserRecord }).authUser;
    const active = await store.getActiveSubscription(user.id);
    if (!active) {
      res.status(404).json({ error: 'no_active_subscription' });
      return;
    }
    if (active.provider === 'sandbox') {
      res.json({ subscription: await store.cancelSubscription(user.id) });
      return;
    }
    if (active.provider === 'stripe' && !active.cancelAtPeriodEnd) {
      // Stripe must stop charging before we say the plan is canceled.
      if (!config.stripeSecretKey || !active.providerSubId?.startsWith('sub_')) {
        res.status(409).json({ error: 'cancel_needs_support' });
        return;
      }
      try {
        const stripeRes = await stripeFetch(`/v1/subscriptions/${encodeURIComponent(active.providerSubId)}`, new URLSearchParams({ cancel_at_period_end: 'true' }));
        if (!stripeRes.ok) {
          logEvent('stripe_upstream_error', { status: stripeRes.status });
          res.status(502).json({ error: 'stripe_upstream_error' });
          return;
        }
      } catch {
        res.status(502).json({ error: 'stripe_unreachable' });
        return;
      }
    }
    res.json({ subscription: await store.scheduleCancellation(user.id) });
  });

  router.get('/billing/invoices', requireAuth, async (req, res) => {
    const user = (req as Request & { authUser: UserRecord }).authUser;
    res.json({ invoices: await store.listInvoices(user.id) });
  });

  // Business API Keys
  router.get('/account/api-keys', requireAuth, async (req, res) => {
    const user = (req as Request & { authUser: UserRecord }).authUser;
    res.json({ keys: await store.listApiKeys(user.id) });
  });

  router.post('/account/api-keys', authRateLimiter, requireCsrf, requireAuth, async (req, res) => {
    const user = (req as Request & { authUser: UserRecord }).authUser;
    if (user.plan !== 'business' && user.role !== 'admin') {
      res.status(403).json({ error: 'business_plan_required' });
      return;
    }
    if (!await flagEnabled('business_api_enabled')) {
      res.status(403).json({ error: 'api_keys_disabled' });
      return;
    }
    const parsed = apiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_label' });
      return;
    }
    if ((await store.listApiKeys(user.id)).filter(k => !k.revokedAt).length >= 20) {
      res.status(409).json({ error: 'too_many_api_keys' });
      return;
    }
    const rawKey = `pk_live_${randomBytes(24).toString('hex')}`;
    const record = await store.createApiKey({
      userId: user.id,
      label: parsed.data.label,
      keyPrefix: rawKey.slice(0, 15),
      keyHash: hashApiKey(rawKey),
    });
    res.status(201).json({ key: { id: record.id, label: record.label, keyPrefix: record.keyPrefix, createdAt: record.createdAt }, rawKey });
  });

  router.delete('/account/api-keys/:id', requireCsrf, requireAuth, async (req, res) => {
    const user = (req as Request & { authUser: UserRecord }).authUser;
    const ok = await store.revokeApiKey(user.id, String(req.params.id));
    if (!ok) { res.status(404).json({ error: 'not_found' }); return; }
    res.json({ ok: true });
  });

  // Admin Dashboard API
  router.get('/admin/overview', requireAdmin, async (_req, res) => {
    const [totals, users, subscriptions, invoices, topTools, flags, ads, toolControls, feedback, errorLogs] = await Promise.all([
      store.totals(),
      store.listUsers(),
      store.listSubscriptions(),
      store.listInvoices(),
      store.listTopTools(25),
      store.listFlags(),
      store.listAds(false),
      store.listToolControls(),
      store.listFeedback(),
      store.listErrorLogs(),
    ]);
    const mem = process.memoryUsage();
    res.json({
      summary: {
        totalUsers: totals.totalUsers,
        activeSubscriptions: totals.activeSubscriptions,
        proUsers: totals.proUsers,
        businessUsers: totals.businessUsers,
        revenueInr: totals.revenueInrMinor / 100,
        revenueUsd: totals.revenueUsdMinor / 100,
        totalInvoices: totals.totalInvoices,
        sandboxInvoices: totals.sandboxInvoices,
      },
      resources: {
        uptimeSeconds: Math.round(process.uptime()),
        rssMiB: Math.round(mem.rss / 1024 / 1024),
        heapUsedMiB: Math.round(mem.heapUsed / 1024 / 1024),
        nodeVersion: process.version,
      },
      users,
      subscriptions,
      invoices,
      topTools,
      flags,
      ads,
      toolControls,
      feedback,
      errorLogs,
    });
  });

  router.patch('/admin/users/:id', requireCsrf, requireAdmin, async (req, res) => {
    const parsed = adminUserPatchSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'invalid_user_patch' }); return; }
    const admin = (req as Request & { authUser: UserRecord }).authUser;
    if (req.params.id === admin.id && parsed.data.role === 'user') {
      res.status(409).json({ error: 'cannot_demote_self' });
      return;
    }
    const updated = await store.updateUser(String(req.params.id), parsed.data);
    if (!updated) { res.status(404).json({ error: 'not_found' }); return; }
    res.json({ user: publicUser(updated) });
  });

  router.put('/admin/flags/:key', requireCsrf, requireAdmin, async (req, res) => {
    const parsed = adminFlagSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'invalid_flag' }); return; }
    if (!DEFAULT_FLAGS.some(f => f.key === req.params.key)) { res.status(404).json({ error: 'not_found' }); return; }
    const flag = await store.setFlag(String(req.params.key), parsed.data.enabled, parsed.data.description);
    res.json({ flag });
  });

  router.put('/admin/tools/:toolId', requireCsrf, requireAdmin, async (req, res) => {
    const parsed = adminToolSchema.safeParse(req.body);
    if (!parsed.success || !toolIdSchema.safeParse(req.params.toolId).success) { res.status(400).json({ error: 'invalid_tool_control' }); return; }
    const control = await store.setToolControl(String(req.params.toolId), parsed.data.enabled, parsed.data.reason ?? '');
    res.json({ control });
  });

  router.post('/admin/ads', requireCsrf, requireAdmin, async (req, res) => {
    const parsed = adminAdSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'invalid_ad' }); return; }
    const ad = await store.createAd(parsed.data);
    res.status(201).json({ ad });
  });

  router.delete('/admin/ads/:id', requireCsrf, requireAdmin, async (req, res) => {
    const ok = await store.deleteAd(String(req.params.id));
    if (!ok) { res.status(404).json({ error: 'not_found' }); return; }
    res.json({ ok: true });
  });

  router.patch('/admin/feedback/:id', requireCsrf, requireAdmin, async (req, res) => {
    const item = await store.resolveFeedback(String(req.params.id));
    if (!item) { res.status(404).json({ error: 'not_found' }); return; }
    res.json({ feedback: item });
  });

  return router;
}
