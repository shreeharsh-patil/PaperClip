import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName } from 'pdf-lib'
import { flattenPdfForm, inspectPdfForm } from './pdf-form-core'

describe('PDF form filling', () => {
  it('reads and applies text, checkboxes and choice fields before flattening', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([400, 400])
    const form = doc.getForm()
    const text = form.createTextField('Name'); text.addToPage(page, { x: 20, y: 340, width: 200, height: 24 }); text.setText('Before')
    const checkbox = form.createCheckBox('Agree'); checkbox.addToPage(page, { x: 20, y: 300, width: 20, height: 20 })
    const choice = form.createDropdown('Choice'); choice.addOptions(['One', 'Two']); choice.select('One'); choice.addToPage(page, { x: 20, y: 260, width: 120, height: 24 })
    const original = await PDFDocument.load(await doc.save())
    const scan = inspectPdfForm(original)
    expect(scan.unsupported).toEqual([])
    expect(scan.fields.map(field => field.kind)).toEqual(['text', 'checkbox', 'select'])
    flattenPdfForm(original, scan.fields, { Name: 'After', Agree: true, Choice: 'Two' })
    const output = await PDFDocument.load(await original.save())
    expect(output.getForm().getFields()).toHaveLength(0)
    expect(output.getPageCount()).toBe(1)
  })

  it('detects XFA before pdf-lib can remove it', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.getForm()
    doc.catalog.AcroForm()?.set(PDFName.of('XFA'), doc.context.obj('xfa-data'))
    expect(inspectPdfForm(doc).unsupported).toEqual(['XFA forms'])
    expect(doc.catalog.AcroForm()?.has(PDFName.of('XFA'))).toBe(true)
  })
})
