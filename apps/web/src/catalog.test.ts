import { describe, expect, it } from 'vitest'
import { catalog } from './catalog'
import { inspectIntakeFile, suggestIntake } from './intake'

describe('tool catalogue', () => {
  it('has one real, distinct description per tool', () => {
    expect(new Set(catalog.map(t => t.id)).size).toBe(catalog.length)
    expect(catalog.filter(t => /runs 100%|zero uploads/i.test(t.desc) || t.desc.length < 12).map(t => t.id)).toEqual([])
  })
  it('lists file types in lower case, because dropped files are matched exactly', () => {
    expect(catalog.filter(t => t.formats.some(f => f !== f.toLowerCase())).map(t => t.id)).toEqual([])
  })
  it('offers the converter for a Word file rather than treating it as a ZIP', async () => {
    const file = new File([Uint8Array.from([80, 75, 3, 4, 0, 0])], 'letter.docx')
    const tools = suggestIntake(catalog, [await inspectIntakeFile(file, 1)])
    expect(tools.map(t => t.id)).toContain('docx-to-pdf')
  })
})
