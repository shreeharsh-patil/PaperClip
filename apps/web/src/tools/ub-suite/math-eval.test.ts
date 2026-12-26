import { describe, expect, it } from 'vitest'
import { evaluateMathExpr } from './math-eval'

describe('CSP-safe math-eval', () => {
  it('evaluates arithmetic, exponents, parentheses, and trig/sqrt functions without eval', () => {
    expect(evaluateMathExpr('2 + 3 * 4')).toBe(14)
    expect(evaluateMathExpr('(2 + 3) * 4')).toBe(20)
    expect(evaluateMathExpr('2 ^ 10')).toBe(1024)
    expect(evaluateMathExpr('sin(pi / 6) + sqrt(144)')).toBeCloseTo(12.5, 6)
    expect(evaluateMathExpr('pow(3, 3) - abs(-7)')).toBe(20)
  })

  it('follows calculator conventions for signs, logs, angles and products', () => {
    expect(evaluateMathExpr('-2^2')).toBe(-4)
    expect(evaluateMathExpr('2^-1')).toBe(0.5)
    expect(evaluateMathExpr('2^3^2')).toBe(512)
    expect(evaluateMathExpr('log(1000)')).toBeCloseTo(3, 12)
    expect(evaluateMathExpr('ln(e)')).toBe(1)
    expect(evaluateMathExpr('sin(30)', { degrees: true })).toBeCloseTo(0.5, 12)
    expect(evaluateMathExpr('sin(pi)')).toBe(0)
    expect(evaluateMathExpr('2pi')).toBeCloseTo(6.283185307, 9)
    expect(evaluateMathExpr('5! / nCr(5, 2)')).toBe(12)
    expect(evaluateMathExpr('root(-27, 3)')).toBeCloseTo(-3, 12)
  })
  it('explains invalid expressions', () => {
    expect(() => evaluateMathExpr('1/0')).toThrow(/divide by zero/)
    expect(() => evaluateMathExpr('tan(90)', { degrees: true })).toThrow(/undefined/)
    expect(() => evaluateMathExpr('sqrt(-1)')).toThrow(/not a real number/)
    expect(() => evaluateMathExpr('1 2')).toThrow(/Unexpected/)
    expect(() => evaluateMathExpr('2 +')).toThrow(/incomplete/)
    expect(() => evaluateMathExpr('('.repeat(5000))).toThrow()
  })
})
