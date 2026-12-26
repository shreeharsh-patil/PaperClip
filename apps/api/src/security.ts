import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hex] = stored.split(':');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const decoyHash = hashPassword(randomBytes(16).toString('hex'));

/** Same cost as a real check, so response time does not reveal whether an email is registered. */
export function rejectUnknownUser(password: string): false {
  verifyPassword(password, decoyHash);
  return false;
}

export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}

export const hashSessionToken = hashApiKey;

export type SessionClaims = {
  uid: string;
  role: 'user' | 'admin';
  exp: number;
};

export function signSessionToken(claims: SessionClaims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionClaims;
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function matchesHmac(payload: string, signature: string, secret: string): boolean {
  const a = Buffer.from(createHmac('sha256', secret).update(payload).digest('hex'), 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Signature that Razorpay appends to a Payment Link callback URL. */
export function verifyRazorpayLinkSignature(
  link: { linkId: string; referenceId: string; status: string; paymentId: string },
  signature: string,
  secret: string,
): boolean {
  return matchesHmac(`${link.linkId}|${link.referenceId}|${link.status}|${link.paymentId}`, signature, secret);
}

type SandboxOrder = { orderId: string; paymentId: string; userId: string; plan: string };
const sandboxPayload = (o: SandboxOrder) => `paperclip-sandbox|${o.orderId}|${o.paymentId}|${o.userId}|${o.plan}`;

/** Bound to the user and plan, so a Pro test order cannot be redeemed as Business or by someone else. */
export function signSandboxOrder(order: SandboxOrder, secret: string): string {
  return createHmac('sha256', secret).update(sandboxPayload(order)).digest('hex');
}

export function verifySandboxOrder(order: SandboxOrder, signature: string, secret: string): boolean {
  return matchesHmac(sandboxPayload(order), signature, secret);
}

export function verifyRazorpayWebhookSignature(rawBody: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyStripeWebhookSignature(
  rawBody: Buffer,
  header: string,
  secret: string,
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  const items = new Map<string, string[]>();
  for (const part of header.split(',')) {
    const [k, v] = part.trim().split('=');
    if (!k || !v) continue;
    items.set(k, [...(items.get(k) ?? []), v]);
  }
  const timestamp = Number(items.get('t')?.[0]);
  const signatures = items.get('v1') ?? [];
  if (!Number.isFinite(timestamp) || !signatures.length) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody.toString('utf8')}`).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return signatures.some(sig => {
    const sigBuf = Buffer.from(sig, 'utf8');
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
  });
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const k = pair.slice(0, eq).trim();
    const v = pair.slice(eq + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}
