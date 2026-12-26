import { describe, expect, it } from 'vitest'
import {
  calcCidr, chmodToSymbolic, compareSemver, curlToFetch, decodeHtmlEntities,
  detectMagicBytes, encodeHtmlEntities, envToJson, explainCron, formatSql, jsonToEnv, queryJsonPath
} from './dev-files-core'

describe('dev-files-core utilities', () => {
  it('detects binary magic bytes', () => {
    expect(detectMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46])).ext).toBe('pdf')
    expect(detectMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).ext).toBe('png')
  })

  it('computes CIDR, chmod, cron, SemVer, JSONPath, cURL, SQL, HTML entities, and .env', () => {
    expect(calcCidr('192.168.1.0/24').usable).toBe(254)
    expect(chmodToSymbolic('755').symbolic).toBe('-rwxr-xr-x')
    expect(explainCron('0 9 * * 1').fields).toHaveLength(5)
    expect(compareSemver('2.4.1', '2.10.0').cmp).toBe(-1)
    expect(queryJsonPath({ a: [{ b: 42 }] }, 'a[0].b')).toBe(42)
    expect(curlToFetch('curl -X POST https://example.com -d "hi"')).toContain('fetch("https://example.com"')
    expect(formatSql('SELECT a FROM b WHERE c=1', true)).toBe('SELECT a FROM b WHERE c=1')
    expect(decodeHtmlEntities(encodeHtmlEntities('<a> & "b"'))).toBe('<a> & "b"')
    expect(envToJson('A=1\nB="two"')).toEqual({ A: '1', B: 'two' })
    expect(jsonToEnv('{"A":"1"}')).toBe('A=1')
  })
})
