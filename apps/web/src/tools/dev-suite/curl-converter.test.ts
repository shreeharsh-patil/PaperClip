import { describe, expect, it } from 'vitest'
import { convertCurlToFetch, parseCurl } from './curl-converter'

describe('cURL converter', () => {
  it('parses a quoted JSON body and headers without running shell syntax', () => {
    const request = parseCurl(`curl -X POST 'https://example.com/api' -H 'Content-Type: application/json' -H 'X-Name: Ada Lovelace' -d '{"name":"Ada"}'`)
    expect(request).toEqual({ url: 'https://example.com/api', method: 'POST', headers: [['Content-Type', 'application/json'], ['X-Name', 'Ada Lovelace']], body: '{"name":"Ada"}' })
    expect(convertCurlToFetch(`curl 'https://example.com/a' -d 'a=1'`)).toContain('application/x-www-form-urlencoded')
  })
  it('rejects unsupported options and shell substitutions instead of silently guessing', () => {
    expect(() => parseCurl('curl https://example.com --insecure')).toThrow(/unsupported curl option/i)
    expect(() => parseCurl('curl https://example.com -d @secret.txt')).toThrow(/from files/i)
    expect(() => parseCurl('curl "https://example.com/$TOKEN"')).toThrow(/shell variables/i)
    expect(() => parseCurl('curl https://example.com -H "Host: other.com"')).toThrow(/cannot set/i)
    expect(() => parseCurl('curl -X GET https://example.com -d value')).toThrow(/with a body/i)
  })
})

describe('cURL shell and option handling', () => {
  it('follows shell quoting for backslashes, ANSI strings, comments and unquoted operators', () => {
    expect(parseCurl(String.raw`curl https://a.test -d "{\"a\":\"x\ny\"}"`).body).toBe(String.raw`{"a":"x\ny"}`)
    expect(parseCurl(String.raw`curl https://a.test -d $'it\'s\n\u20ac \xe2\x82\xac'`).body).toBe("it's\n€ €")
    expect(parseCurl(`curl 'https://a.test/?a=1&b=$HOME' -d "costs $ 5" # note`).url).toBe('https://a.test/?a=1&b=$HOME')
    expect(() => parseCurl('curl https://a.test/?a=1&b=2')).toThrow(/unquoted “&”/)
    expect(() => parseCurl('curl https://a.test | jq .')).toThrow(/unquoted “\|”/)
  })
  it('reads joined short options, -G, --json, -u and scheme-less URLs as curl does', () => {
    expect(parseCurl(`curl -sSLXPUT -d'x=1' localhost:3000/a`)).toMatchObject({ url: 'http://localhost:3000/a', method: 'PUT', body: 'x=1' })
    expect(parseCurl(`curl -G https://a.test/s?p=1 --data-urlencode 'q=a b&c' -d x=2`)).toMatchObject({ url: 'https://a.test/s?p=1&q=a%20b%26c&x=2', method: 'GET', body: undefined })
    expect(parseCurl(`curl --json '{"a":1}' https://a.test`).headers).toEqual([['Content-Type', 'application/json'], ['Accept', 'application/json']])
    expect(parseCurl('curl -u ada:pä https://a.test').headers).toEqual([['Authorization', 'Basic ' + Buffer.from('ada:pä').toString('base64')]])
    expect(() => parseCurl('curl -b a=1 https://a.test')).toThrow(/cookie/i)
  })
})
