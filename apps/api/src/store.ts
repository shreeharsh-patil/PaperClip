import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from './security.js';
import type { SaasConfig } from './saas-config.js';

export type UserRecord = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'business';
  createdAt: string;
};

export type SubscriptionRecord = {
  id: string;
  userId: string;
  plan: 'pro' | 'business';
  provider: 'razorpay' | 'stripe' | 'sandbox';
  providerSubId?: string;
  status: 'active' | 'canceled' | 'past_due';
  amountMinor: number;
  currency: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
};

export type InvoiceRecord = {
  id: string;
  userId: string;
  subscriptionId?: string;
  plan: string;
  provider: string;
  providerPaymentId?: string;
  amountMinor: number;
  currency: string;
  status: 'paid' | 'refunded';
  issuedAt: string;
};

export type ApiKeyRecord = {
  id: string;
  userId: string;
  label: string;
  keyPrefix: string;
  keyHash: string;
  createdAt: string;
  revokedAt?: string;
};

export type PaymentActivation = {
  userId: string;
  plan: 'pro' | 'business';
  provider: SubscriptionRecord['provider'];
  providerSubId?: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  /** Length of the paid period. */
  days: number;
  /** False when the provider will not charge again by itself. */
  renews: boolean;
};
export type ActivationResult =
  | { outcome: 'activated' | 'duplicate'; subscription: SubscriptionRecord | null; invoice: InvoiceRecord }
  | { outcome: 'unknown_user' | 'payment_belongs_to_other_user' };

export type StoreTotals = {
  totalUsers: number;
  proUsers: number;
  businessUsers: number;
  activeSubscriptions: number;
  totalInvoices: number;
  sandboxInvoices: number;
  /** Excludes sandbox checkouts: no money moved. */
  revenueInrMinor: number;
  revenueUsdMinor: number;
};

export const DEFAULT_FLAGS: FeatureFlag[] = [
  { key: 'ads_enabled', enabled: false, description: 'Show sponsor placements to free users.' },
  { key: 'pro_billing_enabled', enabled: true, description: 'Allow Pro and Business checkout.' },
  { key: 'business_api_enabled', enabled: false, description: 'Sell Business and let its users issue API keys. No public API accepts these keys yet.' },
  { key: 'telemetry_enabled', enabled: false, description: 'Accept anonymous tool-usage counts.' },
];

/** Buying the same plan again adds to the time already paid for. */
function periodEndFrom(now: number, days: number, existing: SubscriptionRecord | null, activation: PaymentActivation): string {
  const existingEnd = existing && existing.plan === activation.plan && existing.provider === activation.provider
    && activation.provider !== 'sandbox' ? new Date(existing.currentPeriodEnd).getTime() : 0;
  return new Date(Math.max(now, existingEnd) + days * 86400_000).toISOString();
}

export type FeatureFlag = { key: string; enabled: boolean; description: string };
export type AdPlacement = { id: string; slot: string; title: string; body: string; ctaLabel: string; ctaUrl: string; active: boolean };
export type ToolControl = { toolId: string; enabled: boolean; reason: string };
export type ToolTelemetryRow = { toolId: string; category: string; runs: number; lastRunAt: string };
export type FeedbackRow = { id: string; toolId?: string; rating?: number; message: string; contactEmail?: string; status: 'open' | 'resolved'; createdAt: string };
export type ErrorLogRow = { id: string; route: string; message: string; createdAt: string };

export interface SaasStore {
  createUser(input: { email: string; name: string; passwordHash: string; role?: 'user' | 'admin'; plan?: 'free' | 'pro' | 'business' }): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  listUsers(): Promise<Omit<UserRecord, 'passwordHash'>[]>;
  /** Signed-out session tokens, kept by hash until they would have expired anyway. */
  revokeSession(tokenHash: string, expiresAt: number): Promise<void>;
  isSessionRevoked(tokenHash: string): Promise<boolean>;
  updateUser(id: string, patch: Partial<Pick<UserRecord, 'role' | 'plan'>>): Promise<UserRecord | null>;

  /** Records a payment once: replaying the same payment ID changes nothing. */
  activatePaidPlan(input: PaymentActivation): Promise<ActivationResult>;
  getActiveSubscription(userId: string): Promise<SubscriptionRecord | null>;
  listSubscriptions(): Promise<SubscriptionRecord[]>;
  /** Ends the active subscription now and returns the user to Free. */
  cancelSubscription(userId: string): Promise<SubscriptionRecord | null>;
  /** Keeps the plan until the paid period ends. */
  scheduleCancellation(userId: string): Promise<SubscriptionRecord | null>;
  /** Ends the active subscription only if it is this provider subscription. */
  endProviderSubscription(provider: SubscriptionRecord['provider'], providerSubId: string): Promise<boolean>;

  listInvoices(userId?: string): Promise<InvoiceRecord[]>;
  totals(): Promise<StoreTotals>;

  createApiKey(input: Omit<ApiKeyRecord, 'id' | 'createdAt'>): Promise<ApiKeyRecord>;
  listApiKeys(userId: string): Promise<Omit<ApiKeyRecord, 'keyHash'>[]>;
  revokeApiKey(userId: string, id: string): Promise<boolean>;

  listFlags(): Promise<FeatureFlag[]>;
  setFlag(key: string, enabled: boolean, description?: string): Promise<FeatureFlag>;

  listAds(activeOnly?: boolean): Promise<AdPlacement[]>;
  createAd(ad: Omit<AdPlacement, 'id'>): Promise<AdPlacement>;
  deleteAd(id: string): Promise<boolean>;

  listToolControls(): Promise<ToolControl[]>;
  setToolControl(toolId: string, enabled: boolean, reason?: string): Promise<ToolControl>;

  recordToolRun(toolId: string, category: string): Promise<void>;
  listTopTools(limit?: number): Promise<ToolTelemetryRow[]>;

  createFeedback(fb: Omit<FeedbackRow, 'id' | 'status' | 'createdAt'>): Promise<FeedbackRow>;
  listFeedback(): Promise<FeedbackRow[]>;
  resolveFeedback(id: string): Promise<FeedbackRow | null>;

  recordErrorLog(route: string, message: string): Promise<void>;
  listErrorLogs(): Promise<ErrorLogRow[]>;
}

const newInvoiceId = () => `INV-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`;

export class MemorySaasStore implements SaasStore {
  private users = new Map<string, UserRecord>();
  private subscriptions: SubscriptionRecord[] = [];
  private invoices: InvoiceRecord[] = [];
  private apiKeys: ApiKeyRecord[] = [];
  private flags = new Map<string, FeatureFlag>(DEFAULT_FLAGS.map(f => [f.key, f]));
  private ads: AdPlacement[] = [];
  private toolControls = new Map<string, ToolControl>();
  private telemetry = new Map<string, ToolTelemetryRow>();
  private feedback: FeedbackRow[] = [];
  private errorLogs: ErrorLogRow[] = [];
  private revoked = new Map<string, number>();

  async revokeSession(tokenHash: string, expiresAt: number) {
    for (const [hash, end] of this.revoked) if (end < Date.now()) this.revoked.delete(hash);
    this.revoked.set(tokenHash, expiresAt);
  }

  async isSessionRevoked(tokenHash: string) {
    return this.revoked.has(tokenHash);
  }

  async createUser(input: { email: string; name: string; passwordHash: string; role?: 'user' | 'admin'; plan?: 'free' | 'pro' | 'business' }) {
    const email = input.email.toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === email) throw new Error('Email is already registered.');
    }
    const user: UserRecord = {
      id: randomUUID(),
      email,
      name: input.name,
      passwordHash: input.passwordHash,
      role: input.role ?? 'user',
      plan: input.plan ?? 'free',
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  async findUserByEmail(email: string) {
    const clean = email.toLowerCase();
    for (const u of this.users.values()) if (u.email === clean) return u;
    return null;
  }

  async findUserById(id: string) {
    return this.users.get(id) ?? null;
  }

  async listUsers() {
    return [...this.users.values()].map(({ passwordHash: _, ...rest }) => rest);
  }

  async updateUser(id: string, patch: Partial<Pick<UserRecord, 'role' | 'plan'>>) {
    const u = this.users.get(id);
    if (!u) return null;
    if (patch.role) u.role = patch.role;
    if (patch.plan) u.plan = patch.plan;
    return u;
  }

  async activatePaidPlan(input: PaymentActivation): Promise<ActivationResult> {
    const user = this.users.get(input.userId);
    if (!user) return { outcome: 'unknown_user' };
    const seen = this.invoices.find(i => i.provider === input.provider && i.providerPaymentId === input.paymentId);
    if (seen) {
      if (seen.userId !== user.id) return { outcome: 'payment_belongs_to_other_user' };
      return { outcome: 'duplicate', subscription: await this.getActiveSubscription(user.id), invoice: seen };
    }
    const previous = await this.getActiveSubscription(user.id);
    const currentPeriodEnd = periodEndFrom(Date.now(), input.days, previous, input);
    if (previous) previous.status = 'canceled';
    const subscription: SubscriptionRecord = {
      id: `sub_${randomUUID().slice(0, 12)}`,
      userId: user.id,
      plan: input.plan,
      provider: input.provider,
      providerSubId: input.providerSubId ?? input.paymentId,
      status: 'active',
      amountMinor: input.amountMinor,
      currency: input.currency,
      currentPeriodEnd,
      cancelAtPeriodEnd: !input.renews,
      createdAt: new Date().toISOString(),
    };
    this.subscriptions.unshift(subscription);
    user.plan = input.plan;
    const invoice: InvoiceRecord = {
      id: newInvoiceId(),
      userId: user.id,
      subscriptionId: subscription.id,
      plan: input.plan,
      provider: input.provider,
      providerPaymentId: input.paymentId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      status: 'paid',
      issuedAt: new Date().toISOString(),
    };
    this.invoices.unshift(invoice);
    return { outcome: 'activated', subscription, invoice };
  }

  async getActiveSubscription(userId: string) {
    return this.subscriptions.find(s => s.userId === userId && s.status === 'active') ?? null;
  }

  async listSubscriptions() {
    return this.subscriptions;
  }

  async cancelSubscription(userId: string) {
    const active = await this.getActiveSubscription(userId);
    if (!active) return null;
    active.cancelAtPeriodEnd = true;
    active.status = 'canceled';
    const user = this.users.get(userId);
    if (user) user.plan = 'free';
    return active;
  }

  async scheduleCancellation(userId: string) {
    const active = await this.getActiveSubscription(userId);
    if (!active) return null;
    active.cancelAtPeriodEnd = true;
    return active;
  }

  async endProviderSubscription(provider: SubscriptionRecord['provider'], providerSubId: string) {
    const match = this.subscriptions.find(s => s.provider === provider && s.providerSubId === providerSubId && s.status === 'active');
    return match ? Boolean(await this.cancelSubscription(match.userId)) : false;
  }

  async totals() {
    const users = [...this.users.values()];
    const paid = this.invoices.filter(i => i.status === 'paid' && i.provider !== 'sandbox');
    const revenue = (currency: string) => paid.filter(i => i.currency === currency).reduce((sum, i) => sum + i.amountMinor, 0);
    return {
      totalUsers: users.length,
      proUsers: users.filter(u => u.plan === 'pro').length,
      businessUsers: users.filter(u => u.plan === 'business').length,
      activeSubscriptions: this.subscriptions.filter(s => s.status === 'active').length,
      totalInvoices: this.invoices.length,
      sandboxInvoices: this.invoices.filter(i => i.provider === 'sandbox').length,
      revenueInrMinor: revenue('INR'),
      revenueUsdMinor: revenue('USD'),
    };
  }

  async listInvoices(userId?: string) {
    return userId ? this.invoices.filter(i => i.userId === userId) : this.invoices;
  }

  async createApiKey(input: Omit<ApiKeyRecord, 'id' | 'createdAt'>) {
    const record: ApiKeyRecord = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
    this.apiKeys.unshift(record);
    return record;
  }

  async listApiKeys(userId: string) {
    return this.apiKeys.filter(k => k.userId === userId).map(({ keyHash: _, ...rest }) => rest);
  }

  async revokeApiKey(userId: string, id: string) {
    const key = this.apiKeys.find(k => k.id === id && k.userId === userId);
    if (!key) return false;
    key.revokedAt = new Date().toISOString();
    return true;
  }

  async listFlags() {
    return [...this.flags.values()];
  }

  async setFlag(key: string, enabled: boolean, description?: string) {
    const prev = this.flags.get(key);
    const next: FeatureFlag = { key, enabled, description: description ?? prev?.description ?? '' };
    this.flags.set(key, next);
    return next;
  }

  async listAds(activeOnly = false) {
    return activeOnly ? this.ads.filter(a => a.active) : this.ads;
  }

  async createAd(ad: Omit<AdPlacement, 'id'>) {
    const item: AdPlacement = { ...ad, id: randomUUID() };
    this.ads.unshift(item);
    return item;
  }

  async deleteAd(id: string) {
    const before = this.ads.length;
    this.ads = this.ads.filter(a => a.id !== id);
    return this.ads.length < before;
  }

  async listToolControls() {
    return [...this.toolControls.values()];
  }

  async setToolControl(toolId: string, enabled: boolean, reason = '') {
    const item: ToolControl = { toolId, enabled, reason };
    if (enabled && !reason) this.toolControls.delete(toolId);
    else this.toolControls.set(toolId, item);
    return item;
  }

  async recordToolRun(toolId: string, category: string) {
    const prev = this.telemetry.get(toolId);
    // The endpoint is public: cap distinct IDs so junk cannot grow memory without limit.
    if (!prev && this.telemetry.size >= 2000) return;
    this.telemetry.set(toolId, {
      toolId,
      category,
      runs: (prev?.runs ?? 0) + 1,
      lastRunAt: new Date().toISOString(),
    });
  }

  async listTopTools(limit = 20) {
    return [...this.telemetry.values()].sort((a, b) => b.runs - a.runs).slice(0, limit);
  }

  async createFeedback(fb: Omit<FeedbackRow, 'id' | 'status' | 'createdAt'>) {
    const item: FeedbackRow = { ...fb, id: randomUUID(), status: 'open', createdAt: new Date().toISOString() };
    this.feedback.unshift(item);
    if (this.feedback.length > 200) this.feedback.pop();
    return item;
  }

  async listFeedback() {
    return this.feedback;
  }

  async resolveFeedback(id: string) {
    const item = this.feedback.find(f => f.id === id);
    if (!item) return null;
    item.status = 'resolved';
    return item;
  }

  async recordErrorLog(route: string, message: string) {
    this.errorLogs.unshift({ id: randomUUID(), route, message: message.slice(0, 300), createdAt: new Date().toISOString() });
    if (this.errorLogs.length > 100) this.errorLogs.pop();
  }

  async listErrorLogs() {
    return this.errorLogs;
  }
}

const SUB_COLUMNS = 'id, user_id AS "userId", plan, provider, provider_sub_id AS "providerSubId", status, amount_minor AS "amountMinor", currency, current_period_end AS "currentPeriodEnd", cancel_at_period_end AS "cancelAtPeriodEnd", created_at AS "createdAt"';
const INVOICE_COLUMNS = 'id, user_id AS "userId", subscription_id AS "subscriptionId", plan, provider, provider_payment_id AS "providerPaymentId", amount_minor AS "amountMinor", currency, status, issued_at AS "issuedAt"';

export class PostgresSaasStore implements SaasStore {
  private pool: Pool;
  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 5 });
    // An idle connection dropped by the database would otherwise crash the process.
    this.pool.on('error', () => console.error(JSON.stringify({ event: 'database_connection_error' })));
  }
  async revokeSession(tokenHash: string, expiresAt: number) {
    await this.pool.query('DELETE FROM revoked_sessions WHERE expires_at < NOW()');
    await this.pool.query('INSERT INTO revoked_sessions (token_hash, expires_at) VALUES ($1, $2) ON CONFLICT (token_hash) DO NOTHING', [tokenHash, new Date(expiresAt)]);
  }
  async isSessionRevoked(tokenHash: string) {
    const { rowCount } = await this.pool.query('SELECT 1 FROM revoked_sessions WHERE token_hash = $1', [tokenHash]);
    return (rowCount ?? 0) > 0;
  }
  async createUser(input: { email: string; name: string; passwordHash: string; role?: 'user' | 'admin'; plan?: 'free' | 'pro' | 'business' }) {
    const id = randomUUID();
    const { rows } = await this.pool.query(
      'INSERT INTO users (id, email, name, password_hash, role, plan) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, email, name, password_hash AS "passwordHash", role, plan, created_at AS "createdAt"',
      [id, input.email.toLowerCase(), input.name, input.passwordHash, input.role ?? 'user', input.plan ?? 'free']
    );
    return rows[0];
  }
  async findUserByEmail(email: string) {
    const { rows } = await this.pool.query(
      'SELECT id, email, name, password_hash AS "passwordHash", role, plan, created_at AS "createdAt" FROM users WHERE email = $1 LIMIT 1',
      [email.toLowerCase()]
    );
    return rows[0] ?? null;
  }
  async findUserById(id: string) {
    const { rows } = await this.pool.query(
      'SELECT id, email, name, password_hash AS "passwordHash", role, plan, created_at AS "createdAt" FROM users WHERE id = $1 LIMIT 1',
      [id]
    );
    return rows[0] ?? null;
  }
  async listUsers() {
    const { rows } = await this.pool.query('SELECT id, email, name, role, plan, created_at AS "createdAt" FROM users ORDER BY created_at DESC LIMIT 200');
    return rows;
  }
  async updateUser(id: string, patch: Partial<Pick<UserRecord, 'role' | 'plan'>>) {
    const current = await this.findUserById(id);
    if (!current) return null;
    const { rows } = await this.pool.query(
      'UPDATE users SET role = $2, plan = $3 WHERE id = $1 RETURNING id, email, name, password_hash AS "passwordHash", role, plan, created_at AS "createdAt"',
      [id, patch.role ?? current.role, patch.plan ?? current.plan]
    );
    return rows[0] ?? null;
  }
  async activatePaidPlan(input: PaymentActivation): Promise<ActivationResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Locking the user serialises a webhook and a browser return for the same payment.
      const user = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [input.userId]);
      if (!user.rowCount) {
        await client.query('ROLLBACK');
        return { outcome: 'unknown_user' };
      }
      const active = await client.query(`SELECT ${SUB_COLUMNS} FROM subscriptions WHERE user_id = $1 AND status = 'active' ORDER BY created_at DESC LIMIT 1`, [input.userId]);
      const previous: SubscriptionRecord | null = active.rows[0] ?? null;
      const seen = await client.query(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE provider = $1 AND provider_payment_id = $2 LIMIT 1`, [input.provider, input.paymentId]);
      if (seen.rows[0]) {
        await client.query('ROLLBACK');
        if (seen.rows[0].userId !== input.userId) return { outcome: 'payment_belongs_to_other_user' };
        return { outcome: 'duplicate', subscription: previous, invoice: seen.rows[0] };
      }
      await client.query("UPDATE subscriptions SET status = 'canceled' WHERE user_id = $1 AND status = 'active'", [input.userId]);
      const sub = await client.query(
        `INSERT INTO subscriptions (id, user_id, plan, provider, provider_sub_id, status, amount_minor, currency, current_period_end, cancel_at_period_end) VALUES ($1,$2,$3,$4,$5,'active',$6,$7,$8,$9) RETURNING ${SUB_COLUMNS}`,
        [`sub_${randomUUID().slice(0, 12)}`, input.userId, input.plan, input.provider, input.providerSubId ?? input.paymentId, input.amountMinor, input.currency, periodEndFrom(Date.now(), input.days, previous, input), !input.renews]
      );
      await client.query('UPDATE users SET plan = $2 WHERE id = $1', [input.userId, input.plan]);
      const invoice = await client.query(
        `INSERT INTO invoices (id, user_id, subscription_id, plan, provider, provider_payment_id, amount_minor, currency, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'paid') RETURNING ${INVOICE_COLUMNS}`,
        [newInvoiceId(), input.userId, sub.rows[0].id, input.plan, input.provider, input.paymentId, input.amountMinor, input.currency]
      );
      await client.query('COMMIT');
      return { outcome: 'activated', subscription: sub.rows[0], invoice: invoice.rows[0] };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  async getActiveSubscription(userId: string) {
    const { rows } = await this.pool.query(
      'SELECT id, user_id AS "userId", plan, provider, provider_sub_id AS "providerSubId", status, amount_minor AS "amountMinor", currency, current_period_end AS "currentPeriodEnd", cancel_at_period_end AS "cancelAtPeriodEnd", created_at AS "createdAt" FROM subscriptions WHERE user_id = $1 AND status = \'active\' LIMIT 1',
      [userId]
    );
    return rows[0] ?? null;
  }
  async listSubscriptions() {
    const { rows } = await this.pool.query('SELECT id, user_id AS "userId", plan, provider, provider_sub_id AS "providerSubId", status, amount_minor AS "amountMinor", currency, current_period_end AS "currentPeriodEnd", cancel_at_period_end AS "cancelAtPeriodEnd", created_at AS "createdAt" FROM subscriptions ORDER BY created_at DESC LIMIT 200');
    return rows;
  }
  async cancelSubscription(userId: string) {
    const { rows } = await this.pool.query(
      "UPDATE subscriptions SET status = 'canceled', cancel_at_period_end = TRUE WHERE user_id = $1 AND status = 'active' RETURNING id, user_id AS \"userId\", plan, provider, provider_sub_id AS \"providerSubId\", status, amount_minor AS \"amountMinor\", currency, current_period_end AS \"currentPeriodEnd\", cancel_at_period_end AS \"cancelAtPeriodEnd\", created_at AS \"createdAt\"",
      [userId]
    );
    if (rows[0]) await this.pool.query("UPDATE users SET plan = 'free' WHERE id = $1", [userId]);
    return rows[0] ?? null;
  }
  async scheduleCancellation(userId: string) {
    const { rows } = await this.pool.query(`UPDATE subscriptions SET cancel_at_period_end = TRUE WHERE user_id = $1 AND status = 'active' RETURNING ${SUB_COLUMNS}`, [userId]);
    return rows[0] ?? null;
  }
  async endProviderSubscription(provider: SubscriptionRecord['provider'], providerSubId: string) {
    const { rows } = await this.pool.query("SELECT user_id AS \"userId\" FROM subscriptions WHERE provider = $1 AND provider_sub_id = $2 AND status = 'active' LIMIT 1", [provider, providerSubId]);
    return rows[0] ? Boolean(await this.cancelSubscription(rows[0].userId)) : false;
  }
  async totals() {
    const { rows } = await this.pool.query(`SELECT
      (SELECT COUNT(*)::int FROM users) AS "totalUsers",
      (SELECT COUNT(*)::int FROM users WHERE plan = 'pro') AS "proUsers",
      (SELECT COUNT(*)::int FROM users WHERE plan = 'business') AS "businessUsers",
      (SELECT COUNT(*)::int FROM subscriptions WHERE status = 'active') AS "activeSubscriptions",
      (SELECT COUNT(*)::int FROM invoices) AS "totalInvoices",
      (SELECT COUNT(*)::int FROM invoices WHERE provider = 'sandbox') AS "sandboxInvoices",
      (SELECT COALESCE(SUM(amount_minor), 0)::float8 FROM invoices WHERE status = 'paid' AND provider <> 'sandbox' AND currency = 'INR') AS "revenueInrMinor",
      (SELECT COALESCE(SUM(amount_minor), 0)::float8 FROM invoices WHERE status = 'paid' AND provider <> 'sandbox' AND currency = 'USD') AS "revenueUsdMinor"`);
    return rows[0];
  }
  async listInvoices(userId?: string) {
    const q = userId
      ? 'SELECT id, user_id AS "userId", subscription_id AS "subscriptionId", plan, provider, provider_payment_id AS "providerPaymentId", amount_minor AS "amountMinor", currency, status, issued_at AS "issuedAt" FROM invoices WHERE user_id = $1 ORDER BY issued_at DESC LIMIT 100'
      : 'SELECT id, user_id AS "userId", subscription_id AS "subscriptionId", plan, provider, provider_payment_id AS "providerPaymentId", amount_minor AS "amountMinor", currency, status, issued_at AS "issuedAt" FROM invoices ORDER BY issued_at DESC LIMIT 100';
    const { rows } = await this.pool.query(q, userId ? [userId] : []);
    return rows;
  }
  async createApiKey(input: Omit<ApiKeyRecord, 'id' | 'createdAt'>) {
    const id = randomUUID();
    const { rows } = await this.pool.query(
      'INSERT INTO api_keys (id, user_id, label, key_prefix, key_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id, user_id AS "userId", label, key_prefix AS "keyPrefix", key_hash AS "keyHash", created_at AS "createdAt", revoked_at AS "revokedAt"',
      [id, input.userId, input.label, input.keyPrefix, input.keyHash]
    );
    return rows[0];
  }
  async listApiKeys(userId: string) {
    const { rows } = await this.pool.query('SELECT id, user_id AS "userId", label, key_prefix AS "keyPrefix", created_at AS "createdAt", revoked_at AS "revokedAt" FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    return rows;
  }
  async revokeApiKey(userId: string, id: string) {
    const { rowCount } = await this.pool.query('UPDATE api_keys SET revoked_at = NOW() WHERE id = $1 AND user_id = $2', [id, userId]);
    return (rowCount ?? 0) > 0;
  }
  async listFlags() {
    // The migration creates no rows, so defaults apply until an admin changes a flag.
    const { rows } = await this.pool.query<FeatureFlag>('SELECT key, enabled, description FROM feature_flags ORDER BY key');
    const saved = new Map(rows.map(f => [f.key, f]));
    return DEFAULT_FLAGS.map(d => {
      const row = saved.get(d.key);
      return row ? { ...row, description: row.description || d.description } : d;
    });
  }
  async setFlag(key: string, enabled: boolean, description = '') {
    const { rows } = await this.pool.query(
      'INSERT INTO feature_flags (key, enabled, description) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET enabled = $2, description = COALESCE(NULLIF($3, \'\'), feature_flags.description), updated_at = NOW() RETURNING key, enabled, description',
      [key, enabled, description]
    );
    return rows[0];
  }
  async listAds(activeOnly = false) {
    const { rows } = await this.pool.query(`SELECT id, slot, title, body, cta_label AS "ctaLabel", cta_url AS "ctaUrl", active FROM ad_placements ${activeOnly ? 'WHERE active = TRUE' : ''} ORDER BY created_at DESC`);
    return rows;
  }
  async createAd(ad: Omit<AdPlacement, 'id'>) {
    const id = randomUUID();
    const { rows } = await this.pool.query(
      'INSERT INTO ad_placements (id, slot, title, body, cta_label, cta_url, active) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, slot, title, body, cta_label AS "ctaLabel", cta_url AS "ctaUrl", active',
      [id, ad.slot, ad.title, ad.body, ad.ctaLabel, ad.ctaUrl, ad.active]
    );
    return rows[0];
  }
  async deleteAd(id: string) {
    const { rowCount } = await this.pool.query('DELETE FROM ad_placements WHERE id = $1', [id]);
    return (rowCount ?? 0) > 0;
  }
  async listToolControls() {
    const { rows } = await this.pool.query('SELECT tool_id AS "toolId", enabled, reason FROM tool_controls');
    return rows;
  }
  async setToolControl(toolId: string, enabled: boolean, reason = '') {
    const { rows } = await this.pool.query(
      'INSERT INTO tool_controls (tool_id, enabled, reason) VALUES ($1,$2,$3) ON CONFLICT (tool_id) DO UPDATE SET enabled = $2, reason = $3, updated_at = NOW() RETURNING tool_id AS "toolId", enabled, reason',
      [toolId, enabled, reason]
    );
    return rows[0];
  }
  async recordToolRun(toolId: string, category: string) {
    await this.pool.query(
      'INSERT INTO tool_telemetry (tool_id, category, runs, last_run_at) VALUES ($1,$2,1,NOW()) ON CONFLICT (tool_id) DO UPDATE SET runs = tool_telemetry.runs + 1, last_run_at = NOW()',
      [toolId, category]
    );
  }
  async listTopTools(limit = 20) {
    const { rows } = await this.pool.query('SELECT tool_id AS "toolId", category, runs::int, last_run_at AS "lastRunAt" FROM tool_telemetry ORDER BY runs DESC LIMIT $1', [limit]);
    return rows;
  }
  async createFeedback(fb: Omit<FeedbackRow, 'id' | 'status' | 'createdAt'>) {
    const id = randomUUID();
    const { rows } = await this.pool.query(
      'INSERT INTO feedback (id, tool_id, rating, message, contact_email) VALUES ($1,$2,$3,$4,$5) RETURNING id, tool_id AS "toolId", rating, message, contact_email AS "contactEmail", status, created_at AS "createdAt"',
      [id, fb.toolId ?? null, fb.rating ?? null, fb.message, fb.contactEmail ?? null]
    );
    return rows[0];
  }
  async listFeedback() {
    const { rows } = await this.pool.query('SELECT id, tool_id AS "toolId", rating, message, contact_email AS "contactEmail", status, created_at AS "createdAt" FROM feedback ORDER BY created_at DESC LIMIT 100');
    return rows;
  }
  async resolveFeedback(id: string) {
    const { rows } = await this.pool.query(
      "UPDATE feedback SET status = 'resolved' WHERE id = $1 RETURNING id, tool_id AS \"toolId\", rating, message, contact_email AS \"contactEmail\", status, created_at AS \"createdAt\"",
      [id]
    );
    return rows[0] ?? null;
  }
  async recordErrorLog(route: string, message: string) {
    await this.pool.query('INSERT INTO error_logs (id, route, message) VALUES ($1,$2,$3)', [randomUUID(), route, message.slice(0, 300)]);
  }
  async listErrorLogs() {
    const { rows } = await this.pool.query('SELECT id, route, message, created_at AS "createdAt" FROM error_logs ORDER BY created_at DESC LIMIT 100');
    return rows;
  }
}

export async function seedBootstrapAdmin(store: SaasStore, config: SaasConfig) {
  if (!config.adminEmail || !config.adminPassword) return;
  const existing = await store.findUserByEmail(config.adminEmail);
  if (!existing) {
    await store.createUser({
      email: config.adminEmail,
      name: 'Platform Admin',
      passwordHash: hashPassword(config.adminPassword),
      role: 'admin',
      plan: 'business',
    });
  }
}
