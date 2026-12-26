import { createHmac } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { buildSqlInClause, buildSqlInsert, cleanUtmUrl, convertCase, decodeUrl, describeIpv4, describeIpv6, describeTimestamp, describeUrl, expandIpv6, inspectJwt, ipRangeToCidrs, parseGitHubUrl, REGEX_PATTERNS, signJwtHs256 } from './dev-suite-core'
import { decodeBase32Text, decodeBase64Text, decodeBinary, decodeCodePoints, decodeOctal, encodeBase32, encodeBinary, encodeCodePoints, encodeOctal } from './encodings'
import { formatJsonText, parseJsonLossless, stringifyJsonLossless } from './json-text'
import { parseCurl } from './curl-converter'
import { branchName, buildClamp, commitMessage, generateHttpCode, generateMockJson } from './generators'
import { diffLines } from './diff'
import { runRegex } from './regex-core'
import { readExif } from './exif'

describe('encodings', () => {
  it('matches the RFC 4648 Base32 vectors and rejects damaged input', () => {
    const vectors = [['f', 'MY======'], ['fo', 'MZXQ===='], ['foo', 'MZXW6==='], ['foob', 'MZXW6YQ='], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI======']]
    for (const [text, code] of vectors) { expect(encodeBase32(text)).toBe(code); expect(decodeBase32Text(code)).toBe(text) }
    expect(() => decodeBase32Text('hello_world1')).toThrow(/letters A–Z/)
    expect(decodeBase32Text(encodeBase32('é📎'.repeat(500)))).toBe('é📎'.repeat(500))
  })
  it('decodes Base64 as UTF-8, including URL-safe text without padding', () => {
    const text = 'Grüße 📎 ???>>>'
    expect(decodeBase64Text(Buffer.from(text).toString('base64'))).toBe(text)
    expect(decodeBase64Text(Buffer.from(text).toString('base64url'))).toBe(text)
    expect(() => decodeBase64Text('/w==')).toThrow(/binary/)
    expect(() => decodeBase64Text('abc!')).toThrow(/valid Base64/)
  })
  it('converts binary, octal and code points in both directions', () => {
    for (const text of ['Hi', 'é📎\n']) {
      expect(decodeBinary(encodeBinary(text))).toBe(text)
      expect(decodeOctal(encodeOctal(text))).toBe(text)
      expect(decodeCodePoints(encodeCodePoints(text))).toBe(text)
    }
    expect(decodeBinary('0100100001101001')).toBe('Hi')
    expect(() => decodeBinary('01002')).toThrow()
    expect(() => decodeOctal('777')).toThrow(/octal byte/)
    expect(() => decodeCodePoints('U+D800')).toThrow()
  })
  it('never rounds JSON numbers', () => {
    expect(formatJsonText('{"id":9007199254740993,"a":[],"s":"a, {b}"}', 0)).toBe('{"id":9007199254740993,"a":[],"s":"a, {b}"}')
    expect(formatJsonText('{"a":[1,{"b":2}]}')).toBe(JSON.stringify({ a: [1, { b: 2 }] }, null, 2))
    expect(stringifyJsonLossless(parseJsonLossless('{"id":9007199254740993,"p":1.10}'), 0)).toBe('{"id":9007199254740993,"p":1.10}')
  })
})

describe('JWT', () => {
  it('produces the well-known HS256 token and keeps large claims exact', async () => {
    expect(await signJwtHs256('{"sub":"1234567890","name":"John Doe","iat":1516239022}', 'your-256-bit-secret'))
      .toBe('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c')
    const token = await signJwtHs256('{ "id": 9007199254740993, "n": "Zoë 📎" }', 'clé')
    const [header, payload, signature] = token.split('.')
    expect(Buffer.from(payload, 'base64url').toString()).toBe('{"id":9007199254740993,"n":"Zoë 📎"}')
    expect(signature).toBe(createHmac('sha256', 'clé').update(`${header}.${payload}`).digest('base64url'))
    expect(inspectJwt(`Bearer ${token}`).json).toContain('"n": "Zoë 📎"')
    expect(inspectJwt(token).json).toContain('9007199254740993')
    await expect(signJwtHs256('{}', '')).rejects.toThrow(/secret/)
    await expect(signJwtHs256('[1]', 'x')).rejects.toThrow(/object/)
  })
  it('reports expiry and malformed tokens', () => {
    const token = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"exp":1000}').toString('base64url')}.`
    expect(inspectJwt(token, 2_000_000).notes).toEqual(['Expires: 1970-01-01T00:16:40.000Z (expired)', 'This token is unsigned (alg: none).'])
    expect(() => inspectJwt('a.b')).toThrow(/structure/)
    expect(() => inspectJwt('a.b.c.d.e')).toThrow(/encrypted/)
  })
})

describe('case conversion', () => {
  it('handles acronyms, accents, lists and prose', () => {
    expect(convertCase('XMLHttpRequest', 'kebab-case')).toBe('xml-http-request')
    expect(convertCase('hello, world!', 'camel-case')).toBe('helloWorld')
    expect(convertCase('été-en Île', 'pascal-case')).toBe('ÉtéEnÎle')
    expect(convertCase('first name\nlast name', 'snake-case')).toBe('first_name\nlast_name')
    expect(convertCase("DON'T stop. it's 3 PM, ok? yes", 'sentence-case')).toBe("Don't stop. It's 3 pm, ok? Yes")
    expect(convertCase("don't stop well-known", 'title-case')).toBe("Don't Stop Well-Known")
    expect(convertCase('3 apples', 'sentence-case')).toBe('3 apples')
  })
})

describe('network and URLs', () => {
  it('validates, compresses and summarizes IPv6', () => {
    expect(Object.fromEntries(describeIpv6('2001:DB8:0:0:1:0:0:1/64'))).toMatchObject({ Compressed: '2001:db8::1:0:0:1', Network: '2001:db8::/64', 'Last address': '2001:db8::ffff:ffff:ffff:ffff', Addresses: '18,446,744,073,709,551,616' })
    expect(expandIpv6('::ffff:192.0.2.1')).toBe('0000:0000:0000:0000:0000:ffff:c000:0201')
    expect(Object.fromEntries(describeIpv6('::/0'))['Last address']).toBe('ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')
    // Agree with the URL parser, which normalizes IPv6 hosts the same way.
    for (const ip of ['::', '::1', 'fe80::1:0:0:0', '1:0:0:2:0:0:0:3', '1:2:3:4:5:6:0:8', '1:0:2:0:3:0:4:0']) expect(describeIpv6(ip)[0][1]).toBe(new URL(`http://[${ip}]/`).hostname.slice(1, -1))
    for (const bad of ['zzzz::1', '1::2::3', '12345::', '1:2:3:4:5:6:7:8::', ':1:2:3:4:5:6:7', '', '::1/129']) expect(() => describeIpv6(bad), bad).toThrow()
  })
  it('converts IPv4 both ways and covers ranges reaching the last address', () => {
    expect(describeIpv4('255.255.255.255')).toContain('Decimal: 4294967295')
    expect(describeIpv4('3232235777')).toContain('IPv4: 192.168.1.1')
    expect(describeIpv4('0x7f000001')).toContain('IPv4: 127.0.0.1')
    expect(() => describeIpv4('4294967296')).toThrow()
    expect(ipRangeToCidrs('128.0.0.0', '255.255.255.255')).toEqual(['128.0.0.0/1'])
    expect(ipRangeToCidrs('255.255.255.254', '255.255.255.255')).toEqual(['255.255.255.254/31'])
  })
  it('leaves untracked parts of a URL alone and keeps repeated parameters', () => {
    expect(cleanUtmUrl('https://e.test/a?q=a%20b&UTM_ID=1&x&fbclid=2#utm_source=k')).toBe('https://e.test/a?q=a%20b&x#utm_source=k')
    expect(cleanUtmUrl('https://e.test/a?utm_source=k')).toBe('https://e.test/a')
    expect(JSON.parse(describeUrl('https://u:p@e.test:8080/?t=1&t=2')).params).toEqual([['t', '1'], ['t', '2']])
    expect(() => decodeUrl('100%')).toThrow(/followed by/)
  })
  it('reads GitHub SSH, raw and line URLs and rejects other hosts', () => {
    expect(parseGitHubUrl('git@github.com:org/repo.git')).toMatchObject({ owner: 'org', repo: 'repo' })
    expect(parseGitHubUrl('https://raw.githubusercontent.com/o/r/main/a/b.ts')).toMatchObject({ repo: 'r', ref: 'main', path: 'a/b.ts' })
    expect(parseGitHubUrl('github.com/o/r/blob/main/a.ts#L3-L5')).toMatchObject({ path: 'a.ts', lines: '3-5' })
    expect(() => parseGitHubUrl('https://gitlab.com/o/r')).toThrow()
  })
  it('reads timestamps by magnitude and rejects non-dates', () => {
    for (const value of ['1700000000', '1700000000000', '1700000000000000', '2023-11-14T22:13:20Z']) expect(describeTimestamp(value)).toContain('ISO 8601 (UTC): 2023-11-14T22:13:20.000Z')
    expect(describeTimestamp('-1')).toContain('1969-12-31T23:59:59.000Z')
    expect(() => describeTimestamp('hello_world')).toThrow()
  })
})

describe('generators', () => {
  it('quotes hostile URLs and bodies so the shell and JavaScript read them back unchanged', () => {
    const url = `https://e.test/?q='$HOME"\`x\``, body = `{"note":"it's \\"$5\\" \\n 📎","id":9007199254740993}`
    const parsed = parseCurl(generateHttpCode('curl', { method: 'POST', url, body }))
    expect(parsed).toMatchObject({ url, method: 'POST', body })
    let sent: unknown[] = []
    runInNewContext(`(async()=>{${generateHttpCode('fetch', { method: 'POST', url, body })}})()`, { fetch: (...args: unknown[]) => { sent = args; return Promise.resolve({ ok: true, text: () => '' }) } })
    expect(sent[0]).toBe(url)
    expect((sent[1] as { body: string }).body).toBe(body)
    runInNewContext(`(async()=>{${generateHttpCode('axios', { method: 'POST', url, body: '{"a":[1,"it\'s"]}' })}})()`, { console, axios: (config: unknown) => { sent = [config]; return Promise.resolve({}) } })
    expect(JSON.stringify((sent[0] as { data: unknown }).data)).toBe('{"a":[1,"it\'s"]}')
  })
  it('leaves the body off GET and rejects bad URLs and JSON', () => {
    for (const target of ['curl', 'fetch', 'axios', 'httpie'] as const) expect(generateHttpCode(target, { method: 'GET', url: 'https://e.test', body: '{"a":1}' })).not.toMatch(/body:|data:|--data|--raw/)
    expect(() => generateHttpCode('fetch', { method: 'GET', url: 'e.test', body: '' })).toThrow(/URL/)
    expect(() => generateHttpCode('axios', { method: 'POST', url: 'https://e.test', body: '{a}' })).toThrow(/JSON/)
  })
  it('builds a clamp whose ends meet the requested sizes', () => {
    const css = buildClamp(16, 48, 320, 1280)
    expect(css).toBe('clamp(1rem, 0.3333rem + 3.3333vw, 3rem)')
    const at = (viewport: number) => .3333 * 16 + 3.3333 * viewport / 100
    expect(at(320)).toBeCloseTo(16, 1); expect(at(1280)).toBeCloseTo(48, 1)
    expect(() => buildClamp(48, 16, 320, 1280)).toThrow()
    expect(() => buildClamp(NaN, 16, 320, 1280)).toThrow()
  })
  it('makes mock records, SQL inserts, branch names and commits', () => {
    const rows = JSON.parse(generateMockJson('id, uuid, email, isActive, createdAt', 3)) as Record<string, unknown>[]
    expect(rows).toHaveLength(3)
    expect(rows[2]).toMatchObject({ id: 3, uuid: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/), isActive: expect.any(Boolean) })
    expect(() => generateMockJson('', 3)).toThrow()
    expect(buildSqlInsert('users', 'name, age', `"O'Brien, Pat", 41\nLin, null\n"007",1e5`)).toBe(`INSERT INTO users (name, age) VALUES\n  ('O''Brien, Pat', 41),\n  ('Lin', NULL),\n  ('007', '1e5');`)
    expect(() => buildSqlInsert('t', 'a', 'x,y')).toThrow(/Row 1 has 2 values/)
    expect(buildSqlInClause('1, 2', false)).toBe('IN (1, 2)')
    expect(() => buildSqlInClause('1; DROP', false)).toThrow(/not a number/)
    expect(() => buildSqlInClause(' , ')).toThrow(/at least one/)
    expect(branchName('fix', "Don't crash: ~^? Zoë/..")).toBe('fix/dont-crash-zoe')
    expect(commitMessage('feat', 'ui', ' add  bar ', 'Why', true)).toBe('feat(ui)!: add bar\n\nWhy')
    expect(() => commitMessage('feat', '', ' ', '', false)).toThrow()
  })
})

describe('diff and regex', () => {
  it('does not mark lines after an insertion as changed', () => {
    const show = (a: string, b: string) => diffLines(a, b).map(line => line.sign + line.text)
    expect(show('a\nb\nc', 'a\nx\nb\nc')).toEqual([' a', '+x', ' b', ' c'])
    expect(show('a\nb', 'b')).toEqual(['-a', ' b'])
    expect(show('a\r\nb', 'a\nb')).toEqual([' a', ' b'])
  })
  it('lists groups, honors flags and terminates on empty matches', () => {
    expect(runRegex({ mode: 'test', pattern: '(?<user>\\w+)@', flags: '', input: 'ada@ bob@' })).toBe('1 match\n1. "ada@" at 0–4\n   $1: "ada"\n   user: "ada"')
    expect(runRegex({ mode: 'extract', pattern: '\\d+', flags: '', input: '1 22' })).toBe('1\n22')
    expect(runRegex({ mode: 'test', pattern: 'x*', flags: 'gu', input: '📎' })).toMatch(/^2 matches/)
    expect(runRegex({ mode: 'split', pattern: '\\s*,\\s*', flags: '', input: 'a , b' })).toBe('[\n  "a",\n  "b"\n]')
  })
  it('ships library patterns that accept and reject real values', () => {
    const test = (name: string, value: string) => new RegExp(REGEX_PATTERNS.find(([label]) => label === name)![1]).test(value)
    expect(test('Email', 'ada+tag@mail.example.co.uk')).toBe(true); expect(test('Email', 'ada@.com')).toBe(false)
    expect(test('IPv4 Address', '192.168.0.255')).toBe(true); expect(test('IPv4 Address', '256.1.1.1')).toBe(false); expect(test('IPv4 Address', '1.2.3.')).toBe(false)
    expect(test('ISO Date', '2026-02-30')).toBe(true); expect(test('ISO Date', '2026-13-01')).toBe(false)
    expect(test('SemVer', '1.0.0-rc.1+b5')).toBe(true); expect(test('SemVer', '01.0.0')).toBe(false)
    expect(test('Hex Color', '#abcd')).toBe(false)
  })
})

describe('EXIF', () => {
  it('reads camera, exposure and GPS tags from a JPEG and survives truncation', () => {
    const ascii = (text: string) => [...Buffer.from(text + '\0')]
    const u16 = (n: number) => [n & 255, n >> 8], u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)]
    const entry = (tag: number, type: number, count: number, value: number[]) => [...u16(tag), ...u16(type), ...u32(count), ...value, ...Array(4 - value.length).fill(0)]
    // IFD0 at 8 (4 entries, 54 bytes) → 62; Exif IFD at 62 (1 entry, 18) → 80; GPS IFD at 80 (4 entries, 54) → 134; data from 134.
    const tiff = [...Buffer.from('II*\0'), ...u32(8),
      ...u16(4), ...entry(0x010f, 2, 6, u32(134)), ...entry(0x0112, 3, 1, u16(6)), ...entry(0x8769, 4, 1, u32(62)), ...entry(0x8825, 4, 1, u32(80)), ...u32(0),
      ...u16(1), ...entry(0x829a, 5, 1, u32(140)), ...u32(0),
      ...u16(4), ...entry(1, 2, 2, ascii('S')), ...entry(2, 5, 3, u32(148)), ...entry(3, 2, 2, ascii('E')), ...entry(4, 5, 3, u32(172)), ...u32(0),
      ...ascii('Canon'), ...u32(1), ...u32(250),
      ...[33, 1, 51, 1, 30, 1].flatMap(u32), ...[151, 1, 12, 1, 36, 1].flatMap(u32)]
    const segment = [...Buffer.from('Exif\0\0'), ...tiff], length = segment.length + 2
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 255, ...segment, 0xff, 0xd9])
    expect(readExif(jpeg)).toEqual([
      { label: 'GPS location', value: '-33.858333, 151.210000' }, { label: 'Camera make', value: 'Canon' },
      { label: 'Orientation', value: 'Rotate 90° right to view' }, { label: 'Exposure time', value: '1/250 s' },
    ])
    for (let end = 12; end < jpeg.length; end++) expect(() => readExif(jpeg.slice(0, end))).not.toThrow()
    expect(readExif(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toEqual([])
    expect(() => readExif(Uint8Array.from(Buffer.from('hello world!')))).toThrow(/Choose a JPEG/)
  })
})
