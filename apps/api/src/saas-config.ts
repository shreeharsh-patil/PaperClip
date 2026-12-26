import { randomBytes } from 'node:crypto';

export type SaasConfig = {
  production: boolean;
  databaseUrl?: string;
  sessionSecret: string;
  cookieSecure: boolean;
  adminEmail?: string;
  adminPassword?: string;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  publicUrl: string;
  /** Test checkout that activates a plan without charging. Never true on a deployment. */
  sandboxPayments: boolean;
  /** Both a key and a webhook secret are needed, or paid upgrades could be lost. */
  razorpayReady: boolean;
  stripeReady: boolean;
  /** Set when accounts must stay off because the deployment is not safe to run them. */
  accountsDisabledReason?: 'session_secret_missing_or_weak' | 'database_missing';
  /** Configuration problems for the operator. Never contains secret values. */
  warnings: string[];
  pricing: {
    proInr: number;
    businessInr: number;
    proUsd: number;
    businessUsd: number;
  };
};

const fallbackSessionSecret = randomBytes(32).toString('hex');
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Rejects short, repetitive and documented placeholder values: anyone could forge sessions with those. */
export function isStrongSecret(secret: string | undefined): secret is string {
  if (!secret || secret.length < 32) return false;
  if (/replace[-_ ]?with|change[-_ ]?me|your[-_ ]?secret|example/i.test(secret)) return false;
  return new Set(secret).size >= 10;
}

function parseUrl(raw: string): URL | null {
  try { return new URL(raw); } catch { return null; }
}

export function readSaasConfig(env: NodeJS.ProcessEnv = process.env): SaasConfig {
  const warnings: string[] = [];
  const text = (key: string) => env[key]?.trim() || undefined;
  const num = (key: string, def: number) => {
    const n = Number(env[key]);
    return Number.isFinite(n) && Math.round(n) >= 1 ? Math.round(n) : def;
  };

  const publicUrl = (text('PUBLIC_URL') ?? 'http://localhost:5180').replace(/\/+$/, '');
  const parsedPublicUrl = parseUrl(publicUrl);
  const localUrl = Boolean(parsedPublicUrl && LOOPBACK_HOSTS.has(parsedPublicUrl.hostname));
  const localBind = LOOPBACK_HOSTS.has(text('HOST') ?? '127.0.0.1');
  // A forgotten NODE_ENV must not open the free sandbox checkout, so a public
  // URL, a public bind address or a Vercel runtime also count as production.
  const production = env.NODE_ENV === 'production' || Boolean(env.VERCEL) || !localUrl || !localBind;

  const databaseUrl = text('DATABASE_URL');
  const configuredSecret = text('SESSION_SECRET');
  const secretOk = isStrongSecret(configuredSecret);
  if (configuredSecret && !secretOk) {
    warnings.push('SESSION_SECRET is shorter than 32 characters or a known placeholder, so it is ignored.');
  }

  let accountsDisabledReason: SaasConfig['accountsDisabledReason'];
  if (production && !secretOk) accountsDisabledReason = 'session_secret_missing_or_weak';
  else if (production && !databaseUrl) accountsDisabledReason = 'database_missing';
  if (accountsDisabledReason) warnings.push(`Accounts and billing are disabled: ${accountsDisabledReason}.`);

  const razorpayKeyId = text('RAZORPAY_KEY_ID');
  const razorpayKeySecret = text('RAZORPAY_KEY_SECRET');
  const razorpayWebhookSecret = text('RAZORPAY_WEBHOOK_SECRET');
  const stripeSecretKey = text('STRIPE_SECRET_KEY');
  const stripeWebhookSecret = text('STRIPE_WEBHOOK_SECRET');
  // Providers send the buyer back to PUBLIC_URL, so a deployment needs a real one.
  const returnUrlOk = Boolean(parsedPublicUrl) && (!production || parsedPublicUrl!.protocol === 'https:');
  const razorpayReady = Boolean(razorpayKeyId && razorpayKeySecret && razorpayWebhookSecret) && returnUrlOk;
  const stripeReady = Boolean(stripeSecretKey && stripeWebhookSecret) && returnUrlOk;
  if ((razorpayKeyId || razorpayKeySecret) && !razorpayReady) {
    warnings.push('Razorpay checkout is off: set the key ID, key secret and webhook secret, and an HTTPS PUBLIC_URL.');
  }
  if (stripeSecretKey && !stripeReady) {
    warnings.push('Stripe checkout is off: set the secret key and webhook secret, and an HTTPS PUBLIC_URL.');
  }

  let adminPassword = text('ADMIN_PASSWORD');
  if (adminPassword && production && adminPassword.length < 12) {
    warnings.push('ADMIN_PASSWORD needs at least 12 characters in production, so no administrator was created.');
    adminPassword = undefined;
  }

  return {
    production,
    databaseUrl,
    sessionSecret: secretOk ? configuredSecret : fallbackSessionSecret,
    cookieSecure: production,
    adminEmail: text('ADMIN_EMAIL')?.toLowerCase(),
    adminPassword,
    razorpayKeyId,
    razorpayKeySecret,
    razorpayWebhookSecret,
    stripeSecretKey,
    stripeWebhookSecret,
    publicUrl,
    sandboxPayments: !production,
    razorpayReady,
    stripeReady,
    accountsDisabledReason,
    warnings,
    pricing: {
      proInr: num('PRO_PRICE_INR', 199),
      businessInr: num('BUSINESS_PRICE_INR', 799),
      proUsd: num('PRO_PRICE_USD', 5),
      businessUsd: num('BUSINESS_PRICE_USD', 15),
    },
  };
}
