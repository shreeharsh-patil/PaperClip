// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { documentErrors, documentHtml, documentKinds, fileSlug, printHtml, type DocConfig, type DocState, type DocumentKind } from './document-core'

const doc = (kind: DocumentKind, patch: Partial<DocState> = {}): DocState => ({
  number: 'N/1', date: '2026-12-25', second: '2027-01-08', reference: 'REF-9', from: 'A & Co', fromDetails: '1 Road\nTown', to: '<Bob>', toDetails: '', currency: '$', tax: '10', discount: '0', notes: '',
  items: (documentKinds[kind] as DocConfig).items.map((x, id) => ({ id, description: '', qty: '1', rate: '0', date: '2026-12-01', category: '', ordered: '1', ...x })), ...patch,
})
const page = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('business documents', () => {
  it('gives each document its own title and layout', () => {
    const titles = Object.keys(documentKinds).map(k => page(documentHtml(k as DocumentKind, doc(k as DocumentKind))).querySelector('h1')!.textContent)
    expect(titles).toEqual(['Invoice', 'Receipt', 'Quote', 'Proforma invoice', 'Bill', 'Purchase order', 'Credit note', 'Invoice', 'Expense report', 'Packing slip'])
    const slip = page(documentHtml('packing-slip', doc('packing-slip')))
    expect(slip.body.textContent).not.toContain('$')
    expect([...slip.querySelectorAll('tbody tr:last-child td')].map(x => x.textContent)).toEqual(['Tea towel', '4', '3', '1'])
  })
  it('totals timesheets and escapes names', () => {
    const invoice = page(documentHtml('invoice-hours', doc('invoice-hours', { tax: '20', discount: '10' })))
    expect(invoice.querySelector('.grand')!.textContent).toBe('Total due$928.80') // 10.75 h × 80 = 860, −10%, +20%
    expect(invoice.querySelector('.parties')!.textContent).toContain('<Bob>')
  })
  it('blocks export of invalid numbers', () => {
    const bad = doc('invoice-generator', { tax: '' })
    bad.items[0].qty = '-2'
    expect(documentErrors('priced', bad)).toHaveLength(2)
    expect(fileSlug('INV/2026 01', 'x')).toBe('inv-2026-01')
    expect(fileSlug('../', 'x')).toBe('x')
  })
  it('prints through a real window handle and reports a blocked pop-up', () => {
    const w = { document: { write: vi.fn(), close: vi.fn() }, focus: vi.fn(), print: vi.fn(), opener: {} }
    const open = vi.spyOn(window, 'open').mockReturnValue(w as unknown as Window)
    expect(printHtml('<p>x</p>')).toBe('')
    expect(open.mock.calls[0][2]).toBeUndefined() // noopener would yield null
    expect(w.print).toHaveBeenCalledOnce()
    open.mockReturnValue(null)
    expect(printHtml('')).toMatch(/pop-ups/)
    open.mockRestore()
  })
})
