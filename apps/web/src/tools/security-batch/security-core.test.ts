import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { cleanUrl, decryptText, encryptText, inspectJwt, MAX_FILE_BYTES, verifyFileChecksum } from './security-core';
import fixture from './fixtures/paperclip-v1-known-answer.json';
import inventory from './tools.json';

const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const ABC_SHA384 = 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7';
const ABC_SHA512 = 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f';
const ABC_FILE = new File([new Uint8Array(readFileSync(new URL('./fixtures/checksum-example.txt', import.meta.url)))], 'example.txt');
const KNOWN_TOKEN = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJzYW1wbGUiLCJpYXQiOjE3MDAwMDAwMDB9.';

describe('local security tools', () => {
  it('has five distinct tools matched to observed route slugs', () => {
    expect(inventory.map(t => t.id)).toEqual(['file-hash', 'encrypt-text', 'decrypt-text', 'jwt-decoder', 'url-cleaner']);
    expect(inventory.every(t => t.reference === `/tools/${t.id}/`)).toBe(true);
  });
  it('verifies known SHA-256, SHA-384 and SHA-512 digests of the same bytes', async () => {
    await expect(verifyFileChecksum(ABC_FILE, 'SHA-256', ABC_SHA256.toUpperCase())).resolves.toEqual({ algorithm: 'SHA-256', matches: true, actual: ABC_SHA256 });
    await expect(verifyFileChecksum(ABC_FILE, 'SHA-384', ABC_SHA384)).resolves.toMatchObject({ matches: true, actual: ABC_SHA384 });
    await expect(verifyFileChecksum(ABC_FILE, 'SHA-512', ABC_SHA512)).resolves.toMatchObject({ matches: true, actual: ABC_SHA512 });
    await expect(verifyFileChecksum(ABC_FILE, 'SHA-256', '0'.repeat(64))).resolves.toMatchObject({ matches: false, actual: ABC_SHA256 });
  });
  it('calculates a checksum when nothing is given to compare, and accepts a SHA256SUMS line', async () => {
    await expect(verifyFileChecksum(ABC_FILE, 'SHA-256', '  ')).resolves.toMatchObject({ matches: null, actual: ABC_SHA256 });
    await expect(verifyFileChecksum(ABC_FILE, 'SHA-256', `${ABC_SHA256} *my file.txt`)).resolves.toMatchObject({ matches: true });
  });
  it('reads a token copied with its Bearer prefix and removes current click identifiers', () => {
    expect(inspectJwt(`Bearer ${KNOWN_TOKEN}`).algorithm).toBe('none');
    expect(cleanUrl('https://example.com/?a=1&igsh=x&_gl=y&gad_source=1&mkt_tok=z')).toMatchObject({ output: 'https://example.com/?a=1', removed: 4 });
  });
  it('rejects malformed and oversized file checks before reading the file', async () => {
    const arrayBuffer = vi.fn(() => Promise.resolve(new ArrayBuffer(0)));
    await expect(verifyFileChecksum({ size: 1, arrayBuffer }, 'SHA-256', 'abc')).rejects.toThrow('64-character');
    await expect(verifyFileChecksum({ size: MAX_FILE_BYTES + 1, arrayBuffer }, 'SHA-256', ABC_SHA256)).rejects.toThrow('50 MiB');
    expect(arrayBuffer).not.toHaveBeenCalled();
  });
  it('decrypts the independent Node crypto known answer, preserving BOM and CRLF', async () => {
    await expect(decryptText(fixture.envelope, fixture.passphrase)).resolves.toBe(fixture.plaintext);
  });
  it('encrypts text with fresh randomness, and decrypts both outputs exactly', async () => {
    const source = '\uFEFFExample: 😺\r\n';
    const key = 'local test passphrase only';
    const a = await encryptText(source, key);
    const b = await encryptText(source, key);
    expect(a).toMatch(/^paperclip-v1\.[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    await expect(decryptText(a, key)).resolves.toBe(source);
    await expect(decryptText(b, key)).resolves.toBe(source);
  });
  it('rejects bad passphrases, tampered input, unsupported versions and oversize plaintext', async () => {
    await expect(decryptText(fixture.envelope, 'incorrect dummy password')).rejects.toThrow('Could not decrypt');
    const mut = fixture.envelope[40] === 'J' ? 'K' : 'J';
    await expect(decryptText(fixture.envelope.slice(0, 40) + mut + fixture.envelope.slice(41), fixture.passphrase)).rejects.toThrow('Could not decrypt');
    await expect(decryptText('paperclip-v2.Zg', fixture.passphrase)).rejects.toThrow('Paperclip v1');
    await expect(encryptText('😺'.repeat(65_537), fixture.passphrase)).rejects.toThrow('256 KiB');
  });
  it('decodes a public unsigned example without making any trust judgment', () => {
    const decoded = inspectJwt(KNOWN_TOKEN);
    expect(decoded.signaturePresent).toBe(false);
    expect(decoded.algorithm).toBe('none');
    expect(JSON.parse(decoded.claims)).toEqual({ sub: 'sample', iat: 1700000000 });
    expect(decoded.dates).toEqual([{ name: 'iat', iso: '2023-11-14T22:13:20.000Z' }]);
    expect('verified' in decoded).toBe(false);
  });
  it('rejects malformed, non-object and unreadable encrypted compact tokens', () => {
    expect(() => inspectJwt('one.two.three.four.five')).toThrow('encrypted compact token');
    expect(() => inspectJwt('e30..')).toThrow('header and payload');
    expect(() => inspectJwt('W10.e30.')).toThrow('header must be');
    expect(() => inspectJwt('e30.e31.')).toThrow('claims must be');
    expect(() => inspectJwt('e30.e30.bad!')).toThrow('signature segment');
    expect(() => inspectJwt('a'.repeat(16_385))).toThrow('16 KiB');
  });
  it('removes only recognized tracking parameters, keeping order, encodings and fragments', () => {
    expect(cleanUrl('https://Example.com/a%2fb?keep=x%20y&UTM_Source=campaign&keep=two&fbc%6Cid=1#note')).toEqual({
      output: 'https://Example.com/a%2fb?keep=x%20y&keep=two#note', removed: 2, protected: false,
    });
    expect(cleanUrl('https://example.com/?gclid=abc#item')).toMatchObject({ output: 'https://example.com/#item', removed: 1 });
  });
  it('does not change or output recognized signed URLs and rejects embedded credentials', () => {
    expect(cleanUrl('https://example.com/?x-amz-signature=sample&gclid=abc')).toEqual({ output: null, removed: 0, protected: true });
    expect(() => cleanUrl('https://sample@example.com/')).toThrow('login credentials');
    expect(() => cleanUrl('javascript:alert(1)')).toThrow('HTTP or HTTPS');
    expect(() => cleanUrl('https://example.com/\nother')).toThrow('complete HTTP or HTTPS');
  });
});
