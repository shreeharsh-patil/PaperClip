import { describe, expect, it } from 'vitest'
import {
  blocksToHtml,
  blocksToMarkdown,
  DOCUMENT_TEMPLATES,
  gridToCsv,
  gridToJson,
  gridToMarkdownTable,
  htmlToPlainText,
  indexToColLabel,
  LETTER_TEMPLATES,
  parseCellRef,
  PRESENTATION_TEMPLATES,
  resolveCell,
  SPREADSHEET_TEMPLATES,
} from './core'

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

  it('exports evaluated grids as Markdown tables and JSON records', () => {
    const grid = [
      ['Item', 'Qty', 'Total'],
      ['Pipe | A', '2', '=B2*10'],
      ['Pipe | A', '3', '=B3*10'],
    ]
    const md = gridToMarkdownTable(grid, true)
    expect(md).toContain('| Item | Qty | Total |')
    expect(md).toContain('| Pipe \\| A | 2 | 20 |')
    const json = JSON.parse(gridToJson(grid, true)) as Array<Record<string, unknown>>
    expect(json).toEqual([
      { Item: 'Pipe | A', Qty: 2, Total: 20 },
      { Item: 'Pipe | A', Qty: 3, Total: 30 },
    ])
  })

  it('converts parsed document blocks to escaped HTML and Markdown', () => {
    const blocks = [
      { kind: 'heading' as const, level: 1, runs: [{ text: 'Title <1>' }] },
      { kind: 'para' as const, runs: [{ text: 'Hello ' }, { text: 'world', bold: true }] },
      { kind: 'item' as const, depth: 0, ordered: false, number: 1, runs: [{ text: 'One' }] },
      { kind: 'item' as const, depth: 0, ordered: false, number: 2, runs: [{ text: 'Two' }] },
    ]
    const html = blocksToHtml(blocks)
    expect(html).toContain('<h1>Title &lt;1&gt;</h1>')
    expect(html).toContain('<p>Hello <strong>world</strong></p>')
    expect(html).toContain('<ul>\n<li>One</li>\n<li>Two</li>\n</ul>')
    const md = blocksToMarkdown(blocks)
    expect(md).toContain('# Title <1>')
    expect(md).toContain('Hello **world**')
    expect(md).toContain('- One')
  })

  it('evaluates IF (lazy), MEDIAN, PRODUCT, COUNTA, SQRT, FLOOR, CEIL, and CONCAT', () => {
    const grid = [
      ['10', '0', '20', '30', 'note'],
      ['=IF(B1=0, "safe", A1/B1)', '=IF(C1>=20, A1*2, 0)', '=MEDIAN(A1:D1)', '=PRODUCT(A1,C1)', '=COUNTA(A1:E1)'],
      ['=SQRT(16)', '=FLOOR(7.9, 2)', '=CEIL(7.1, 2)', '=CONCAT("R", "-", A1)', '=IF(1>2, 1/0, 42)'],
    ]
    expect(grid[1].map((_, c) => resolveCell(grid, 1, c))).toEqual(['safe', '20', '15', '200', '5'])
    expect(grid[2].map((_, c) => resolveCell(grid, 2, c))).toEqual(['4', '6', '8', 'R-10', '42'])
    expect(resolveCell([['=SQRT(-4)']], 0, 0)).toBe('#NUM!')
    expect(resolveCell([['=MEDIAN(A2:A2)']], 0, 0)).toBe('#NUM!')
  })

  it('decodes HTML entities into clean plain text', () => {
    expect(htmlToPlainText('<h1>R&amp;D &lt;Plan&gt;</h1><p>One&nbsp;two &quot;three&quot; &#39;four&#39;</p>'))
      .toBe('R&D <Plan>\nOne two "three" \'four\'')
  })

  it('ships complete starter template libraries for spreadsheets, presentations, docs, and letters', () => {
    expect(SPREADSHEET_TEMPLATES.length).toBeGreaterThanOrEqual(6)
    expect(PRESENTATION_TEMPLATES.length).toBeGreaterThanOrEqual(4)
    expect(DOCUMENT_TEMPLATES.length).toBeGreaterThanOrEqual(14)
    expect(Object.keys(LETTER_TEMPLATES).length).toBeGreaterThanOrEqual(8)
    for (const tpl of DOCUMENT_TEMPLATES) {
      expect(tpl.category.length).toBeGreaterThan(0)
      expect(tpl.content.length).toBeGreaterThan(40)
    }
  })
})
