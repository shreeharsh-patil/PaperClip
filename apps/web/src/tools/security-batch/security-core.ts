import { formatJson, parseJson } from '../data/data-core';
import type { JsonValue } from '../data/data-core';

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_PLAINTEXT_BYTES = 256 * 1024;
export const MAX_TOKEN_CHARACTERS = 16 * 1024;
export const MAX_URL_CHARACTERS = 16 * 1024;
export const MAX_PASSPHRASE_CHARACTERS = 1024;
const encoder = new TextEncoder();
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const ITERATIONS = 600_000;
const PREFIX = 'paperclip-v1.';
const AAD = encoder.encode('Paperclip text v1;PBKDF2-SHA-256:600000;AES-256-GCM');
const MAX_BODY = MAX_PLAINTEXT_BYTES + SALT_BYTES + IV_BYTES + TAG_BYTES;
export const MAX_ENVELOPE_CHARACTERS = PREFIX.length + Math.ceil(MAX_BODY * 4 / 3);

function webCrypto() {
  const crypto = globalThis.crypto;
  if (!crypto?.subtle || !crypto.getRandomValues) throw new Error('Web Crypto is unavailable. Open Paperclip via HTTPS or localhost.');
  return crypto;
}
function utf8(bytes: Uint8Array<ArrayBuffer>): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}
function toBase64Url(bytes: Uint8Array<ArrayBuffer>): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function fromBase64Url(segment: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(segment) || segment.length % 4 === 1) throw new Error('Invalid base64url data.');
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (toBase64Url(bytes) !== segment) throw new Error('Non-canonical base64url data.');
  return bytes;
}
function secretBytes(passphrase: string) {
  if (!passphrase || passphrase.length > MAX_PASSPHRASE_CHARACTERS) throw new Error('Enter a passphrase of at most 1,024 characters.');
  const bytes = encoder.encode(passphrase);
  if (bytes.length > 4096) throw new Error('The passphrase exceeds the 4 KiB UTF-8 limit.');
  return bytes;
}
async function textKey(passphrase: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  const subtle = webCrypto().subtle;
  try {
    const material = await subtle.importKey('raw', passphrase, 'PBKDF2', false, ['deriveKey']);
    return await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt },
      material, { name: 'AES-GCM', length: 256 }, false, [usage]);
  } finally {
    passphrase.fill(0);
  }
}

export async function encryptText(plaintext: string, passphrase: string): Promise<string> {
  if (!plaintext) throw new Error('Enter text to encrypt.');
  if (plaintext.length > MAX_PLAINTEXT_BYTES) throw new Error('Plaintext exceeds 256 KiB of UTF-8 text.');
  const input = encoder.encode(plaintext);
  try {
    if (input.length > MAX_PLAINTEXT_BYTES) throw new Error('Plaintext exceeds 256 KiB of UTF-8 text.');
    const crypto = webCrypto();
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const key = await textKey(secretBytes(passphrase), salt, 'encrypt');
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD, tagLength: 128 }, key, input));
    const packed = new Uint8Array(salt.length + iv.length + sealed.length);
    packed.set(salt);
    packed.set(iv, salt.length);
    packed.set(sealed, salt.length + iv.length);
    return PREFIX + toBase64Url(packed);
  } finally {
    input.fill(0);
  }
}

export async function decryptText(envelope: string, passphrase: string): Promise<string> {
  if (envelope.length > MAX_ENVELOPE_CHARACTERS + 16) throw new Error('The encrypted message is too large.');
  const source = envelope.trim();
  if (!source.startsWith(PREFIX)) throw new Error('Expected a Paperclip v1 encrypted message.');
  let packed: Uint8Array<ArrayBuffer>;
  try { packed = fromBase64Url(source.slice(PREFIX.length)); }
  catch { throw new Error('The encrypted message is not in a valid Paperclip v1 format.'); }
  const offset = SALT_BYTES + IV_BYTES;
  if (packed.length < offset + TAG_BYTES || packed.length > MAX_BODY) throw new Error('The encrypted message has an invalid length.');
  const salt = packed.slice(0, SALT_BYTES);
  const iv = packed.slice(SALT_BYTES, offset);
  const crypto = webCrypto();
  const key = await textKey(secretBytes(passphrase), salt, 'decrypt');
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: AAD, tagLength: 128 },
      key, packed.slice(offset)));
    return utf8(bytes);
  } catch {
    throw new Error('Could not decrypt. Check the passphrase and make sure the encrypted message is intact.');
  } finally {
    bytes?.fill(0);
  }
}

export const checksumAlgorithms = ['SHA-256', 'SHA-384', 'SHA-512'] as const;
export type ChecksumAlgorithm = (typeof checksumAlgorithms)[number];
const checksumLength: Record<ChecksumAlgorithm, number> = { 'SHA-256': 64, 'SHA-384': 96, 'SHA-512': 128 };

export async function verifyFileChecksum(file: Pick<File, 'size' | 'arrayBuffer'>, algorithm: ChecksumAlgorithm, expected: string) {
  const expectedLength = checksumLength[algorithm];
  if (!expectedLength) throw new Error('Choose a supported SHA algorithm.');
  // Accept a line copied from a SHA256SUMS file, which has the filename after the digest.
  const normalized = expected.trim().toLowerCase().replace(/^([a-f0-9]+)\s+\*?\S.*$/, '$1');
  if (normalized && (normalized.length !== expectedLength || !/^[a-f0-9]+$/.test(normalized))) {
    throw new Error(`Enter the expected ${expectedLength}-character hexadecimal ${algorithm} checksum.`);
  }
  if (file.size > MAX_FILE_BYTES) throw new Error('This file exceeds the 50 MiB local verification limit.');
  const subtle = webCrypto().subtle;
  const input = await file.arrayBuffer();
  if (input.byteLength > MAX_FILE_BYTES) throw new Error('This file exceeds the 50 MiB local verification limit.');
  const bytes = new Uint8Array(await subtle.digest(algorithm, input));
  const actual = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return { matches: normalized ? actual === normalized : null, actual, algorithm };
}

function objectPart(segment: string, label: string): Extract<JsonValue, { kind: 'object' }> {
  try {
    const value = parseJson(utf8(fromBase64Url(segment)));
    if (value.kind !== 'object') throw new Error('Not an object.');
    return value;
  } catch {
    throw new Error(`The token ${label} must be a UTF-8 JSON object encoded as base64url.`);
  }
}
export function inspectJwt(token: string) {
  if (token.length > MAX_TOKEN_CHARACTERS) throw new Error('This token exceeds the 16 KiB limit.');
  const parts = token.trim().replace(/^Bearer\s+/i, '').split('.');
  if (parts.length === 5) throw new Error('This is an encrypted compact token (JWE), not a readable JWT.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) throw new Error('Expected a three-part compact JWT with a header and payload.');
  const [header, claims, signature] = parts;
  if (!/^[A-Za-z0-9_-]*$/.test(signature) || signature.length % 4 === 1) throw new Error('The signature segment is not valid base64url text.');
  const parsedHeader = objectPart(header, 'header');
  const parsedClaims = objectPart(claims, 'claims');
  const algorithmValue = parsedHeader.entries.find(([key]) => key === 'alg')?.[1];
  const algorithm = algorithmValue?.kind === 'string' ? algorithmValue.value.slice(0, 120) : undefined;
  const dates = ['iat', 'nbf', 'exp'].flatMap(key => {
    const value = parsedClaims.entries.find(([name]) => name === key)?.[1];
    if (value?.kind !== 'number') return [];
    const date = new Date(Number(value.value) * 1000);
    return Number.isFinite(date.valueOf()) ? [{ name: key, iso: date.toISOString() }] : [];
  });
  return {
    header: formatJson(parsedHeader),
    claims: formatJson(parsedClaims),
    signaturePresent: signature.length > 0,
    algorithm,
    dates,
  };
}

const exactTracking = new Set(['fbclid', 'gclid', 'gbraid', 'wbraid', 'dclid', 'msclkid', 'igshid', 'ttclid', 'twclid', 'srsltid', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'vero_id', 'yclid', 'igsh', '_gl', 'gad_source', 'gad_campaignid', 'li_fat_id', 'mkt_tok']);
const signed = new Set(['sig', 'signature', 'token', 'access_token', 'x-amz-signature', 'x-goog-signature', 'hmac', 'policy', 'key-pair-id', 'x-ms-signature']);
export function cleanUrl(input: string) {
  if (input.length > MAX_URL_CHARACTERS) throw new Error('The URL exceeds the 16 KiB limit.');
  const source = input.trim();
  if (!/^https?:\/\//i.test(source) || /[\u0000-\u0020\u007f]/u.test(source)) throw new Error('Enter one complete HTTP or HTTPS URL.');
  let url: URL;
  try { url = new URL(source); }
  catch { throw new Error('This is not a valid HTTP or HTTPS URL.'); }
  if (url.username || url.password) throw new Error('URLs that contain login credentials are not accepted.');
  const hashStart = source.indexOf('#');
  const baseWithQuery = hashStart < 0 ? source : source.slice(0, hashStart);
  const hash = hashStart < 0 ? '' : source.slice(hashStart);
  const queryStart = baseWithQuery.indexOf('?');
  if (queryStart < 0) return { output: source, removed: 0, protected: false };
  const parameters = baseWithQuery.slice(queryStart + 1).split('&');
  const entries = parameters.map(raw => ({ raw, name: Array.from(new URLSearchParams(raw).keys())[0]?.toLowerCase() ?? '' }));
  if (entries.some(({ name }) => signed.has(name))) return { output: null, removed: 0, protected: true };
  const kept = entries.filter(({ name }) => !name.startsWith('utm_') && !exactTracking.has(name));
  const removed = entries.length - kept.length;
  if (!removed) return { output: source, removed, protected: false };
  return {
    output: baseWithQuery.slice(0, queryStart) + (kept.some(x => x.raw) ? '?' + kept.map(x => x.raw).join('&') : '') + hash,
    removed,
    protected: false,
  };
}
