import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { openPdf } from './pdfjs-open'
import { loadPdf, pdfErrorMessage } from './pdf-errors'
import { listColorSpaces, listFonts, pageSizes, sizeBreakdown, structureSummary, versionInfo } from './pdf-inspect-core'
import { countWords, diffWords, pageText, type WordChange } from './pdf-text'
import { baseName, bytesOf, count, downloadBytes, FilePicker, kib, Notice, Stats, Table, useFiles } from './pdf-ui'

type Report = { stats?: [string, string][]; note?: string; tables?: { label: string; head: string[]; rows: string[][] }[]; attachments?: { name: string; bytes: Uint8Array }[]; changes?: { page: number; words: WordChange[] }[] }
const pagesLabel = (pages: number[]) => {
  const parts: string[] = []
  for (let i = 0; i < pages.length;) { let j = i; while (pages[j + 1] === pages[j] + 1) j++; parts.push(i === j ? `${pages[i]}` : `${pages[i]}–${pages[j]}`); i = j + 1 }
  return parts.join(', ')
}
const mm = (points: number) => (points / 72 * 25.4).toFixed(0)

async function pageImage(doc: PDFDocumentProxy, number: number) {
  const page = await doc.getPage(number)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: 420 / Math.max(base.width, base.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport }).promise
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = canvas.height = 0
  return image
}

async function compare(first: PDFDocumentProxy, second: PDFDocumentProxy, live: () => boolean, progress: (text: string) => void): Promise<Report> {
  const total = Math.max(first.numPages, second.numPages), checked = Math.min(total, 200)
  const rows: string[][] = [], changes: NonNullable<Report['changes']> = []
  let different = 0
  for (let n = 1; n <= checked && live(); n++) {
    progress(`Comparing page ${n} of ${checked}…`)
    if (n > first.numPages || n > second.numPages) { rows.push([String(n), n > first.numPages ? 'Only in second PDF' : 'Only in first PDF', '—', '—', '—']); different++; continue }
    const [a, b] = await Promise.all([first, second].map(async doc => pageText((await (await doc.getPage(n)).getTextContent()).items)))
    const words = diffWords(a, b)
    const tally = (kind: WordChange['kind']) => words.filter(change => change.kind === kind).reduce((sum, change) => sum + change.text.split(' ').length, 0)
    const [x, y] = [await pageImage(first, n), await pageImage(second, n)]
    let visual = 'Different page size'
    let changed = 0
    if (x.width === y.width && x.height === y.height) {
      for (let i = 0; i < x.data.length; i += 4) if (Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2])) > 40) changed++
      const share = changed / (x.width * x.height) * 100
      visual = changed ? `${share < .01 ? '<0.01' : share.toFixed(2)}%` : 'None'
    } else changed = 1
    const added = tally('added'), removed = tally('removed')
    if (added || removed) changes.push({ page: n, words })
    if (added || removed || changed) different++
    rows.push([String(n), added || removed || changed ? 'Changed' : 'Same', String(added), String(removed), visual])
  }
  return {
    stats: [['First PDF', count(first.numPages, 'page')], ['Second PDF', count(second.numPages, 'page')], ['Pages that differ', `${different} of ${checked}`]],
    note: different ? checked < total ? `Only the first ${checked} pages were compared.` : undefined : 'No differences found in the text or appearance of these pages.',
    tables: [{ label: 'Page comparison', head: ['Page', 'Result', 'Words added', 'Words removed', 'Area changed'], rows }], changes,
  }
}

async function inspect(toolId: string, files: File[], live: () => boolean, progress: (text: string) => void): Promise<Report> {
  if (toolId === 'pdf-page-counter') {
    const rows: string[][] = []
    let total = 0
    for (const file of files) {
      const task = openPdf(await bytesOf(file))
      try { const pages = (await task.promise).numPages; total += pages; rows.push([file.name, String(pages)]) }
      catch (cause) { if (files.length === 1) throw cause; rows.push([file.name, pdfErrorMessage(cause)]) }
      finally { await task.destroy() }
    }
    return { stats: [[files.length > 1 ? 'Total pages' : 'Page count', String(total)], ['File size', kib(files.reduce((sum, file) => sum + file.size, 0))]], tables: files.length > 1 ? [{ label: 'Pages per file', head: ['File', 'Pages'], rows }] : undefined }
  }
  const file = files[0], bytes = await bytesOf(file)
  if (['pdf-inspector', 'pdf-word-counter', 'pdf-attachments', 'pdf-compare'].includes(toolId)) {
    const task = openPdf(bytes.slice())
    const other = toolId === 'pdf-compare' ? openPdf(await bytesOf(files[1])) : undefined
    try {
      const doc = await task.promise
      if (other) return await compare(doc, await other.promise, live, progress)
      if (toolId === 'pdf-inspector') {
        const { info } = await doc.getMetadata() as { info: Record<string, unknown> }
        const value = (name: string) => typeof info[name] === 'string' && info[name] ? String(info[name]) : 'Not set'
        const date = (name: string) => {
          const match = /^D?:?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?/.exec(value(name))
          return match ? `${match[1]}-${match[2] ?? '01'}-${match[3] ?? '01'}${match[4] ? ` ${match[4]}:${match[5] ?? '00'}` : ''}` : value(name)
        }
        const view = (await doc.getPage(1)).getViewport({ scale: 1 })
        const custom = info.Custom && typeof info.Custom === 'object' ? Object.entries(info.Custom).map(([name, item]): [string, string] => [name, String(item)]) : []
        return { stats: [['File name', file.name], ['File size', kib(file.size)], ['Page count', String(doc.numPages)], ['First page size', `${Math.round(view.width)} × ${Math.round(view.height)} pt`],
          ...['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer'].map((name): [string, string] => [name, value(name)]), ['Created', date('CreationDate')], ['Modified', date('ModDate')], ...custom] }
      }
      if (toolId === 'pdf-attachments') {
        const found = new Map<string, { name: string; bytes: Uint8Array }>()
        // PDF.js lists names first and hands over each file's bytes on request.
        const add = async (id: string | undefined, name: string | undefined) => {
          const content = id ? await doc.getAttachmentContent(id) as Uint8Array | null : null
          if (content) found.set(`${name}/${content.length}`, { name: name || 'attachment', bytes: content })
        }
        for (const [id, item] of await doc.getAttachments() ?? []) await add(id, (item as { filename?: string }).filename || id)
        for (let n = 1; n <= doc.numPages && live(); n++) for (const note of await (await doc.getPage(n)).getAnnotations()) if (note.fileId) await add(note.fileId, note.file?.filename)
        return { stats: [['Attachments', String(found.size)]], attachments: [...found.values()], note: found.size ? 'Open attachments only if you trust where the PDF came from.' : 'This PDF has no embedded files.' }
      }
      let words = 0, characters = 0, solid = 0, empty = 0
      const rows: string[][] = []
      for (let n = 1; n <= doc.numPages && live(); n++) {
        progress(`Reading page ${n} of ${doc.numPages}…`)
        const page = await doc.getPage(n), text = pageText((await page.getTextContent()).items)
        const own = countWords(text)
        if (!text) empty++
        words += own; characters += [...text.replace(/\n/g, '')].length; solid += [...text.replace(/\s/g, '')].length
        rows.push([String(n), own.toLocaleString()]); page.cleanup()
      }
      return { stats: [['Words', words.toLocaleString()], ['Characters', characters.toLocaleString()], ['Without spaces', solid.toLocaleString()], ['Pages', String(doc.numPages)], ['Reading time', words ? `${Math.max(1, Math.round(words / 230))} min` : '—']],
        note: empty ? `${count(empty, 'page')} had no embedded text. Scanned pages cannot be counted without OCR.` : undefined, tables: [{ label: 'Words per page', head: ['Page', 'Words'], rows }] }
    } finally { await task.destroy(); await other?.destroy() }
  }
  const doc = await loadPdf(bytes)
  if (toolId === 'pdf-page-dimensions') {
    const sizes = pageSizes(doc), kinds = new Set(sizes.map(size => `${Math.round(size.width)}x${Math.round(size.height)}`)).size
    return { stats: [['Pages', String(sizes.length)], ['Different sizes', String(kinds)], ['First page', `${mm(sizes[0].width)} × ${mm(sizes[0].height)} mm`], ['Orientation', new Set(sizes.map(size => size.orientation)).size > 1 ? 'Mixed' : sizes[0].orientation]],
      tables: [{ label: 'Page sizes', head: ['Page', 'Points', 'Millimetres', 'Paper', 'Orientation', 'Rotation'], rows: sizes.map(size => [String(size.page), `${+size.width.toFixed(1)} × ${+size.height.toFixed(1)}`, `${mm(size.width)} × ${mm(size.height)}`, size.paper, size.orientation, `${size.rotation}°`]) }] }
  }
  if (toolId === 'pdf-version') return { stats: versionInfo(doc, bytes) }
  if (toolId === 'pdf-structure') return { stats: structureSummary(doc, bytes) }
  if (toolId === 'pdf-size-analyzer') {
    const parts = sizeBreakdown(doc, file.size)
    return { stats: [['File size', kib(file.size)], ['Per page', kib(file.size / doc.getPageCount())], ['Largest part', parts[0].name]],
      tables: [{ label: 'What takes up space', head: ['Part', 'Items', 'Size', 'Share'], rows: parts.map(part => [part.name, part.count ? String(part.count) : '—', kib(part.bytes), `${(part.bytes / file.size * 100).toFixed(1)}%`]) }] }
  }
  if (toolId === 'pdf-fonts') {
    const fonts = listFonts(doc), missing = fonts.filter(font => font.embedded === 'No').length
    return { stats: [['Fonts', String(fonts.length)], ['Not embedded', String(missing)]], note: !fonts.length ? 'No fonts are used. The pages may be scans or drawings.' : missing ? 'Fonts that are not embedded are replaced by whatever each viewer has.' : undefined,
      tables: fonts.length ? [{ label: 'Fonts', head: ['Font', 'Type', 'Embedded', 'Encoding', 'Pages'], rows: fonts.map(font => [font.name, font.type, font.embedded, font.encoding, pagesLabel(font.pages)]) }] : undefined }
  }
  const spaces = listColorSpaces(doc)
  return { stats: [['Color spaces', String(new Set(spaces.map(use => use.space)).size)], ['Uses CMYK or spot color', spaces.some(use => /CMYK|Separation|DeviceN/.test(use.space)) ? 'Yes' : 'No']],
    note: spaces.length ? undefined : 'No explicit colors were found, so everything prints in the default black.', tables: spaces.length ? [{ label: 'Color spaces', head: ['Color space', 'Used for', 'Pages'], rows: spaces.map(use => [use.space, use.where, pagesLabel(use.pages)]) }] : undefined }
}

export default function PdfInspectPanel({ toolId, files: incoming }: { toolId: string; files?: File[] }) {
  const [report, setReport] = useState<Report>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [files, setFiles] = useFiles(incoming, () => { setReport(undefined); setStatus(''); setError('') })
  const run = useRef(0)
  const comparing = toolId === 'pdf-compare'

  useEffect(() => {
    const id = ++run.current, live = () => id === run.current
    if (!files.length || comparing && files.length < 2) return
    setStatus('Reading your PDF…')
    inspect(toolId, files, live, text => { if (live()) setStatus(text) }).then(
      next => { if (live()) { setReport(next); setStatus('') } },
      cause => { if (live()) { setError(pdfErrorMessage(cause)); setStatus('') } })
    return () => { run.current++ }
  }, [toolId, files, comparing])

  return <div className="form-stack">
    {comparing ? <>
      <FilePicker label="First PDF" files={files.slice(0, 1)} onPick={([file]) => setFiles([file, ...files.slice(1, 2)])} />
      <FilePicker label="Second PDF" files={files.slice(1, 2)} onPick={([file]) => { if (files[0]) setFiles([files[0], file]); else setError('Choose the first PDF before the second.') }} />
      <p className="muted">Compares the embedded text and the rendered look of each page, matched by page number.</p>
    </> : <FilePicker label={toolId === 'pdf-page-counter' ? 'Choose PDF files' : 'Choose a PDF file'} multiple={toolId === 'pdf-page-counter'} files={files} onPick={setFiles} />}
    <Notice error={error} status={status} />
    {report?.stats && <Stats rows={report.stats} />}
    {report?.note && <p className="muted">{report.note}</p>}
    {report?.tables?.map(table => <Table key={table.label} {...table} />)}
    {!!report?.attachments?.length && <ul className="form-stack" aria-label="Attachments" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{report.attachments.map((item, i) => <li key={i} className="button-row"><button type="button" className="button" onClick={() => downloadBytes(item.bytes, item.name.replace(/[\\/]/g, '-'), 'application/octet-stream')}><Download size={14} aria-hidden /> {item.name}</button><span className="muted">{kib(item.bytes.length)}</span></li>)}</ul>}
    {report?.changes?.map(change => <details key={change.page}><summary>Text changes on page {change.page}</summary>
      <p style={{ lineHeight: 1.7, overflowWrap: 'anywhere' }}>{change.words.map((part, i) => part.kind === 'added' ? <ins key={i} style={{ color: 'var(--success)' }}>{part.text} </ins> : part.kind === 'removed' ? <del key={i} style={{ color: 'var(--danger)' }}>{part.text} </del> : <span key={i}>{part.text.length > 160 ? `${part.text.slice(0, 70)} … ${part.text.slice(-70)}` : part.text} </span>)}</p></details>)}
    {report?.stats && files[0] && !comparing && <div className="button-row"><button type="button" className="button" onClick={() => {
      const quote = (cell: string) => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
      const lines = [...(report.stats ?? []), ...(report.tables ?? []).flatMap(table => [[], table.head, ...table.rows])]
      downloadBytes(new TextEncoder().encode(`\ufeff${lines.map(row => row.map(quote).join(',')).join('\r\n')}`), `${baseName(files[0].name)}-report.csv`, 'text/csv')
    }}><Download size={14} aria-hidden /> Download report CSV</button></div>}
  </div>
}
