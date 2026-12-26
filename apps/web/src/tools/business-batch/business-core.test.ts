import { describe, expect, it } from 'vitest'
import {
  amountToChequeWords, calcBreakEven, calcCommission, calcDocumentTotals,
  calcGstVat, calcMargin, calcMarkup, calcRoas, calcRoi, calcSalary, integerToIndianWords, roundMoney
} from './business-core'

describe('business-core calculations', () => {
  it('converts currency amounts into exact cheque words', () => {
    expect(amountToChequeWords(12450.75)).toBe('Twelve Thousand Four Hundred Fifty Dollars and Seventy-Five Cents')
    expect(amountToChequeWords(0)).toBe('Zero Dollars Only')
    expect(amountToChequeWords(100)).toBe('One Hundred Dollars Only')
  })

  it('calculates margin, markup, break-even, ROI, ROAS, salary, commission, GST/VAT', () => {
    expect(calcMargin(60, 100).marginPct).toBeCloseTo(40)
    expect(calcMarkup(80, 25).price).toBeCloseTo(100)
    expect(calcBreakEven(1000, 50, 30).units).toBe(50)
    expect(calcRoi(1000, 1500, 2).roiPct).toBeCloseTo(50)
    expect(calcRoas(500, 2000, 250, 10000).roas).toBeCloseTo(4)
    expect(calcSalary(50, 'hourly', 40, 52).annual).toBeCloseTo(104000)
    expect(calcCommission(2000, 10000, 5).totalComp).toBeCloseTo(2500)
    expect(calcGstVat(110, 10, 'remove').net).toBeCloseTo(100)
    expect(calcDocumentTotals([{ id: 1, description: 'A', qty: 2, rate: 50 }], 10, 10).total).toBeCloseTo(99)
  })

  it('rounds each money figure so printed lines add up to the printed total', () => {
    expect(roundMoney(1.005)).toBe(1.01)
    expect(roundMoney(-1.005)).toBe(-1.01)
    const line = { id: 1, description: '', qty: 1, rate: 0.335 }
    expect(calcDocumentTotals([line, line, line], 0, 0).subtotal).toBe(1.02)
    const t = calcDocumentTotals([{ ...line, qty: 3, rate: 19.99 }], 8.875, 15)
    expect(t).toEqual({ subtotal: 59.97, discount: 9, tax: 4.52, total: 55.49 })
    const v = calcGstVat(0.03, 100, 'remove')
    expect(roundMoney(v.net + v.tax)).toBe(0.03)
  })
  it('does not overstate break-even units through binary rounding', () => {
    expect(calcBreakEven(1, 0.3, 0.1).units).toBe(5)
  })
  it('marks undefined ratios and total losses instead of showing zero', () => {
    expect(calcRoas(100, 200, 0, 0).cpc).toBeNaN()
    expect(calcRoi(100, 0, 2).cagrPct).toBe(-100)
    expect(() => calcMargin(-1, 5)).toThrow()
  })
  it('uses singular units and Indian grouping', () => {
    expect(amountToChequeWords(1.01)).toBe('One Dollar and One Cent')
    expect(amountToChequeWords(12345678.5, 'Rupees', 'Paise', integerToIndianWords)).toBe('One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight Rupees and Fifty Paise')
  })
})
