// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { noiseSamples, wavFile } from './audio-core'
import { averages, calcSpecs, factorize, isPrime, numberToWords, requiredSaving, sipValue, type Values } from './calc-specs'
import { durationSeconds, isoWeek, parseWall, relative, resolveWall, wallAt, wallText } from './time-core'

const run = (id: string, patch: Values = {}, now = Date.UTC(2026, 11, 25)) => {
  const spec = calcSpecs[id]
  const defaults = Object.fromEntries(spec.fields.map(f => [f.key, typeof f.value === 'function' ? f.value() : f.value]))
  return spec.compute({ ...defaults, ...patch }, now)
}
const rows = (id: string, patch?: Values) => Object.fromEntries(run(id, patch).rows)

describe('named calculators', () => {
  it('every calculator shows a clean result from its own defaults and rejects blank input', () => {
    for (const [id, spec] of Object.entries(calcSpecs)) {
      const output = run(id)
      expect(output.rows.length, id).toBeGreaterThan(0)
      for (const [label, value] of output.rows) expect(`${label} ${value}`, id).not.toMatch(/NaN|Infinity|undefined|null/)
      expect(() => spec.compute(Object.fromEntries(spec.fields.map(f => [f.key, f.choices ? String(typeof f.value === 'function' ? f.value() : f.value) : ''])), 0), id).toThrow()
    }
  })
  it('matches month-by-month amortisation', () => {
    expect(rows('loan-calculator')).toMatchObject({ 'Monthly payment': '202.76', 'Total interest': '2,165.84' })
    expect(rows('loan-calculator', { principal: '1200', rate: '0', years: '1' })).toMatchObject({ 'Monthly payment': '100.00', 'Total interest': '0.00' })
    expect(rows('mortgage-calculator', { tax: '1200' })).toMatchObject({ 'Principal and interest': '1,769.79', 'Total monthly cost': '1,869.79', 'Loan amount': '280,000.00' })
    expect(() => run('mortgage-calculator', { down: '400000' })).toThrow(/less than/)
  })
  it('compounds a SIP and solves a savings goal as different tools', () => {
    expect(sipValue(5000, 12, 120)).toBeCloseTo(1161695.38, 1)
    expect(sipValue(100, 0, 12)).toBe(1200)
    let balance = 2000
    const deposit = requiredSaving(20000, 2000, 4, 36)
    for (let i = 0; i < 36; i++) balance = balance * (1 + 4 / 1200) + deposit
    expect(balance).toBeCloseTo(20000, 6)
    expect(requiredSaving(1000, 0, 0, 10)).toBe(100)
    expect(requiredSaving(1000, 1000, 5, 10)).toBe(0)
  })
  it('handles growth, inflation and zero or negative inputs', () => {
    expect(rows('cagr-calculator')['CAGR per year']).toBe('14.47%')
    expect(rows('cagr-calculator', { end: '0' })['CAGR per year']).toBe('-100.00%')
    expect(() => run('cagr-calculator', { start: '0' })).toThrow(/greater than zero/)
    expect(Object.values(rows('inflation-calculator')).slice(0, 2)).toEqual(['1,343.92', '744.09'])
    expect(() => run('vat-calculator', { amount: '-5' })).toThrow(/cannot be negative/)
    expect(() => run('percentage-change', { from: '0' })).toThrow(/undefined/)
  })
  it('extracts and adds tax with parts that always sum to the gross', () => {
    expect(Object.values(rows('vat-calculator', { amount: '120', mode: 'remove' }))).toEqual(['100.00', '20.00', '120.00'])
    expect(Object.values(rows('vat-calculator', { amount: '0.03', rate: '100', mode: 'remove' }))).toEqual(['0.02', '0.01', '0.03'])
  })
  it('splits a bill without losing cents', () => {
    expect(Object.values(rows('split-bill', { bill: '100', tip: '0', people: '3' }))).toEqual(['100.00', '0.00', '33.34', '33.33'])
    expect(() => run('split-bill', { people: '0' })).toThrow()
  })
  it('converts units with exact definitions', () => {
    expect(rows('length-converter', { unit: 'mi' })['Metres (m)']).toBe('1,609.344')
    expect(rows('weight-converter', { unit: 'lb' })['Kilograms (kg)']).toBe('0.45359237')
    expect(rows('bytes-converter', { unit: 'GiB' })['Bytes (B)']).toBe('1,073,741,824')
    expect(rows('volume-converter', { unit: 'gal' })['Litres (L)']).toBe('3.785411784')
  })
  it('gives fuel cost per economy unit and separate calorie formulas by sex', () => {
    expect(rows('fuel-cost-calculator')['Trip cost']).toBe('26.00')
    expect(rows('fuel-cost-calculator', { unit: 'mpgus', distance: '300', economy: '30', price: '4' })['Trip cost']).toBe('40.00')
    expect(rows('calorie-calculator')['At rest (BMR)']).toBe('1,649 kcal')
    expect(rows('calorie-calculator', { sex: 'female' })['At rest (BMR)']).toBe('1,483 kcal')
  })
})

describe('number tools', () => {
  it('classifies primes, including 0, 1 and 18-digit values', () => {
    expect(rows('prime-checker', { n: '1' }).Result).toMatch(/Neither/)
    expect(isPrime(999999999989n)).toBe(true)
    expect(isPrime(561n)).toBe(false)
    expect(isPrime(999999999999999989n)).toBe(true)
    expect(factorize(360)).toEqual([[2, 3], [3, 2], [5, 1]])
  })
  it('keeps every factorial digit', () => {
    expect(rows('factorial-calculator')['20!']).toBe('2,432,902,008,176,640,000')
    expect(run('factorial-calculator', { n: '25' }).long?.[1]).toBe('15511210043330985984000000')
    expect(rows('factorial-calculator', { n: '2000' }).Digits).toBe('5,736')
    expect(() => run('factorial-calculator', { n: '-1' })).toThrow()
  })
  it('solves equations in all branches', () => {
    expect(rows('quadratic-solver')).toMatchObject({ 'Root 1': '2', 'Root 2': '1' })
    expect(rows('quadratic-solver', { a: '1', b: '2', c: '5' })['Root 1']).toBe('-1 + 2i')
    expect(rows('quadratic-solver', { a: '0', b: '2', c: '-8' }).x).toBe('4')
    expect(rows('quadratic-solver', { a: '1', b: '-100000000', c: '1' })['Root 2']).toBe('1e-8')
    expect(rows('proportion-calculator').D).toBe('12')
    expect(rows('proportion-calculator', { a: '', d: '12' }).A).toBe('3')
  })
  it('computes GCD, LCM, modulo and roots', () => {
    expect(Object.values(rows('gcd-lcm'))).toEqual(['6', '180'])
    expect(Object.values(rows('gcd-lcm', { values: '0 5' }))).toEqual(['5', '0'])
    expect(Object.values(rows('modulo-calculator', { a: '-17' })).slice(0, 2)).toEqual(['3', '-2'])
    expect(Object.values(rows('modulo-calculator', { a: '5.3', b: '0.1' }))[0]).toBe('0')
    expect(rows('exponent-calculator', { a: '-27', b: '3' })['b-th root of a']).toBe('-3')
    expect(rows('exponent-calculator', { a: '-4', b: '2' })['b-th root of a']).toBe('Not a real number')
  })
  it('averages and spells numbers', () => {
    expect(averages([12, 15, 15, 18, 22])).toMatchObject({ mean: 16.4, median: 15, modes: [15] })
    expect(averages([1, 2, 3, 4])).toMatchObject({ median: 2.5, modes: [] })
    expect(numberToWords('1234.50')).toBe('One thousand two hundred thirty-four point five zero')
    expect(numberToWords('-7')).toBe('Minus seven')
  })
})

describe('time tools', () => {
  it('converts across DST, gaps and repeated hours', () => {
    const at = (text: string, from: string, to: string) => { const r = resolveWall(parseWall(text), from); return [wallText(wallAt(r.instant, to)).slice(0, 16), r.kind] }
    expect(at('2026-01-15T09:00', 'America/New_York', 'Europe/London')).toEqual(['2026-01-15T14:00', 'exact'])
    expect(at('2026-03-15T09:00', 'America/New_York', 'Europe/London')).toEqual(['2026-03-15T13:00', 'exact']) // US already on DST, UK not
    expect(at('2026-07-01T09:00', 'America/New_York', 'Asia/Kolkata')).toEqual(['2026-07-01T18:30', 'exact'])
    expect(at('2026-03-08T02:30', 'America/New_York', 'America/New_York')).toEqual(['2026-03-08T03:30', 'gap'])
    expect(at('2026-11-01T01:30', 'America/New_York', 'UTC')).toEqual(['2026-11-01T05:30', 'overlap'])
    expect(resolveWall(parseWall('2026-11-01T01:30'), 'America/New_York').later).toBe(Date.UTC(2026, 10, 1, 6, 30))
  })
  it('follows ISO 8601 week rules at year boundaries', () => {
    const week = (d: string) => { const w = isoWeek(parseWall(d)); return [w.year, w.week, w.weekday] }
    expect(week('2026-12-25')).toEqual([2026, 52, 5])
    expect(week('2027-01-01')).toEqual([2026, 53, 5])
    expect(week('2021-01-03')).toEqual([2020, 53, 7])
    expect(week('2024-12-30')).toEqual([2025, 1, 1])
    expect(isoWeek(parseWall('2026-06-01')).weeksInYear).toBe(53)
  })
  it('rejects impossible dates, and adds durations', () => {
    expect(() => parseWall('2026-02-30T10:00')).toThrow()
    expect(durationSeconds('1h 30m 15s', 'x')).toBe(5415)
    expect(() => durationSeconds('', 'x')).toThrow()
    expect(rows('time-calculator')['Result (h:m:s)']).toBe('04:15:15')
    expect(rows('time-calculator', { a: '1:00', b: '2:30', op: '-' })['Result (h:m:s)']).toBe('-01:30:00')
    expect(relative(-3_599_000)).toBe('1 hour ago')
    expect(relative(3 * 86_400_000)).toBe('in 3 days')
  })
})

describe('noise', () => {
  it('white, pink and brown have different spectra', () => {
    let seed = 1
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
    // Ratio of sample-to-sample movement to level: high for hiss, low for rumble.
    const [white, pink, brown] = (['white', 'pink', 'brown'] as const).map(kind => {
      const s = noiseSamples(kind, 44100, 44100, random)
      let move = 0, level = 0
      for (let i = 1; i < s.length; i++) { move += (s[i] - s[i - 1]) ** 2; level += s[i] ** 2 }
      return move / level
    })
    expect(white).toBeCloseTo(2, 1)
    expect(pink).toBeLessThan(white / 2)
    expect(brown).toBeLessThan(pink / 5)
  })
  it('writes a valid WAV header', () => {
    const view = new DataView(wavFile(new Float32Array([0, 1, -1]), 44100))
    expect([view.byteLength, view.getUint32(24, true), view.getInt16(46, true)]).toEqual([50, 44100, 32767])
  })
})
