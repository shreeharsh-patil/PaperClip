import { describe, expect, it } from 'vitest'
import { calculateGpa, describeCron, diffJsonObjects, nextRuns, parseCron, parseEnvToRecord, ppfMaturity, readNumber, simulateColorVision } from './core'

describe('productivity-suite core', () => {
  it('computes weighted GPA and CGPA accurately', () => {
    const res = calculateGpa([
      { name: 'Algorithms', credits: 4, gradePoints: 9 },
      { name: 'Systems', credits: 3, gradePoints: 8 },
    ])
    expect(res.totalCredits).toBe(7)
    expect(res.gpa).toBeCloseTo(8.571, 3)
    // 99.5 / 11 = 9.04545…; rounding to 9.045 first would show 9.04.
    expect(calculateGpa([[4, 9], [4, 9.5], [3, 8.5]].map(([credits, gradePoints]) => ({ name: '', credits, gradePoints }))).gpa.toFixed(2)).toBe('9.05')
  })

  it('diffs JSON objects structurally', () => {
    const diffs = diffJsonObjects({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 })
    expect(diffs).toEqual([
      { path: '$.b', kind: 'changed', before: '2', after: '3' },
      { path: '$.c', kind: 'added', after: '4' },
    ])
  })

  it('parses .env files and simulates color blindness', () => {
    expect(parseEnvToRecord('# comment\nPORT=3001\nexport API_KEY="secret"')).toEqual({
      PORT: '3001',
      API_KEY: 'secret',
    })
    expect(simulateColorVision('#2563eb', 'achromatopsia')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('works out PPF interest monthly instead of assuming a lump sum on 1 April', () => {
    // One year of 1,000 a month at 12%: 1% a month on 12, 11, … 1 deposits = 780.
    expect(ppfMaturity(1000, 12, 1).interest).toBeCloseTo(780, 6)
    // Year two earns 12% on 12,780 plus the same 780 on new deposits.
    expect(ppfMaturity(1000, 12, 2).maturity).toBeCloseTo(12780 * 1.12 + 12780, 6)
  })

  it('keeps blank and malformed numbers distinct from zero', () => {
    expect([readNumber(''), readNumber(' '), readNumber('abc'), readNumber('0'), readNumber('2.5')]).toEqual([null, null, null, 0, 2.5])
  })

  it('validates, describes and schedules cron expressions', () => {
    const cron = (text: string) => parseCron(text.split(' '))
    expect(describeCron(cron('0 9 * * 1-5'))).toBe('At 09:00, on Monday to Friday.')
    expect(describeCron(cron('*/15 * * * *'))).toBe('Every 15 minutes, every day.')
    expect(describeCron(cron('30 6,18 1 JAN *'))).toBe('At 06:30 and 18:30, on day 1 of the month, in January.')
    expect(() => cron('60 9 * * *')).toThrow('0 to 59')
    expect(() => cron('0 9 * * MONX')).toThrow('Weekday')
    expect(() => cron('0 9 5-1 * *')).toThrow('backwards')
    expect(() => cron('*/0 9 * * *')).toThrow('step')
    const friday = new Date(2026, 0, 2, 9, 0) // a Friday, exactly at the run time
    expect(nextRuns(cron('0 9 * * 1-5'), friday, 2)).toEqual([new Date(2026, 0, 5, 9, 0), new Date(2026, 0, 6, 9, 0)])
    // Both day fields set: either one triggers a run.
    expect(nextRuns(cron('0 0 13 * 5'), friday, 3).map(run => run.getDate())).toEqual([9, 13, 16])
    expect(nextRuns(cron('0 0 29 2 *'), friday, 1)).toEqual([new Date(2028, 1, 29)])
    expect(nextRuns(cron('0 0 31 2 *'), friday)).toEqual([])
    expect(cron('0 0 * * 7').sets[4]).toEqual(new Set([0]))
  })
})
