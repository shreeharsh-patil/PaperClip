import { zipSync } from 'fflate'
import { escapeXml } from '../pdf-suite/rich-doc'
import { createFormulaMemo, indexToColLabel, resolveCell } from './core'

export type XlsxSheet = {
  name: string
  rows: string[][]
  /** Bold + shaded first row. Defaults to true. */
  headerRow?: boolean
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

function sanitizeSheetName(raw: string, used: Set<string>, fallbackIdx: number): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || `Sheet ${fallbackIdx + 1}`
  let candidate = cleaned
  let suffix = 2
  while (used.has(candidate.toLowerCase())) {
    const tail = ` ${suffix++}`
    candidate = cleaned.slice(0, 31 - tail.length) + tail
  }
  used.add(candidate.toLowerCase())
  return candidate
}

const isPlainNumber = (raw: string): number | null => {
  const trimmed = raw.trim()
  if (!trimmed || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null
  const num = Number(trimmed)
  return Number.isFinite(num) ? num : null
}

/**
 * Generates a real OOXML `.xlsx` workbook (styles, multiple sheets, column widths,
 * and live Excel formulas with cached values) using zero external dependencies.
 */
export function createXlsx(sheets: XlsxSheet[]): Uint8Array {
  if (!sheets.length) throw new Error('Add at least one sheet before exporting.')
  const usedNames = new Set<string>()
  const normalized = sheets.map((sheet, idx) => ({
    name: sanitizeSheetName(sheet.name, usedNames, idx),
    rows: sheet.rows,
    headerRow: sheet.headerRow !== false,
  }))

  const files: Record<string, string> = {}
  const overrides: string[] = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
  ]
  const workbookRels: string[] = []
  const sheetEntries: string[] = []

  normalized.forEach((sheet, idx) => {
    const n = idx + 1
    overrides.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    workbookRels.push(`<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`)
    sheetEntries.push(`<sheet name="${escapeXml(sheet.name)}" sheetId="${n}" r:id="rId${n}"/>`)

    const memo = createFormulaMemo()
    const maxCols = Math.max(1, ...sheet.rows.map(r => r.length))
    const colWidths = Array.from({ length: maxCols }, (_, c) => {
      let maxLen = 8
      for (let r = 0; r < Math.min(sheet.rows.length, 300); r++) {
        const raw = sheet.rows[r]?.[c] ?? ''
        const val = raw.startsWith('=') ? resolveCell(sheet.rows, r, c, memo) : raw
        maxLen = Math.max(maxLen, val.length + 2)
      }
      return Math.min(48, Math.max(10, maxLen * 1.15))
    })
    const colsXml = `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols>`

    const rowsXml = sheet.rows.map((row, r) => {
      const styleId = sheet.headerRow && r === 0 ? 1 : 0
      const cellsXml = row.map((raw, c) => {
        const ref = `${indexToColLabel(c)}${r + 1}`
        if (raw.startsWith('=')) {
          const formula = raw.slice(1).trim()
          const evaluated = resolveCell(sheet.rows, r, c, memo)
          const num = isPlainNumber(evaluated)
          if (num !== null) {
            return `<c r="${ref}" s="${styleId}"><f>${escapeXml(formula)}</f><v>${num}</v></c>`
          }
          return `<c r="${ref}" s="${styleId}" t="str"><f>${escapeXml(formula)}</f><v>${escapeXml(evaluated)}</v></c>`
        }
        if (raw === '') {
          return styleId ? `<c r="${ref}" s="${styleId}"/>` : ''
        }
        const num = isPlainNumber(raw)
        if (num !== null) {
          return `<c r="${ref}" s="${styleId}"><v>${num}</v></c>`
        }
        return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(raw)}</t></is></c>`
      }).filter(Boolean).join('')
      return `<row r="${r + 1}">${cellsXml}</row>`
    }).join('')

    const lastRef = `${indexToColLabel(maxCols - 1)}${Math.max(1, sheet.rows.length)}`
    files[`xl/worksheets/sheet${n}.xml`] =
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${lastRef}"/>${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`
  })

  workbookRels.push(`<Relationship Id="rId${normalized.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`)

  files['[Content_Types].xml'] =
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`

  files['_rels/.rels'] =
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'

  files['xl/workbook.xml'] =
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries.join('')}</sheets></workbook>`

  files['xl/_rels/workbook.xml.rels'] =
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels.join('')}</Relationships>`

  // Minimal valid OOXML stylesheet: style 0 = regular bordered cell, style 1 = bold shaded header cell
  files['xl/styles.xml'] =
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<fonts count="2">'
    + '<font><sz val="11"/><color rgb="FF14161A"/><name val="Calibri"/></font>'
    + '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>'
    + '</fonts>'
    + '<fills count="3">'
    + '<fill><patternFill patternType="none"/></fill>'
    + '<fill><patternFill patternType="gray125"/></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FFE6ECFD"/><bgColor indexed="64"/></patternFill></fill>'
    + '</fills>'
    + '<borders count="2">'
    + '<border><left/><right/><top/><bottom/><diagonal/></border>'
    + '<border><left style="thin"><color rgb="FFD0D5DD"/></left><right style="thin"><color rgb="FFD0D5DD"/></right><top style="thin"><color rgb="FFD0D5DD"/></top><bottom style="thin"><color rgb="FFB0B7C3"/></bottom><diagonal/></border>'
    + '</borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="2">'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>'
    + '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
    + '</cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>'

  const encoder = new TextEncoder()
  const zipped: Record<string, Uint8Array> = {}
  for (const [path, xml] of Object.entries(files)) zipped[path] = encoder.encode(XML + xml)
  return zipSync(zipped)
}
