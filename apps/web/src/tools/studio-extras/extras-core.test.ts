import { describe, expect, it } from 'vitest'
import {
  buildUtmUrl, computeHmac, decodeBase32, passphraseBits, xLength, formatHashtags, formatSocialCaption,
  generatePassphrase, generatePins, generateSecretKey, generateTotp, redactText, splitIntoThread
} from './extras-core'

describe('studio-extras core utilities', () => {
  it('generates passphrases, secret keys, and PINs', () => {
    expect(generatePassphrase(4, '-', true, false).split('-')).toHaveLength(4)
    expect(generateSecretKey(16, 'hex')).toMatch(/^[0-9a-f]{32}$/)
    expect(generatePins(6, 3, true)).toHaveLength(3)
  })

  it('computes RFC 6238 TOTP and HMAC-SHA256', async () => {
    const totp = await generateTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000, 30, 8)
    expect(totp.code).toBe('94287082')
    const hmac = await computeHmac('hello', 'secret', 'SHA-256')
    expect(hmac).toBe('88aab3ede8d3adf94d26ab90d3bafd4a2083070c3bcce9c014ee04a443847c0b')
  })

  it('redacts PII and formats social posts & UTM links', () => {
    const red = redactText('Mail a@b.com from 10.0.0.1', { emails: true, phones: false, ssn: false, cards: false, ips: true, custom: '', replacement: '' })
    expect(red.count).toBe(2)
    expect(red.output).toContain('[EMAIL]')
    expect(red.output).toContain('[IP]')
    expect(splitIntoThread('word '.repeat(40), 100, true).length).toBeGreaterThan(1)
    expect(formatHashtags('dev, #Dev, privacy', 'lower')).toBe('#dev #privacy')
    expect(formatSocialCaption('Line 1\n\nLine 2')).toContain('\u2800')
    expect(buildUtmUrl('https://example.com', { utm_source: 'x' })).toBe('https://example.com/?utm_source=x')
  })
})

describe('studio-extras edge cases', () => {
  const all = { emails: true, phones: true, ssn: true, cards: true, ips: true, custom: '', replacement: '' }
  it('refuses a mistyped Base32 secret instead of silently dropping characters', async () => {
    expect(() => decodeBase32('JBSWY3DP1HPK3PXP')).toThrow('not a Base32')
    expect([...decodeBase32('jbsw y3dp-ehpk 3pxp==')]).toEqual([...decodeBase32('JBSWY3DPEHPK3PXP')])
    await expect(computeHmac('x', '', 'SHA-256')).rejects.toThrow('secret key')
  })
  it('redacts international phones and IPv6 but leaves lookalikes', () => {
    expect(redactText('+44 20 7946 0958 and (415) 555-0199', all).output).toBe('[PHONE] and [PHONE]')
    expect(redactText('2001:db8::1 at 10:30:45, build 999.1.1.1', all).output).toBe('[IP] at 10:30:45, build 999.1.1.1')
    expect(redactText('4111 1111 1111 1111 / 378282246310005', all).output).toBe('[CARD] / [CARD]')
    expect(redactText('4111 1111 1111 1112', { ...all, phones: false }).count).toBe(0)
  })
  it('never matches a custom term inside a replacement tag', () => {
    expect(redactText('Email a@b.com', { ...all, custom: 'email' })).toEqual({ output: '[REDACTED] [EMAIL]', count: 2 })
  })
  it('keeps every numbered post within the limit, including long words', () => {
    const text = 'lorem ipsum dolor '.repeat(400) + 'x'.repeat(300)
    const posts = splitIntoThread(text, 60)
    expect(posts.length).toBeGreaterThan(100)
    expect(Math.max(...posts.map(p => p.length))).toBeLessThanOrEqual(60)
    expect(posts.map(p => p.replace(/ \(\d+\/\d+\)$/, '')).join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''))
    expect(splitIntoThread('One.\n\nTwo.', 280)).toEqual(['One.\n\nTwo.'])
  })
  it('keeps accents and scripts in hashtags and joins phrases', () => {
    expect(formatHashtags('café, privacy first, 写真, 2024')).toBe('#Café #PrivacyFirst #写真')
    expect(formatHashtags('web dev web')).toBe('#Web #Dev')
  })
  it('counts posts by X rules', () => {
    expect(xLength('hi https://example.com/a/very/long/path/indeed')).toBe(26)
    expect(xLength('👩‍💻')).toBe(2); expect(xLength('写真')).toBe(4); expect(xLength('café')).toBe(4)
  })
  it('accepts only web addresses for campaign links and reports entropy', () => {
    expect(() => buildUtmUrl('javascript:alert(1)', {})).toThrow()
    expect(buildUtmUrl('https://a.co/x?y=1#z', { utm_source: 'a b' })).toBe('https://a.co/x?y=1&utm_source=a+b#z')
    expect(passphraseBits(6, false)).toBe(62)
  })
})
