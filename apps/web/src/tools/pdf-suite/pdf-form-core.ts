import { PDFButton, PDFCheckBox, PDFDocument, PDFDropdown, PDFName, PDFOptionList, PDFRadioGroup, PDFSignature, PDFTextField } from 'pdf-lib'

export type FormValue = string | boolean
export type FormControl = { name: string; kind: 'text' | 'checkbox' | 'select' | 'radio'; value: FormValue; choices?: string[]; readOnly: boolean; maxLength?: number; multiline?: boolean }
export type FormScan = { fields: FormControl[]; unsupported: string[] }

export function inspectPdfForm(document: PDFDocument): FormScan {
  // Calling getForm() removes XFA automatically in pdf-lib, so inspect first.
  if (document.catalog.AcroForm()?.has(PDFName.of('XFA'))) return { fields: [], unsupported: ['XFA forms'] }
  const fields: FormControl[] = []
  const unsupported: string[] = []
  for (const field of document.getForm().getFields()) {
    const name = field.getName()
    const readOnly = field.isReadOnly()
    if (field instanceof PDFTextField) {
      if (field.isRichFormatted()) { unsupported.push(`${name} (rich text)`); continue }
      fields.push({ name, kind: 'text', value: field.getText() ?? '', readOnly, maxLength: field.getMaxLength(), multiline: field.isMultiline() })
    } else if (field instanceof PDFCheckBox) {
      fields.push({ name, kind: 'checkbox', value: field.isChecked(), readOnly })
    } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
      if (field.isMultiselect()) { unsupported.push(`${name} (multiple selections)`); continue }
      fields.push({ name, kind: 'select', value: field.getSelected()[0] ?? '', choices: field.getOptions(), readOnly })
    } else if (field instanceof PDFRadioGroup) {
      fields.push({ name, kind: 'radio', value: field.getSelected() ?? '', choices: field.getOptions(), readOnly })
    } else if (!(field instanceof PDFButton)) {
      // Buttons hold no value; flattening keeps how they look.
      unsupported.push(`${name} (${field instanceof PDFSignature ? 'signature' : 'unknown type'})`)
    }
  }
  return { fields, unsupported }
}

export function flattenPdfForm(document: PDFDocument, fields: FormControl[], values: Record<string, FormValue>) {
  const scan = inspectPdfForm(document)
  if (scan.unsupported.length) throw new Error(`This document contains unsupported form fields: ${scan.unsupported.join(', ')}.`)
  const form = document.getForm()
  for (const control of fields) {
    const value = values[control.name] ?? control.value
    if (control.readOnly || value === control.value) continue
    const field = form.getField(control.name)
    if (field instanceof PDFTextField && typeof value === 'string') field.setText(value)
    else if (field instanceof PDFCheckBox && typeof value === 'boolean') value ? field.check() : field.uncheck()
    else if ((field instanceof PDFDropdown || field instanceof PDFOptionList) && typeof value === 'string') value ? field.select(value) : field.clear()
    else if (field instanceof PDFRadioGroup && typeof value === 'string') value ? field.select(value) : field.clear()
    else throw new Error(`Could not update form field ${control.name}.`)
  }
  // Page copies do not retain a document-level AcroForm; bake its appearances
  // before rearranging pages so filled values stay visible in the export.
  if (fields.length) form.flatten()
}
