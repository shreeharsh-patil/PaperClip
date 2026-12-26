import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { xlsxToSheets } from '../pdf-suite/office-read'
import { createPptx, DECK_THEMES } from '../pdf-suite/pptx-write'
import { createXlsx } from './xlsx-write'

const readUtf8 = (files: Record<string, Uint8Array>, path: string) => {
  const entry = files[path]
  if (!entry) throw new Error(`Missing zip entry: ${path}`)
  return new TextDecoder().decode(entry)
}

describe('office-suite OOXML writers', () => {
  it('writes a multi-sheet XLSX workbook with unique sanitized names, live formulas, and cached values', async () => {
    const bytes = createXlsx([
      {
        name: 'Sales:Q1/Q2*Report?WithVeryLongSheetNameHere',
        rows: [
          ['Item', 'Qty', 'Price', 'Total'],
          ['Widget <A>', '3', '25', '=B2*C2'],
          ['Gadget & Co', '2', '40.5', '=B3*C3'],
          ['Grand Total', '=SUM(B2:B3)', '', '=SUM(D2:D3)'],
        ],
      },
      {
        name: 'Sales:Q1/Q2*Report?WithVeryLongSheetNameHere',
        rows: [['Note'], ['Second sheet']],
      },
    ])

    const files = unzipSync(bytes)
    expect(files['xl/workbook.xml']).toBeDefined()
    expect(files['xl/styles.xml']).toBeDefined()

    const wbXml = readUtf8(files, 'xl/workbook.xml')
    expect(wbXml).not.toContain('Sales:Q1/Q2*Report')
    const sheetNames = [...wbXml.matchAll(/name="([^"]+)"/g)].map(m => m[1])
    expect(sheetNames).toHaveLength(2)
    expect(sheetNames[0]).not.toBe(sheetNames[1])
    expect(sheetNames[0]!.length).toBeLessThanOrEqual(31)

    const sheet1Xml = readUtf8(files, 'xl/worksheets/sheet1.xml')
    expect(sheet1Xml).toContain('<f>B2*C2</f><v>75</v>')
    expect(sheet1Xml).toContain('<f>SUM(D2:D3)</f><v>156</v>')
    expect(sheet1Xml).toContain('Widget &lt;A&gt;')
    expect(sheet1Xml).toContain('Gadget &amp; Co')
    expect(sheet1Xml).toContain('s="1"')

    const parsed = await xlsxToSheets(bytes)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]!.rows[1]).toEqual(['Widget <A>', '3', '25', '75'])
    expect(parsed[0]!.rows[2]).toEqual(['Gadget & Co', '2', '40.5', '81'])
    expect(parsed[0]!.rows[3]).toEqual(['Grand Total', '5', '', '156'])
    expect(parsed[1]!.rows[1]).toEqual(['Second sheet'])
  })

  it('rejects empty sheet lists in createXlsx', () => {
    expect(() => createXlsx([])).toThrow(/at least one sheet/i)
  })

  it('writes themed PPTX decks with cover, bullets, two-column, quote layouts and speaker notes', () => {
    const theme = DECK_THEMES.find(t => t.id === 'midnight')!
    const bytes = createPptx([
      { title: 'Deck Cover', subtitle: 'Q4 Summary', layout: 'cover', notes: 'Opening note' },
      { title: 'Highlights', bullets: ['Alpha', 'Beta'], layout: 'bullets' },
      { title: 'Compare', bullets: ['Left A'], bulletsRight: ['Right B'], layout: 'two-column' },
      { title: 'Build simple tools', bullets: ['— Team'], layout: 'quote' },
    ], theme)

    const files = unzipSync(bytes)
    const themeXml = readUtf8(files, 'ppt/theme/theme1.xml')
    expect(themeXml).toContain(`val="${theme.bg}"`)
    expect(themeXml).toContain(`val="${theme.accent}"`)

    const s1 = readUtf8(files, 'ppt/slides/slide1.xml')
    expect(s1).toContain('Deck Cover')
    expect(s1).toContain('Q4 Summary')
    expect(s1).toContain(`<a:srgbClr val="${theme.bg}"/>`)

    const s3 = readUtf8(files, 'ppt/slides/slide3.xml')
    expect(s3).toContain('Left A')
    expect(s3).toContain('Right B')

    const s4 = readUtf8(files, 'ppt/slides/slide4.xml')
    expect(s4).toContain('Build simple tools')
    expect(s4).toContain('— Team')

    const note1 = readUtf8(files, 'ppt/notesSlides/notesSlide1.xml')
    expect(note1).toContain('Opening note')
  })
})
