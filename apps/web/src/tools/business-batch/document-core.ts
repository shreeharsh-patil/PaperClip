import { escapeHtml, plainTextDocument, sanitizeDocument } from '../../components/text-workspace/documents'
import { calcDocumentTotals, lineAmount } from './business-core'

export type Item = { id: number; description: string; qty: string; rate: string; date: string; category: string; ordered: string }
export type Layout = 'priced' | 'hours' | 'expense' | 'slip'
export type DocConfig = {
  title: string; prefix: string; layout: Layout; from: string; to: string; total: string; notes: string
  second?: string; secondDays?: number; reference?: string; tax: string; items: Partial<Item>[]
}
const services: Partial<Item>[] = [{ description: 'Design and development', qty: '1', rate: '1200' }, { description: 'Testing and launch', qty: '2', rate: '150' }]

export const documentKinds = {
  'invoice-generator': { title: 'Invoice', prefix: 'INV', layout: 'priced', from: 'From', to: 'Bill to', second: 'Due date', secondDays: 14, total: 'Total due', tax: '10', notes: 'Payment due within 14 days.', items: services },
  'receipt-generator': { title: 'Receipt', prefix: 'REC', layout: 'priced', from: 'Received by', to: 'Received from', total: 'Total paid', tax: '10', notes: 'Paid in full. Thank you for your business.', items: services },
  'quote-generator': { title: 'Quote', prefix: 'EST', layout: 'priced', from: 'From', to: 'Prepared for', second: 'Valid until', secondDays: 30, total: 'Estimated total', tax: '10', notes: 'Prices are valid until the date shown above.', items: services },
  'proforma-invoice': { title: 'Proforma invoice', prefix: 'PRO', layout: 'priced', from: 'Seller', to: 'Buyer', second: 'Valid until', secondDays: 30, total: 'Total', tax: '10', notes: 'This is not a tax invoice. A final invoice follows on delivery.', items: services },
  'bill-generator': { title: 'Bill', prefix: 'BILL', layout: 'priced', from: 'From', to: 'Customer', total: 'Total', tax: '0', notes: 'Thank you.', items: [{ description: 'Notebook', qty: '3', rate: '4.50' }, { description: 'Pen', qty: '10', rate: '1.20' }] },
  'purchase-order': { title: 'Purchase order', prefix: 'PO', layout: 'priced', from: 'Buyer', to: 'Supplier', second: 'Deliver by', secondDays: 14, reference: 'Supplier quote number', total: 'Order total', tax: '10', notes: 'Please quote the purchase order number on your invoice and delivery note.', items: [{ description: 'Office chair', qty: '4', rate: '180' }, { description: 'Desk lamp', qty: '4', rate: '35' }] },
  'credit-note': { title: 'Credit note', prefix: 'CN', layout: 'priced', from: 'From', to: 'Credit to', reference: 'Original invoice number', total: 'Total credit', tax: '10', notes: 'This amount is credited against the invoice shown above.', items: [{ description: 'Returned item', qty: '1', rate: '150' }] },
  'invoice-hours': { title: 'Invoice', prefix: 'INV', layout: 'hours', from: 'From', to: 'Bill to', second: 'Due date', secondDays: 14, total: 'Total due', tax: '0', notes: 'Payment due within 14 days.', items: [{ description: 'Planning workshop', qty: '3.5', rate: '80' }, { description: 'Development', qty: '7.25', rate: '80' }] },
  'expense-report': { title: 'Expense report', prefix: 'EXP', layout: 'expense', from: 'Employee', to: 'Submitted to', total: 'Total to reimburse', tax: '0', notes: 'Receipts attached.', items: [{ description: 'Train to client meeting', category: 'Travel', rate: '42.50' }, { description: 'Team lunch', category: 'Meals', rate: '63.20' }] },
  'packing-slip': { title: 'Packing slip', prefix: 'PS', layout: 'slip', from: 'Ship from', to: 'Ship to', reference: 'Order number', total: 'Units shipped', tax: '0', notes: 'Please check the contents and report any problem within 7 days.', items: [{ description: 'Ceramic mug, blue', ordered: '6', qty: '6' }, { description: 'Tea towel', ordered: '4', qty: '3' }] },
} satisfies Record<string, DocConfig>
export type DocumentKind = keyof typeof documentKinds
export const isDocumentKind = (id: string): id is DocumentKind => Object.hasOwn(documentKinds, id)

export type DocState = {
  number: string; date: string; second: string; reference: string; from: string; fromDetails: string; to: string; toDetails: string
  currency: string; tax: string; discount: string; notes: string; notesHtml?: string; items: Item[]
}

export const localDay = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const dayText = (iso: string) => iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const documentMoney = (symbol: string, n: number) => `${n < 0 ? '-' : ''}${symbol}${/[A-Za-z]$/.test(symbol) ? ' ' : ''}${format.format(Math.abs(n))}`

const parse = (raw: string) => /^(?:\d+\.?\d*|\.\d+)$/.test(raw.trim()) ? Number(raw) : NaN
const LIMIT = 1e9
export function documentErrors(layout: Layout, doc: DocState): string[] {
  const errors: string[] = []
  const check = (raw: string, name: string, max = LIMIT) => { const n = parse(raw); if (!Number.isFinite(n) || n > max) errors.push(`${name} must be a number from 0 to ${max.toLocaleString('en-US')}.`) }
  doc.items.forEach((item, i) => {
    const line = `Line ${i + 1}: `
    if (layout !== 'expense') check(item.qty, `${line}${layout === 'hours' ? 'hours' : 'quantity'}`)
    if (layout !== 'slip') check(item.rate, `${line}${layout === 'expense' ? 'amount' : 'rate'}`)
    else check(item.ordered, `${line}ordered quantity`)
  })
  if (layout === 'priced' || layout === 'hours') { check(doc.tax, 'Tax', 100); check(doc.discount, 'Discount', 100) }
  return errors
}
export const numericItems = (layout: Layout, items: Item[]) => items.map(i => ({ id: i.id, description: i.description, qty: layout === 'expense' ? 1 : parse(i.qty), rate: layout === 'slip' ? 0 : parse(i.rate) }))

export const richSection = (text: string, styled?: string) => styled ? sanitizeDocument(styled) : plainTextDocument(text)
export function documentHtml(kind: DocumentKind, doc: DocState): string {
  const config: DocConfig = documentKinds[kind], { layout } = config, esc = escapeHtml, cash = (n: number) => esc(documentMoney(doc.currency, n))
  const items = numericItems(layout, doc.items), totals = calcDocumentTotals(items, Number(doc.tax), Number(doc.discount))
  const head = { priced: ['Description', 'Qty', 'Rate', 'Amount'], hours: ['Date', 'Work', 'Hours', 'Rate', 'Amount'], expense: ['Date', 'Category', 'Description', 'Amount'], slip: ['Description', 'Ordered', 'Shipped', 'Still to ship'] }[layout]
  const text = { priced: 1, hours: 2, expense: 3, slip: 1 }[layout] // leading left-aligned columns
  const rows = doc.items.map((raw, i) => {
    const item = items[i], day = esc(dayText(raw.date)), name = esc(raw.description)
    if (layout === 'slip') return [name, esc(raw.ordered.trim()), esc(raw.qty.trim()), String(Math.max(0, Number((Number(raw.ordered) - item.qty).toPrecision(12))))]
    if (layout === 'expense') return [day, esc(raw.category), name, cash(lineAmount(item))]
    return [...(layout === 'hours' ? [day] : []), name, String(item.qty), cash(item.rate), cash(lineAmount(item))]
  })
  const cells = (tag: string, row: string[]) => `<tr>${row.map((c, i) => `<${tag}${i >= text ? ' class="n"' : ''}>${c}</${tag}>`).join('')}</tr>`
  const units = Number(items.reduce((sum, i) => sum + i.qty, 0).toPrecision(12)).toLocaleString('en-US')
  const line = (label: string, value: string, grand = false) => `<div${grand ? ' class="grand"' : ''}><span>${esc(label)}</span><span>${value}</span></div>`
  const party = (label: string, name: string, details: string) => `<div><small>${esc(label)}</small><strong>${esc(name)}</strong>${details.trim() ? `<div class="pre">${esc(details)}</div>` : ''}</div>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(config.title)} ${esc(doc.number)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:40px auto;padding:24px;color:#1b1b1a;overflow-wrap:anywhere}
.head{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #1b1b1a;padding-bottom:16px;margin-bottom:24px}.head>:last-child{text-align:right}
h1{margin:0;font-size:28px;letter-spacing:-.02em}.head p{margin:4px 0}.parties{display:grid;grid-template-columns:1fr 1fr;gap:24px}small{display:block;color:#555;margin-bottom:4px}.pre{white-space:pre-wrap}
table{width:100%;border-collapse:collapse;margin:24px 0}th,td{padding:10px;border-bottom:1px solid #d4cfc4;text-align:left;vertical-align:top}.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}tr{break-inside:avoid}
.totals{margin-left:auto;width:300px;max-width:100%;break-inside:avoid}.totals div{display:flex;justify-content:space-between;gap:16px;padding:6px 0}
.totals .grand{font-weight:800;font-size:18px;border-top:2px solid #1b1b1a;margin-top:6px;padding-top:10px}@media print{body{margin:0;padding:0;max-width:none}}</style></head>
<body><div class="head"><div><h1>${esc(config.title)}</h1><p>${esc(doc.number)}</p></div>
<div><p>Date: ${esc(dayText(doc.date))}</p>${config.second ? `<p>${esc(config.second)}: ${esc(dayText(doc.second))}</p>` : ''}${config.reference && doc.reference.trim() ? `<p>${esc(config.reference)}: ${esc(doc.reference)}</p>` : ''}</div></div>
<div class="parties">${party(config.from, doc.from, doc.fromDetails)}${party(config.to, doc.to, doc.toDetails)}</div>
<table><thead>${cells('th', head)}</thead><tbody>${rows.map(row => cells('td', row)).join('')}</tbody></table>
<div class="totals">${layout === 'slip' ? line(config.total, units, true) : `${layout === 'expense' ? '' : line('Subtotal', cash(totals.subtotal))}${totals.discount ? line(`Discount (${doc.discount}%)`, cash(-totals.discount)) : ''}${totals.tax ? line(`Tax (${doc.tax}%)`, cash(totals.tax)) : ''}${layout === 'hours' ? line('Total hours', units) : ''}${line(config.total, cash(totals.total), true)}`}</div>
${doc.notes.trim() ? `<section style="margin-top:28px;color:#555">${richSection(doc.notes, doc.notesHtml)}</section>` : ''}</body></html>`
}

export const fileSlug = (name: string, fallback: string) => name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || fallback
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
/** Opens the print dialog for a document. Returns an error message, or an empty string. */
export function printHtml(html: string): string {
  // "noopener" would make window.open return null, leaving nothing to print.
  const w = window.open('', '_blank')
  if (!w) return 'Your browser blocked the print window. Allow pop-ups for this site, or download the HTML file and print it.'
  w.opener = null
  w.document.write(html)
  w.document.close()
  w.focus()
  w.print()
  return ''
}
