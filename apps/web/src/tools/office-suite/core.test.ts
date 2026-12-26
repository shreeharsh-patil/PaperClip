import { describe, expect, it } from 'vitest'
import { gridToCsv, indexToColLabel, parseCellRef, resolveCell } from './core'

describe('office-suite spreadsheet & document helpers', () => {
  it('resolves column labels and cell references', () => {
    expect(indexToColLabel(0)).toBe('A')
    expect(indexToColLabel(26)).toBe('AA')
    expect(parseCellRef('B3')).toEqual({ row: 2, col: 1 })
  })

  it('evaluates SUM, AVG, MIN, MAX, COUNT, and arithmetic formulas', () => {
    const grid = [
      ['Item', 'Qty', 'Price', 'Total'],
      ['Pen', '2', '15', '=B2*C2'],
      ['Notebook', '3', '40', '=B3*C3'],
      ['Total', '=SUM(B2:B3)', '', '=SUM(D2:D3)'],
      ['Avg', '=AVG(D2:D3)', '=MIN(D2:D3)', '=MAX(D2:D3)'],
    ]
    expect(resolveCell(grid, 1, 3)).toBe('30')
    expect(resolveCell(grid, 2, 3)).toBe('120')
    expect(resolveCell(grid, 3, 1)).toBe('5')
    expect(resolveCell(grid, 3, 3)).toBe('150')
    expect(resolveCell(grid, 4, 1)).toBe('75')
    expect(resolveCell(grid, 4, 2)).toBe('30')
    expect(resolveCell(grid, 4, 3)).toBe('120')
    expect(gridToCsv(grid, true)).toContain('Pen,2,15,30')
  })

  it('ignores blank and text cells instead of counting them as zero', () => {
    const grid = [['5', '', 'n/a', '10', '=AVG(A1:D1)', '=MIN(A1:D1)', '=COUNT(A1:D1)', '=AVG(B1:C1)']]
    expect([4, 5, 6, 7].map(col => resolveCell(grid, 0, col))).toEqual(['7.5', '5', '2', '#DIV/0'])
  })

  it('evaluates longer expressions with precedence, brackets, unary minus and percent', () => {
    const at = (formula: string) => resolveCell([['2', '3', '4', formula]], 0, 3)
    expect(at('=A1+B1+C1')).toBe('9')
    expect(at('=(A1+B1)*C1')).toBe('20')
    expect(at('=A1+B1*C1-1')).toBe('13')
    expect(at('=SUM(A1:C1)*10%')).toBe('0.9')
    expect(at('=-A1^2')).toBe('4') // same as Excel
    expect(at('=0.1+0.2')).toBe('0.3')
    expect(at('=ROUND(10/3, 2)')).toBe('3.33')
    expect(at('=$A$1/0')).toBe('#DIV/0')
    expect(at('=FOO(1)')).toBe('#NAME?')
    expect(at('=A1+')).toBe('#ERR')
    expect(at('=1 2')).toBe('#ERR')
  })

  it('follows long running totals, and reports loops and errors rather than hiding them', () => {
    const running = Array.from({ length: 200 }, (_, i) => ['1', i ? `=B${i}+A${i + 1}` : '=A1'])
    expect(resolveCell(running, 199, 1)).toBe('200')
    expect(resolveCell([['=B1', '=A1']], 0, 0)).toBe('#CYCLE')
    expect(resolveCell([['=1/0', '=SUM(A1:A1)', 'x', '=C1*2']], 0, 1)).toBe('#DIV/0')
    expect(resolveCell([['x', '=A1*2']], 0, 1)).toBe('#VALUE!')
  })
})
