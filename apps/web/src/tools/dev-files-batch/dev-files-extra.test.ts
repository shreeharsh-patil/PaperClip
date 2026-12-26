import { describe, expect, it } from 'vitest'
import { calcCidr, chmodToSymbolic, compareSemver, decodeHtmlEntities, detectMagicBytes, envToJson, explainCron, formatHexDump, formatSql, formatXml, jsonToEnv, nextCronRuns, queryJsonPath } from './dev-files-core'
import { parseJsonLossless, stringifyJsonLossless } from '../dev-suite/json-text'

describe('cron', () => {
  const summary = (text: string) => explainCron(text).summary
  const runs = (text: string, from: Date, count = 3) => nextCronRuns(text, from, count).map(d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`)
  it('describes schedules as sentences', () => {
    expect(summary('*/15 9-17 * * 1-5')).toBe('Runs every 15 minutes between 09:00 and 17:59, on Monday through Friday.')
    expect(summary('0 9 * * MON')).toBe('Runs at 09:00, on Monday.')
    expect(summary('* * * * *')).toBe('Runs every minute, every day.')
    expect(summary('*/7 * * * *')).toBe('Runs at minute 0, 7, 14, 21, 28, 35, 42, 49 and 56 of every hour, every day.')
    expect(summary('@monthly')).toBe('Runs at 00:00, on day 1 of the month.')
    expect(summary('0 0 13 * 5')).toBe('Runs at 00:00, on day 13 of the month, or on Friday.')
  })
  it('runs when either restricted day field matches, but needs both after a star', () => {
    const from = new Date(2026, 0, 1)
    expect(runs('0 0 13 * 5', from)).toEqual(['2026-1-2 0:0', '2026-1-9 0:0', '2026-1-13 0:0'])
    expect(runs('0 0 */31 * 5', from)).toEqual(['2026-5-1 0:0', '2027-1-1 0:0', '2027-10-1 0:0'])
    expect(runs('0 0 * * 7', from, 1)).toEqual(['2026-1-4 0:0'])
    expect(runs('0 0 29 2 *', from, 1)).toEqual(['2028-2-29 0:0'])
    expect(runs('0 0 30 2 *', from)).toEqual([])
    expect(runs('59 23 31 12 *', new Date(2026, 11, 31, 23, 59), 1)).toEqual(['2027-12-31 23:59'])
  })
  it('rejects values cron would not load', () => {
    for (const bad of ['60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '*/0 * * * *', '5-1 * * * *', '1,,2 * * * *', 'x * * * *', '* * * *', '@reboot']) expect(() => explainCron(bad), bad).toThrow()
  })
})

describe('networks, modes and versions', () => {
  it('handles /0, /31 and /32', () => {
    expect(calcCidr('10.1.2.3/0')).toEqual({ network: '0.0.0.0', broadcast: '255.255.255.255', mask: '0.0.0.0', wildcard: '255.255.255.255', firstHost: '0.0.0.1', lastHost: '255.255.255.254', usable: 4294967294 })
    expect(calcCidr('10.0.0.1/31')).toMatchObject({ network: '10.0.0.0', broadcast: 'None (/31)', firstHost: '10.0.0.0', lastHost: '10.0.0.1', usable: 2 })
    expect(calcCidr('10.0.0.1/32')).toMatchObject({ broadcast: 'None (/32)', firstHost: '10.0.0.1', lastHost: '10.0.0.1', usable: 1, mask: '255.255.255.255' })
  })
  it('converts file modes both ways, including special bits', () => {
    expect(chmodToSymbolic('4755')).toEqual({ octal: '4755', symbolic: '-rwsr-xr-x', command: 'chmod 4755 <file>' })
    expect(chmodToSymbolic('1777').symbolic).toBe('-rwxrwxrwt')
    expect(chmodToSymbolic('drwxr-S--T').octal).toBe('3740')
    expect(chmodToSymbolic('rw-r--r--').octal).toBe('644')
    for (const bad of ['', '78', '888', 'abc', '75']) expect(() => chmodToSymbolic(bad)).toThrow()
  })
  it('orders the SemVer 2.0 example chain and bumps prereleases correctly', () => {
    const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0']
    chain.forEach((a, i) => chain.forEach((b, j) => expect(compareSemver(a, b).cmp).toBe(Math.sign(i - j))))
    expect(compareSemver('1.0.0+a', '1.0.0+b').cmp).toBe(0)
    expect(compareSemver('2.0.0-rc.1', '0.0.0')).toMatchObject({ nextPatch: '2.0.0', nextMinor: '2.0.0', nextMajor: '2.0.0' })
    expect(compareSemver('1.2.3-b', '0.0.0')).toMatchObject({ nextPatch: '1.2.3', nextMinor: '1.3.0', nextMajor: '2.0.0' })
    for (const bad of ['1.2', '01.2.3', '1.2.3-01', '1.2.3junk']) expect(() => compareSemver(bad, '1.0.0')).toThrow()
  })
})

describe('JSONPath', () => {
  const data = { a: { 'x.y': 1, b: [{ n: 1, t: 'p' }, { n: 2, t: 'q' }, { n: 3 }] } }
  it('supports wildcards, slices, quoted names, descent and filters', () => {
    expect(queryJsonPath(data, '$.a.b[*].n')).toEqual([1, 2, 3])
    expect(queryJsonPath(data, "$.a['x.y']")).toBe(1)
    expect(queryJsonPath(data, 'a.b[-1].n')).toBe(3)
    expect(queryJsonPath(data, 'a.b[0:2].n')).toEqual([1, 2])
    expect(queryJsonPath(data, 'a.b[::-1].n')).toEqual([3, 2, 1])
    expect(queryJsonPath(data, '$..n')).toEqual([1, 2, 3])
    expect(queryJsonPath(data, "a.b[?(@.n>1)].t")).toEqual(['q'])
    expect(queryJsonPath(data, "a.b[?(@.t=='p')].n")).toEqual([1])
    expect(queryJsonPath(data, '$')).toBe(data)
    expect(queryJsonPath(data, 'constructor')).toBeUndefined()
    expect(() => queryJsonPath(data, 'a[')).toThrow(/not supported/)
  })
  it('keeps large integers exact', () => {
    expect(stringifyJsonLossless(queryJsonPath(parseJsonLossless('{"id":[12345678901234567890]}'), 'id[0]'))).toBe('12345678901234567890')
  })
})

describe('SQL and XML formatting', () => {
  const squash = (sql: string) => sql.replace(/\s+/g, '').toLowerCase()
  it('never touches strings or comments and breaks clauses', () => {
    expect(formatSql("select a, count(b, c) from t where s = 'from,  where' and x between 1 and 2 -- order by\nlimit 5"))
      .toBe("SELECT a,\n  count(b, c)\nFROM t\nWHERE s = 'from,  where'\n  and x between 1 and 2 -- order by\nLIMIT 5")
    expect(formatSql('SELECT * FROM (SELECT a FROM t) x WHERE EXTRACT(YEAR FROM d) = 1; SELECT 2')).toBe('SELECT *\nFROM (\n  SELECT a\n  FROM t\n) x\nWHERE EXTRACT(YEAR FROM d) = 1;\n\nSELECT 2')
    expect(formatSql('SELECT 1 -- a\n, 2', true)).toBe('SELECT 1,2')
  })
  it('only changes whitespace and is stable when run again', () => {
    const queries = ["INSERT INTO t (a, b) VALUES (1, 'x''  y'), (2, $$ a  b $$) RETURNING id", 'WITH c AS (SELECT 1) SELECT "from", t.set FROM c LEFT OUTER JOIN t ON c.a=t.a UNION ALL SELECT a IS DISTINCT FROM b FROM t', "SELECT d #> '{a}', x::text /* note */ FROM t GROUP BY 1, 2 HAVING count(*) > 1"]
    for (const query of queries) {
      const once = formatSql(query)
      expect(squash(once)).toBe(squash(query))
      expect(formatSql(once)).toBe(once)
    }
  })
  it('indents XML but keeps text, CDATA, comments and mixed content exact', () => {
    expect(formatXml('<?xml version="1.0"?><a><b x="1>2">t  x</b><c/><d></d><e><f>1</f></e></a>')).toBe('<?xml version="1.0"?>\n<a>\n  <b x="1>2">t  x</b>\n  <c/>\n  <d></d>\n  <e>\n    <f>1</f>\n  </e>\n</a>')
    expect(formatXml('<p>Hi <b>a</b> <i>b</i></p>')).toBe('<p>Hi <b>a</b> <i>b</i></p>')
    expect(formatXml('<a><!-- <x>  <y> --><s><![CDATA[<x> <y>]]></s></a>')).toBe('<a>\n  <!-- <x>  <y> -->\n  <s><![CDATA[<x> <y>]]></s>\n</a>')
  })
})

describe('entities, dotenv and file signatures', () => {
  it('decodes one entity layer and never throws on bad references', () => {
    expect(decodeHtmlEntities('&amp;lt; &amp;#65; &#x1F4CE; &#1114112; &nbsp;| &nope;')).toBe('&lt; &#65; 📎 \ufffd \u00a0| &nope;')
  })
  it('parses dotenv syntax and round-trips awkward values', () => {
    expect(envToJson('export A=1 # note\nB="x\\ny # z"\nC=\'raw \\n\'\nD="line 1\nline 2" # c\nE=\nF=a=b#c\n# G=1')).toEqual({ A: '1', B: 'x\ny # z', C: 'raw \\n', D: 'line 1\nline 2', E: '', F: 'a=b#c' })
    const values = { A: 'plain', B: "it's", C: 'say "hi" $X', D: 'a\nb\\n', E: '', F: ' pad ', G: '#x', H: 'C:\\new' }
    expect(envToJson(jsonToEnv(JSON.stringify(values)))).toEqual(values)
    expect(jsonToEnv('{"ID":9007199254740993,"ON":true,"N":null}')).toBe('ID=9007199254740993\nON=true\nN=')
    expect(() => jsonToEnv('{"a":{"b":1}}')).toThrow(/nested/)
    expect(() => jsonToEnv('[1]')).toThrow(/object/)
    expect(() => envToJson('A="open')).toThrow(/line 1/)
    expect(() => envToJson('nonsense')).toThrow(/Line 1/)
  })
  it('recognizes common containers and UTF-8 text', () => {
    const bytes = (...parts: (string | number)[]) => Uint8Array.from(parts.flatMap(p => typeof p === 'number' ? [p] : [...Buffer.from(p, 'latin1')]))
    expect(detectMagicBytes(bytes(0, 0, 0, 24, 'ftypisom')).ext).toBe('mp4')
    expect(detectMagicBytes(bytes(0, 0, 0, 24, 'ftypavif')).ext).toBe('avif')
    expect(detectMagicBytes(bytes('PK', 3, 4, 'xxxx[Content_Types].xmlxxword/document.xml')).ext).toBe('docx')
    expect(detectMagicBytes(bytes('SQLite format 3', 0)).ext).toBe('sqlite')
    expect(detectMagicBytes(bytes(0xff, 0xf1, 0x50)).ext).toBe('aac')
    expect(detectMagicBytes(bytes(0xff, 0xfb, 0x90)).ext).toBe('mp3')
    const text = new TextEncoder().encode('Grüße, 世界')
    expect(detectMagicBytes(text).ext).toBe('txt')
    expect(detectMagicBytes(text.slice(0, -1)).ext).toBe('txt')
    expect(detectMagicBytes(new TextEncoder().encode('[section]\na=1')).ext).toBe('txt')
    expect(detectMagicBytes(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="x"/>')).ext).toBe('svg')
    expect(detectMagicBytes(new Uint8Array()).type).toBe('Empty file')
    expect(detectMagicBytes(bytes(1, 2, 3, 0xff)).ext).toBe('bin')
    expect(formatHexDump(bytes('Hi', 0), 1024, 1024)).toBe('00000400  48 69 00' + ' '.repeat(39) + '  |Hi.|')
  })
})
