import { describe, expect, it } from 'vitest'
import { quickAnswer } from './quick-answer'

const value = (q: string) => quickAnswer(q)?.value ?? null

describe('quick answers in search', () => {
  it('does sums with precedence', () => {
    expect(value('12 * 8 + 4')).toBe('100')
    expect(value('(2+3)^2')).toBe('25')
    expect(value('0.1+0.2')).toBe('0.3')
    expect(value('100 ÷ 8 =')).toBe('12.5')
  })
  it('converts units of the same kind', () => {
    expect(value('5 km to miles')).toBe('3.106855961 mi')
    expect(value('1 in to cm')).toBe('2.54 cm')
    expect(value('1,000 g in kg')).toBe('1 kg')
    expect(value('1 GiB to MB')).toBe('1,073.741824 MB')
    expect(value('5 km to kg')).toBeNull()
  })
  it('converts temperatures and refuses impossible ones', () => {
    expect(value('100 c to f')).toBe('212 °F')
    expect(value('-40 f to c')).toBe('-40 °C')
    expect(value('0 k in celsius')).toBe('-273.15 °C')
    expect(value('-300 c to f')).toBeNull()
  })
  it('reads hex colours', () => {
    expect(value('#fc3')).toBe('rgb(255 204 51)')
    expect(value('#1746D1')).toBe('rgb(23 70 209)')
  })
  it('stays out of the way of ordinary searches', () => {
    for (const q of ['', 'pdf', 'merge pdf', '2024', 'sha-256', 'base64', '1/0', 'c++', 'mp3 to wav']) expect(value(q), q).toBeNull()
  })
})
