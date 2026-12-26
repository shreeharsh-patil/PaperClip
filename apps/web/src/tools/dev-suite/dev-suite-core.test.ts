import { describe, expect, it } from 'vitest'
import { createPrivateKey, createPublicKey } from 'node:crypto'
import {
  buildSqlInClause, cleanUtmUrl, convertCase, decodeBase32Text, encodeBase32,
  expandIpv6, generateNanoId, generateSshRsaKeyPair, ipRangeToCidrs, ipv4ToInt, parseGitHubUrl, signJwtHs256, splitIpv4Subnet
} from './dev-suite-core'

describe('dev-suite-core', () => {
  it('handles Base32, case conversion, NanoID, SQL IN, GitHub URL, IPv4/IPv6, UTM cleaner', () => {
    expect(decodeBase32Text(encodeBase32('Paperclip'))).toBe('Paperclip')
    expect(convertCase('hello_world', 'camel-case')).toBe('helloWorld')
    expect(convertCase('helloWorld', 'kebab-case')).toBe('hello-world')
    expect(generateNanoId(16)).toHaveLength(16)
    expect(buildSqlInClause('a\nb', true)).toBe("IN ('a', 'b')")
    expect(parseGitHubUrl('https://github.com/org/repo/blob/main/a.ts').repo).toBe('repo')
    expect(ipv4ToInt('127.0.0.1')).toBe(2130706433)
    expect(expandIpv6('2001:db8::1')).toBe('2001:0db8:0000:0000:0000:0000:0000:0001')
    expect(cleanUtmUrl('https://example.com/?utm_source=x&ok=1')).toBe('https://example.com/?ok=1')
  })

  it('signs HS256 JWTs locally via Web Crypto', async () => {
    const token = await signJwtHs256('{"sub":"1"}', 'secret')
    expect(token.split('.')).toHaveLength(3)
  })

  it('covers an IPv4 range exactly with the smallest CIDR blocks', () => {
    expect(ipRangeToCidrs('192.168.1.1', '192.168.1.6')).toEqual(['192.168.1.1/32', '192.168.1.2/31', '192.168.1.4/31', '192.168.1.6/32'])
    expect(ipRangeToCidrs('0.0.0.0', '255.255.255.255')).toEqual(['0.0.0.0/0'])
    expect(() => ipRangeToCidrs('1.1.1.2', '1.1.1.1')).toThrow(/start address/i)
    expect(() => ipv4ToInt('1.2.3.')).toThrow(/IPv4/i)
    expect(() => ipv4ToInt('1.2.3.1.5')).toThrow(/IPv4/i)
  })

  it('splits a CIDR into equal subnets and caps overly large outputs', () => {
    expect(splitIpv4Subnet('192.168.1.42/24', 26)).toEqual(['192.168.1.0/26', '192.168.1.64/26', '192.168.1.128/26', '192.168.1.192/26'])
    expect(splitIpv4Subnet('0.0.0.0/0', 0)).toEqual(['0.0.0.0/0'])
    expect(() => splitIpv4Subnet('10.0.0.0/8', 32)).toThrow(/4,096/)
    expect(() => splitIpv4Subnet('10.0.0.0/24', 23)).toThrow(/new prefix/i)
  })

  it('generates an SSH wire-format public key and a matching RSA private key', async () => {
    const pair = await generateSshRsaKeyPair()
    const binary = Buffer.from(pair.publicKey.split(' ')[1], 'base64')
    expect(pair.publicKey.startsWith('ssh-rsa ')).toBe(true)
    expect(binary.subarray(0, 11).toString('binary')).toBe('\0\0\0\x07ssh-rsa')
    expect(pair.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----/)
    let offset = 11
    const readInteger = () => {
      const length = binary.readUInt32BE(offset); offset += 4
      let value = binary.subarray(offset, offset + length); offset += length
      if (value[0] === 0) value = value.subarray(1)
      return value.toString('base64url')
    }
    const exponent = readInteger(), modulus = readInteger()
    const fromPrivate = createPublicKey(createPrivateKey(pair.privateKey)).export({ format: 'jwk' })
    expect({ exponent, modulus }).toEqual({ exponent: fromPrivate.e, modulus: fromPrivate.n })
  })
})
