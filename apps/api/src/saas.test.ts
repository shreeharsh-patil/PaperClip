import { createHmac } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.mjs';
import { migrate } from './migrate.js';
import { readSaasConfig } from './saas-config.js';
import { signSessionToken } from './security.js';
import { MemorySaasStore, PostgresSaasStore, type SaasStore } from './store.js';

const quiet = () => {};

// Set TEST_DATABASE_URL to an EMPTY throwaway database to run every test here against PostgreSQL. It is wiped each time.
const testDatabase = process.env.TEST_DATABASE_URL;
const newStore = (): SaasStore => testDatabase ? new PostgresSaasStore(testDatabase) : new MemorySaasStore();
if (testDatabase) {
  const pool = new Pool({ connectionString: testDatabase, max: 1 });
  beforeAll(() => migrate(testDatabase));
  beforeEach(async () => {
    await pool.query('TRUNCATE users, subscriptions, invoices, api_keys, feature_flags, ad_placements, tool_controls, tool_telemetry, feedback, error_logs, revoked_sessions CASCADE');
  });
  afterAll(() => pool.end());
}

function setupTestApp() {
  const store = newStore();
  const config = readSaasConfig({
    SESSION_SECRET: 'test-session-secret-32-chars-minimum',
    ADMIN_EMAIL: 'admin@paperclip.test',
    ADMIN_PASSWORD: 'AdminPassword123!',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_wh_secret',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_secret',
  });
  const app = createApp({ store, saasConfig: config, log: quiet });
  return { app, store, config };
}

describe('Paperclip SaaS API (Auth, Razorpay, Stripe, Telemetry, Admin)', () => {
  it('enforces CSRF, registers user, issues session cookie, and enforces RBAC', async () => {
    const { app } = setupTestApp();
    // Missing CSRF header rejected
    await request(app)
      .post('/api/auth/register')
      .send({ email: 'u@example.com', name: 'User', password: 'password123' })
      .expect(403, { error: 'csrf_required' });

    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Paperclip-CSRF', '1')
      .send({ email: 'u@example.com', name: 'User', password: 'password123' })
      .expect(201);
    expect(reg.body.user.plan).toBe('free');
    const cookie = reg.headers['set-cookie']![0]!.split(';')[0]!;

    // Regular user cannot access admin dashboard
    await request(app).get('/api/admin/overview').set('Cookie', cookie).expect(403, { error: 'forbidden' });

    // Unauthenticated rejected
    await request(app).get('/api/admin/overview').expect(401, { error: 'unauthorized' });
  });

  it('completes Razorpay sandbox order, signature verification, invoice, and cancellation', async () => {
    const { app } = setupTestApp();
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Paperclip-CSRF', '1')
      .send({ email: 'pro@example.com', name: 'Pro User', password: 'password123' })
      .expect(201);
    const cookie = reg.headers['set-cookie']![0]!.split(';')[0]!;

    const order = await request(app)
      .post('/api/billing/razorpay/order')
      .set('Cookie', cookie)
      .set('X-Paperclip-CSRF', '1')
      .send({ plan: 'pro', currency: 'INR' })
      .expect(200);
    expect(order.body.mode).toBe('sandbox');
    expect(order.body.amount).toBe(19900);

    // Tampered signature must fail
    await request(app)
      .post('/api/billing/razorpay/verify')
      .set('Cookie', cookie)
      .set('X-Paperclip-CSRF', '1')
      .send({
        plan: 'pro',
        orderId: order.body.orderId,
        paymentId: order.body.sandboxPaymentId,
        signature: 'bad_signature',
      })
      .expect(400, { error: 'invalid_payment_signature' });

    const verified = await request(app)
      .post('/api/billing/razorpay/verify')
      .set('Cookie', cookie)
      .set('X-Paperclip-CSRF', '1')
      .send({
        plan: 'pro',
        orderId: order.body.orderId,
        paymentId: order.body.sandboxPaymentId,
        signature: order.body.sandboxSignature,
      })
      .expect(200);
    expect(verified.body.subscription.plan).toBe('pro');
    expect(verified.body.invoice.amountMinor).toBe(19900);

    const invoices = await request(app).get('/api/billing/invoices').set('Cookie', cookie).expect(200);
    expect(invoices.body.invoices).toHaveLength(1);

    await request(app)
      .post('/api/billing/cancel')
      .set('Cookie', cookie)
      .set('X-Paperclip-CSRF', '1')
      .expect(200);

    const me = await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.user.plan).toBe('free');
  });

  it('validates Razorpay and Stripe webhook HMAC signatures and rejects forged payloads', async () => {
    const { app, store } = setupTestApp();
    const user = await store.createUser({ email: 'hook@example.com', name: 'Hook', passwordHash: 'x' });

    const rzpBody = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_123', amount: 79900, currency: 'INR', notes: { userId: user.id, plan: 'business' } } } },
    });
    const rzpSig = createHmac('sha256', 'rzp_wh_secret').update(rzpBody).digest('hex');

    await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'wrong')
      .send(rzpBody)
      .expect(400);

    await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', rzpSig)
      .send(rzpBody)
      .expect(200, { received: true });

    expect((await store.findUserById(user.id))?.plan).toBe('business');

    const ts = Math.floor(Date.now() / 1000);
    const stripeBody = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_123', amount_total: 500, currency: 'usd', metadata: { userId: user.id, plan: 'pro' } } },
    });
    const stripeSig = createHmac('sha256', 'whsec_test_secret').update(`${ts}.${stripeBody}`).digest('hex');

    await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', `t=${ts - 1000},v1=${stripeSig}`)
      .send(stripeBody)
      .expect(400);

    await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', `t=${ts},v1=${stripeSig}`)
      .send(stripeBody)
      .expect(200, { received: true });

    expect((await store.findUserById(user.id))?.plan).toBe('pro');
  });

  it('rejects document contents in telemetry and supports Admin Dashboard controls', async () => {
    const { app, store } = setupTestApp();
    await store.setFlag('telemetry_enabled', true);
    // Privacy check: telemetry strictly rejects arbitrary fields
    await request(app)
      .post('/api/telemetry/tool-use')
      .set('X-Paperclip-CSRF', '1')
      .send({ toolId: 'merge-pdf', category: 'PDF', fileContent: 'sensitive' })
      .expect(400, { error: 'invalid_telemetry' });

    await request(app)
      .post('/api/telemetry/tool-use')
      .set('X-Paperclip-CSRF', '1')
      .send({ toolId: 'merge-pdf', category: 'PDF' })
      .expect(204);

    // Wait briefly for seedBootstrapAdmin to complete, then login as admin
    await new Promise(r => setTimeout(r, 40));
    const login = await request(app)
      .post('/api/auth/login')
      .set('X-Paperclip-CSRF', '1')
      .send({ email: 'admin@paperclip.test', password: 'AdminPassword123!' })
      .expect(200);
    const adminCookie = login.headers['set-cookie']![0]!.split(';')[0]!;

    await request(app)
      .put('/api/admin/flags/ads_enabled')
      .set('Cookie', adminCookie)
      .set('X-Paperclip-CSRF', '1')
      .send({ enabled: true })
      .expect(200);

    await request(app)
      .post('/api/admin/ads')
      .set('Cookie', adminCookie)
      .set('X-Paperclip-CSRF', '1')
      .send({
        slot: 'workspace-bottom',
        title: 'Sponsor',
        body: 'Privacy-first hosting partner',
        ctaLabel: 'Learn more',
        ctaUrl: 'https://example.com',
        active: true,
      })
      .expect(201);

    const overview = await request(app).get('/api/admin/overview').set('Cookie', adminCookie).expect(200);
    expect(overview.body.topTools[0].toolId).toBe('merge-pdf');
    expect(overview.body.ads).toHaveLength(1);

    const pub = await request(app).get('/api/config/public').expect(200);
    expect(pub.body.flags.ads_enabled).toBe(true);
    expect(pub.body.ads).toHaveLength(1);
  });
});

const strongSecret = 'k3J9xQ7vLr2TzP8mWc5YhB1nDf6GsA4e';
const productionEnv = {
  NODE_ENV: 'production', HOST: '0.0.0.0', PUBLIC_URL: 'https://clip.test/', DATABASE_URL: 'postgres://unused', SESSION_SECRET: strongSecret,
};
const razorpayEnv = { RAZORPAY_KEY_ID: 'rzp_live_id', RAZORPAY_KEY_SECRET: 'rzp_key_secret', RAZORPAY_WEBHOOK_SECRET: 'rzp_wh_secret' };
const stripeEnv = { STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_WEBHOOK_SECRET: 'whsec_test_secret' };

function appWith(env: Record<string, string>) {
  const store = newStore();
  return { store, app: createApp({ store, saasConfig: readSaasConfig(env), log: quiet, maxRequestsPerMinute: 1000 }) };
}
type App = ReturnType<typeof appWith>['app'];
const post = (app: App, path: string, cookie = '') => request(app).post(`/api${path}`).set('Cookie', cookie).set('X-Paperclip-CSRF', '1');

async function register(app: App, email: string) {
  const res = await post(app, '/auth/register').send({ email, name: 'Test', password: 'password123' }).expect(201);
  return { cookie: res.headers['set-cookie']![0]!.split(';')[0]!, header: res.headers['set-cookie']![0]!, id: res.body.user.id as string };
}
const plan = async (store: SaasStore, id: string) => (await store.findUserById(id))?.plan;

function stripeEvent(app: App, type: string, object: object) {
  const body = JSON.stringify({ type, data: { object } });
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'whsec_test_secret').update(`${ts}.${body}`).digest('hex');
  return request(app).post('/api/webhooks/stripe').set('Content-Type', 'application/json').set('stripe-signature', `t=${ts},v1=${sig}`).send(body);
}
function razorpayEvent(app: App, event: string, payload: object) {
  const body = JSON.stringify({ event, payload });
  const sig = createHmac('sha256', 'rzp_wh_secret').update(body).digest('hex');
  return request(app).post('/api/webhooks/razorpay').set('Content-Type', 'application/json').set('x-razorpay-signature', sig).send(body);
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('deployment safety', () => {
  it('keeps accounts off in production without a strong secret or a database', async () => {
    const cases = [
      { ...productionEnv, SESSION_SECRET: '' },
      { ...productionEnv, SESSION_SECRET: 'short' },
      { ...productionEnv, SESSION_SECRET: 'replace-with-at-least-32-random-characters' },
      { ...productionEnv, SESSION_SECRET: 'a'.repeat(40) },
      { ...productionEnv, DATABASE_URL: '' },
    ];
    for (const env of cases) {
      const { app } = appWith(env);
      await post(app, '/auth/register').send({ email: 'a@example.com', name: 'A', password: 'password123' }).expect(503, { error: 'accounts_unavailable' });
      await request(app).get('/api/auth/me').expect(200, { user: null, subscription: null });
      await request(app).get('/api/health/live').expect(200);
      expect((await request(app).get('/api/config/public').expect(200)).body.accountsEnabled).toBe(false);
    }
  });

  it('never signs sessions with the placeholder secret', async () => {
    const placeholder = 'replace-with-at-least-32-random-characters';
    const { app, store } = appWith({ SESSION_SECRET: placeholder });
    const user = await store.createUser({ email: 'root@example.com', name: 'Root', passwordHash: 'x', role: 'admin' });
    const forged = signSessionToken({ uid: user.id, role: 'admin', exp: Date.now() + 60_000 }, placeholder);
    await request(app).get('/api/admin/overview').set('Cookie', `paperclip_session=${forged}`).expect(401);
  });

  it('closes sandbox checkout on any deployment, even when NODE_ENV was forgotten', async () => {
    expect(readSaasConfig({}).sandboxPayments).toBe(true);
    for (const env of [{ HOST: '0.0.0.0' }, { VERCEL: '1' }, { PUBLIC_URL: 'https://clip.test' }, { NODE_ENV: 'production' }]) {
      expect(readSaasConfig(env as Record<string, string>).sandboxPayments).toBe(false);
    }
    const { app, store } = appWith(productionEnv);
    const user = await register(app, 'free@example.com');
    expect(user.header).toMatch(/HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
    await post(app, '/billing/stripe/checkout', user.cookie).send({ plan: 'pro' }).expect(503, { error: 'checkout_unavailable' });
    await post(app, '/billing/razorpay/order', user.cookie).send({ plan: 'pro' }).expect(503, { error: 'checkout_unavailable' });
    await post(app, '/billing/razorpay/verify', user.cookie)
      .send({ plan: 'pro', orderId: 'order_sandbox_1', paymentId: 'pay_sandbox_1', signature: 'abcd' }).expect(404);
    expect(await plan(store, user.id)).toBe('free');
  });

  it('answers malformed and oversized JSON as a client error', async () => {
    const { app } = appWith({});
    await post(app, '/feedback').set('Content-Type', 'application/json').send('{bad').expect(400, { error: 'invalid_body' });
    await post(app, '/feedback').send({ message: 'x'.repeat(70_000) }).expect(413, { error: 'payload_too_large' });
  });
});

describe('sessions and accounts', () => {
  it('rejects tampered, expired and re-signed session tokens and ignores the role inside them', async () => {
    const { app } = appWith({ SESSION_SECRET: strongSecret });
    const user = await register(app, 'u@example.com');
    const claims = (exp: number) => ({ uid: user.id, role: 'admin' as const, exp });
    const overview = (token: string) => request(app).get('/api/admin/overview').set('Cookie', `paperclip_session=${token}`);
    const [, sig] = user.cookie.split('=')[1]!.split('.');
    await overview(`${Buffer.from(JSON.stringify(claims(Date.now() + 1e6))).toString('base64url')}.${sig}`).expect(401);
    await overview(signSessionToken(claims(Date.now() + 1e6), 'other')).expect(401);
    await overview(signSessionToken(claims(Date.now() - 1), strongSecret)).expect(401);
    // Correctly signed but claiming admin: the stored role decides.
    await overview(signSessionToken(claims(Date.now() + 1e6), strongSecret)).expect(403);
  });

  it('refuses self-assigned roles, the reserved admin address and admin self-demotion', async () => {
    const { app, store } = appWith({ SESSION_SECRET: strongSecret, ADMIN_EMAIL: 'Boss@example.com' });
    await post(app, '/auth/register').send({ email: 'x@example.com', name: 'X', password: 'password123', role: 'admin' }).expect(400);
    await post(app, '/auth/register').send({ email: 'boss@example.com', name: 'X', password: 'password123' }).expect(409);
    const user = await register(app, 'u@example.com');
    const patch = (body: object) => request(app).patch(`/api/admin/users/${user.id}`).set('Cookie', user.cookie).set('X-Paperclip-CSRF', '1').send(body);
    await patch({ role: 'admin' }).expect(403);
    await store.updateUser(user.id, { role: 'admin' });
    await patch({ role: 'user' }).expect(409, { error: 'cannot_demote_self' });
  });

  it('slows password guessing per account without blocking other accounts', async () => {
    const { app } = appWith({});
    await register(app, 'target@example.com');
    await register(app, 'other@example.com');
    for (let i = 0; i < 10; i++) {
      await post(app, '/auth/login').send({ email: 'target@example.com', password: `wrong-${i}` }).expect(401, { error: 'invalid_credentials' });
    }
    await post(app, '/auth/login').send({ email: 'TARGET@example.com', password: 'password123' }).expect(429, { error: 'too_many_attempts' });
    await post(app, '/auth/login').send({ email: 'other@example.com', password: 'password123' }).expect(200);
  });
});

describe('billing integrity', () => {
  it('binds sandbox orders to their plan and user, and redeems them once', async () => {
    const { app } = appWith({});
    const buyer = await register(app, 'buyer@example.com');
    const thief = await register(app, 'thief@example.com');
    const { body: o } = await post(app, '/billing/razorpay/order', buyer.cookie).send({ plan: 'pro' }).expect(200);
    const claim = { orderId: o.orderId, paymentId: o.sandboxPaymentId, signature: o.sandboxSignature };
    await post(app, '/billing/razorpay/verify', buyer.cookie).send({ ...claim, plan: 'business' }).expect(400);
    await post(app, '/billing/razorpay/verify', thief.cookie).send({ ...claim, plan: 'pro' }).expect(400);
    const first = await post(app, '/billing/razorpay/verify', buyer.cookie).send({ ...claim, plan: 'pro' }).expect(200);
    const again = await post(app, '/billing/razorpay/verify', buyer.cookie).send({ ...claim, plan: 'pro' }).expect(200);
    expect(again.body.invoice.id).toBe(first.body.invoice.id);
    expect((await request(app).get('/api/billing/invoices').set('Cookie', buyer.cookie)).body.invoices).toHaveLength(1);
  });

  it('ignores replayed webhooks, underpaid plans and unknown users', async () => {
    const { app, store } = appWith({ RAZORPAY_WEBHOOK_SECRET: 'rzp_wh_secret', STRIPE_WEBHOOK_SECRET: 'whsec_test_secret' });
    const user = await register(app, 'hook@example.com');
    const payment = (id: string, amount: number, userId = user.id) => ({ payment: { entity: { id, amount, currency: 'INR', notes: { userId, plan: 'business' } } } });
    await razorpayEvent(app, 'payment.captured', payment('pay_cheap', 100)).expect(200);
    await razorpayEvent(app, 'payment.captured', payment('pay_ghost', 79900, 'nobody')).expect(200);
    expect(await plan(store, user.id)).toBe('free');
    expect(await store.listInvoices()).toHaveLength(0);
    for (let i = 0; i < 3; i++) await razorpayEvent(app, 'payment.captured', payment('pay_ok', 79900)).expect(200);
    await razorpayEvent(app, 'payment_link.paid', { ...payment('pay_ok', 79900), payment_link: { entity: { id: 'plink_1', notes: { userId: user.id, plan: 'business' } } } }).expect(200);
    expect(await plan(store, user.id)).toBe('business');
    expect(await store.listInvoices()).toHaveLength(1);
    const totals = await store.totals();
    expect(totals.revenueInrMinor).toBe(79900);
  });

  it('opens a hosted Razorpay page and confirms the return against Razorpay, not the query string', async () => {
    const { app, store } = appWith({ ...productionEnv, ...razorpayEnv });
    const user = await register(app, 'live@example.com');
    const other = await register(app, 'other@example.com');
    let link = { status: 'paid', amount_paid: 19900, currency: 'INR', notes: { userId: user.id, plan: 'pro' } };
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json(init.method === 'POST' ? { id: 'plink_abcd1', short_url: 'https://rzp.io/i/abc' } : link);
    });
    const order = await post(app, '/billing/razorpay/order', user.cookie).send({ plan: 'pro' }).expect(200);
    expect(order.body).toEqual({ mode: 'live', url: 'https://rzp.io/i/abc', amount: 19900, currency: 'INR' });
    const sent = JSON.parse(String(calls[0]!.init.body));
    expect(sent).toMatchObject({ amount: 19900, callback_url: 'https://clip.test/account', callback_method: 'get', notes: { userId: user.id, plan: 'pro' } });
    expect(sent.reference_id.length).toBeLessThanOrEqual(40);

    const signature = createHmac('sha256', 'rzp_key_secret').update('plink_abcd1|ref1|paid|pay_abcd1').digest('hex');
    const back = { paymentId: 'pay_abcd1', paymentLinkId: 'plink_abcd1', referenceId: 'ref1', status: 'paid', signature };
    await post(app, '/billing/razorpay/confirm', user.cookie).send({ ...back, signature: 'a'.repeat(64) }).expect(400);
    await post(app, '/billing/razorpay/confirm', other.cookie).send(back).expect(403);
    link = { ...link, status: 'created' };
    await post(app, '/billing/razorpay/confirm', user.cookie).send(back).expect(409, { error: 'payment_not_completed' });
    link = { ...link, status: 'paid' };
    const ok = await post(app, '/billing/razorpay/confirm', user.cookie).send(back).expect(200);
    expect(ok.body.subscription).toMatchObject({ plan: 'pro', provider: 'razorpay', cancelAtPeriodEnd: true });
    await post(app, '/billing/razorpay/confirm', user.cookie).send(back).expect(200);
    expect(await store.listInvoices(user.id)).toHaveLength(1);
  });

  it('renews, cancels and ends Stripe subscriptions without double charging', async () => {
    const { app, store } = appWith({ ...productionEnv, ...stripeEnv });
    const user = await register(app, 'stripe@example.com');
    const metadata = { userId: user.id, plan: 'pro' };
    await stripeEvent(app, 'checkout.session.completed', { id: 'cs_0', payment_status: 'unpaid', metadata }).expect(200);
    expect(await plan(store, user.id)).toBe('free');
    await stripeEvent(app, 'checkout.session.completed', { id: 'cs_1', subscription: 'sub_live1', payment_status: 'paid', amount_total: 500, currency: 'usd', metadata }).expect(200);
    await stripeEvent(app, 'invoice.paid', { id: 'in_1', billing_reason: 'subscription_create', amount_paid: 500, currency: 'usd', parent: { subscription_details: { metadata, subscription: 'sub_live1' } } }).expect(200);
    expect(await store.listInvoices(user.id)).toHaveLength(1);
    const firstEnd = (await store.getActiveSubscription(user.id))!.currentPeriodEnd;
    await stripeEvent(app, 'invoice.paid', { id: 'in_2', billing_reason: 'subscription_cycle', amount_paid: 500, currency: 'usd', parent: { subscription_details: { metadata, subscription: 'sub_live1' } } }).expect(200);
    const renewed = (await store.getActiveSubscription(user.id))!;
    expect(renewed.currentPeriodEnd > firstEnd).toBe(true);
    expect(renewed.providerSubId).toBe('sub_live1');

    await post(app, '/billing/stripe/checkout', user.cookie).send({ plan: 'pro' }).expect(409, { error: 'active_subscription' });

    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    await post(app, '/billing/cancel', user.cookie).expect(502);
    expect((await store.getActiveSubscription(user.id))!.cancelAtPeriodEnd).toBe(false);
    fetchMock.mockImplementation(async () => Response.json({}));
    const canceled = await post(app, '/billing/cancel', user.cookie).expect(200);
    expect(fetchMock.mock.calls[1]![0]).toBe('https://api.stripe.com/v1/subscriptions/sub_live1');
    expect(String(fetchMock.mock.calls[1]![1].body)).toBe('cancel_at_period_end=true');
    expect(canceled.body.subscription).toMatchObject({ status: 'active', cancelAtPeriodEnd: true });
    expect(await plan(store, user.id)).toBe('pro');

    await stripeEvent(app, 'customer.subscription.deleted', { id: 'sub_old' }).expect(200);
    expect(await plan(store, user.id)).toBe('pro');
    await stripeEvent(app, 'customer.subscription.deleted', { id: 'sub_live1' }).expect(200);
    expect(await plan(store, user.id)).toBe('free');
  });

  it('ends a paid plan when its period runs out', async () => {
    const { app, store } = appWith({});
    const user = await register(app, 'lapsed@example.com');
    await store.activatePaidPlan({ userId: user.id, plan: 'pro', provider: 'razorpay', paymentId: 'pay_1', amountMinor: 19900, currency: 'INR', days: -1, renews: false });
    expect(await plan(store, user.id)).toBe('pro');
    const me = await request(app).get('/api/auth/me').set('Cookie', user.cookie).expect(200);
    expect(me.body).toMatchObject({ user: { plan: 'free' }, subscription: null });
  });

  it('honours the billing and API key flags', async () => {
    const { app, store } = appWith({});
    const user = await register(app, 'flags@example.com');
    await store.setFlag('pro_billing_enabled', false);
    await post(app, '/billing/stripe/checkout', user.cookie).send({ plan: 'pro' }).expect(403, { error: 'billing_disabled' });
    await post(app, '/account/api-keys', user.cookie).send({ label: 'CI' }).expect(403, { error: 'business_plan_required' });
    // Business stays off sale until its keys are switched on.
    await store.setFlag('pro_billing_enabled', true);
    await post(app, '/billing/razorpay/order', user.cookie).send({ plan: 'business' }).expect(403, { error: 'plan_unavailable' });
    await store.setFlag('business_api_enabled', true);
    await store.updateUser(user.id, { plan: 'business' });
    const key = await post(app, '/account/api-keys', user.cookie).send({ label: 'CI' }).expect(201);
    expect(key.body.rawKey).toMatch(/^pk_live_[0-9a-f]{48}$/);
    const listed = await request(app).get('/api/account/api-keys').set('Cookie', user.cookie).expect(200);
    expect(JSON.stringify(listed.body)).not.toContain('keyHash');
    await store.setFlag('business_api_enabled', false);
    await post(app, '/account/api-keys', user.cookie).send({ label: 'CI' }).expect(403, { error: 'api_keys_disabled' });
  });

  it('ends a session everywhere it was copied when its owner signs out', async () => {
    const { app } = appWith({});
    const user = await register(app, 'leaver@example.com');
    await request(app).get('/api/billing/invoices').set('Cookie', user.cookie).expect(200);
    await post(app, '/auth/logout', user.cookie).expect(200);
    await request(app).get('/api/billing/invoices').set('Cookie', user.cookie).expect(401);
    const again = await post(app, '/auth/login').send({ email: 'leaver@example.com', password: 'password123' }).expect(200);
    await request(app).get('/api/billing/invoices').set('Cookie', again.headers['set-cookie']![0]!.split(';')[0]!).expect(200);
  });

  it('counts tool use only after an admin turns it on', async () => {
    const { app, store } = appWith({});
    const send = () => post(app, '/telemetry/tool-use').send({ toolId: 'merge-pdf', category: 'PDF' }).expect(204);
    await send();
    expect(await store.listTopTools()).toEqual([]);
    await store.setFlag('telemetry_enabled', true);
    await send();
    expect((await store.listTopTools())[0]).toMatchObject({ toolId: 'merge-pdf', runs: 1 });
  });
});
