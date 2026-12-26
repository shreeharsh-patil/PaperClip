import { describe, expect, it } from 'vitest'
import {
  addDaysToDate, analyzeReadingTime, calcAge, calcAspectRatio, calcBmi, caesarCipher,
  AREA_UNITS, convertTemperature, csvToMarkdownTable, formatPace, formatQuantity, intToRoman, morseToText, randomIntegers, sortList, SPEED_UNITS, STORAGE_UNITS, unsupportedMorse, romanToInt, textToMorse, toNatoPhonetic
} from './util-text-core'

describe('util-text-core utilities', () => {
  it('calculates age, date arithmetic, BMI, aspect ratio, and Roman numerals', () => {
    expect(calcAge('2000-01-01', new Date('2026-01-01T00:00:00')).years).toBe(26)
    expect(addDaysToDate('2026-01-01', 31).iso).toBe('2026-02-01')
    expect(calcBmi(70, 175).category).toBe('Normal weight')
    expect(calcAspectRatio(1920, 1080).ratio).toBe('16:9')
    expect(intToRoman(2026)).toBe('MMXXVI')
    expect(romanToInt('MMXXVI')).toBe(2026)
  })

  it('converts Morse, NATO phonetic, Caesar cipher, Markdown tables, and reading time', () => {
    expect(morseToText(textToMorse('HELLO WORLD'))).toBe('HELLO WORLD')
    expect(toNatoPhonetic('AB')).toBe('Alpha Bravo')
    expect(caesarCipher(caesarCipher('Paperclip', 13), 13)).toBe('Paperclip')
    expect(csvToMarkdownTable('A,B\n1,2')).toContain('| A | B |')
    expect(analyzeReadingTime('One two three four five.').words).toBe(5)
  })

  it('keeps ages right across month ends, leap days and clock changes', () => {
    const age = (birth: string, ref: string) => { const a = calcAge(birth, new Date(ref + 'T12:00:00')); return [a.years, a.months, a.days, a.totalDays] }
    expect(age('2023-01-31', '2023-03-01')).toEqual([0, 1, 1, 29])
    expect(age('2024-02-29', '2025-02-28')).toEqual([1, 0, 0, 365])
    expect(age('2024-02-29', '2025-03-01')).toEqual([1, 0, 1, 366])
    expect(age('2025-03-01', '2025-04-01')).toEqual([0, 1, 0, 31])
    expect(age('2025-05-31', '2025-05-31')).toEqual([0, 0, 0, 0])
    expect(() => calcAge('2030-01-01', new Date('2026-01-01T00:00:00'))).toThrow(/future/)
    expect(() => calcAge('2023-02-30')).toThrow(/valid birth date/)
  })

  it('adds days across leap years and rejects out-of-range results', () => {
    expect(addDaysToDate('2024-02-28', 1)).toEqual({ iso: '2024-02-29', weekday: 'Thursday' })
    expect(addDaysToDate('2024-01-01', -1).iso).toBe('2023-12-31')
    expect(() => addDaysToDate('2024-01-01', 1e9)).toThrow(/outside/)
    expect(() => addDaysToDate('2024-01-01', 1.5)).toThrow(/whole number/)
  })

  it('carries pace seconds and uses exact unit definitions', () => {
    expect([formatPace(4.9999), formatPace(5), formatPace(61.5)]).toEqual(['5:00', '5:00', '1:01:30'])
    expect(AREA_UNITS.acre / AREA_UNITS.sqft).toBeCloseTo(43560, 6)
    expect(AREA_UNITS.sqmi / AREA_UNITS.acre).toBeCloseTo(640, 6)
    expect(100 * SPEED_UNITS.knots / SPEED_UNITS.kmh).toBeCloseTo(185.2, 9)
    expect(formatQuantity(1 / STORAGE_UNITS.TB)).toBe('1e-12')
    expect(formatQuantity(1e12)).toBe('1,000,000,000,000')
  })

  it('converts all four temperature scales and stops at absolute zero', () => {
    expect(convertTemperature(671.67, 'R').F).toBeCloseTo(212, 9)
    expect(convertTemperature(-40, 'F').C).toBeCloseTo(-40, 9)
    expect(convertTemperature(-459.67, 'F').K).toBe(0)
    expect(() => convertTemperature(-300, 'C')).toThrow(/absolute zero/)
  })

  it('rejects malformed Roman numerals', () => {
    for (const bad of ['IIII', 'VX', 'IC', 'MMMM', 'IVI', '']) expect(() => romanToInt(bad), bad).toThrow()
    expect(romanToInt('mcmxciv')).toBe(1994)
  })

  it('draws unbiased integers inside the requested range', () => {
    const draws = [4294967295, 7]
    expect(randomIntegers(1, 6, 1, array => { array[0] = draws.shift()! })).toEqual([2])
    expect(randomIntegers(-3, 0, 200).every(n => n >= -3 && n <= 0)).toBe(true)
    expect(() => randomIntegers(5, 1, 1)).toThrow(/smaller/)
  })

  it('handles Morse punctuation, accents and typos', () => {
    expect(morseToText(textToMorse('Café, 24/7?'))).toBe('CAFE, 24/7?')
    expect(unsupportedMorse('a%名')).toEqual(['%', '名'])
    expect(morseToText('... --- ......')).toBe('SO�')
  })

  it('builds Markdown tables from quoted cells, pipes and line breaks', () => {
    expect(csvToMarkdownTable('Name,Note\n"Ada, A","a|b\nc"')).toBe('| Name | Note |\n| --- | --- |\n| Ada, A | a\\|b<br>c |')
    expect(csvToMarkdownTable('A\tB, C\n1\t2').split('\n')[0]).toBe('| A | B, C |')
  })

  it('analyses empty, decimal and unspaced text, and sorts lists by number', () => {
    expect(analyzeReadingTime('')).toMatchObject({ words: 0, sentences: 0, readLabel: '0 sec', avgWordsPerSentence: 0 })
    expect(analyzeReadingTime('Pi is 3.14 today. Yes!').sentences).toBe(2)
    expect(analyzeReadingTime('我喜欢阅读书籍').words).toBeGreaterThan(1)
    expect(analyzeReadingTime('word '.repeat(300)).readLabel).toBe('1 min 20 sec')
    expect(sortList('10\n9\n-2\n9\nx', 'num')).toEqual(['-2', '9', '10', 'x'])
  })
})
