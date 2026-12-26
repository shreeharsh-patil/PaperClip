import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { TextField } from '../../components/text-workspace/TextField'
import { parseCsv } from '../data/data-core'
import { docxToBlocks, pptxToSlides, xlsxToSheets } from './office-read'
import { createPdfFromTables } from './pdf-suite-core'
import { blocksToPdf, htmlToBlocks, markdownToBlocks, plainToBlocks, runsText, type Block } from './rich-doc'
import { baseName, bytesOf, count, downloadBytes, FilePicker, kib, Notice, useFiles } from './pdf-ui'

const SAMPLE: Record<string, string> = {
  'text-to-pdf': 'Meeting notes\n\nEvery line and space is kept as you type it.',
  'markdown-to-pdf': '# Project update\n\nThe **first release** is ready for review.\n\n- Text is reflowed onto A4 pages\n- Headings, lists, tables and code are kept\n\n| Item | Status |\n| --- | --- |\n| Export | Done |',
  'html-to-pdf': '<h1>Project update</h1>\n<p>The <strong>first release</strong> is ready for review.</p>\n<ul>\n  <li>Headings and lists</li>\n  <li>Tables and code</li>\n</ul>',
}
const OFFICE: Record<string, { label: string; accept: string; note: string }> = {
  'docx-to-pdf': { label: 'Choose DOCX file', accept: '.docx', note: 'Keeps headings, lists, tables, bold and italic text, and PNG or JPEG pictures. The document is laid out again on A4, so its fonts, columns, headers and exact page breaks are not reproduced.' },
  'pptx-to-pdf': { label: 'Choose PPTX file', accept: '.pptx', note: 'Exports the words on each slide, one slide per page. Slide designs, pictures and charts are not reproduced.' },
  'excel-to-pdf': { label: 'Choose XLSX / CSV file', accept: '.xlsx,.csv,.tsv', note: 'Exports the visible cells of every sheet. Cell colours, merged cells and charts are not reproduced.' },
}
const TEXT_ACCEPT: Record<string, string> = { 'text-to-pdf': '.txt,.log,.md,text/plain', 'markdown-to-pdf': '.md,.markdown,.txt', 'html-to-pdf': '.html,.htm' }

export default function PdfCreatePanel({ toolId, files: incoming }: { toolId: string; files?: File[] }) {
  const office = OFFICE[toolId]
  const [text, setText] = useState(SAMPLE[toolId] ?? '')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [files, setFiles] = useFiles(incoming, () => { setStatus(''); setError('') })
  const source = office ? undefined : files[0]
  useEffect(() => {
    if (!source) return
    let current = true
    void source.text().then(value => { if (current) setText(value) }, () => { if (current) setError('Could not read that file.') })
    return () => { current = false }
  }, [source])

  const run = async () => {
    if (running.current) return
    running.current = true; setBusy(true); setError(''); setStatus('Creating your PDF…')
    try {
      const file = files[0]
      if (office && !file) throw new Error(`${office.label.replace(' file', '')} file first.`.replace('Choose', 'Choose a'))
      let result: { bytes: Uint8Array; pages: number; images: boolean }
      if (toolId === 'excel-to-pdf') {
        const sheets = /\.xlsx$/i.test(file.name) ? await xlsxToSheets(await bytesOf(file))
          : /\.xls$/i.test(file.name) ? (() => { throw new Error('Old .xls workbooks cannot be read here. Save the file as .xlsx and try again.') })()
            : [{ name: '', rows: parseCsv(await file.text(), /\.tsv$/i.test(file.name) ? '\t' : ',') }]
        result = await createPdfFromTables(sheets, baseName(file.name))
      } else {
        let blocks: Block[]
        if (toolId === 'docx-to-pdf') {
          blocks = await docxToBlocks(await bytesOf(file))
          if (!blocks.length) throw new Error('This document has no text or pictures to export.')
        } else if (toolId === 'pptx-to-pdf') {
          blocks = (await pptxToSlides(await bytesOf(file))).flatMap((slide, i): Block[] => [
            ...(i ? [{ kind: 'break' } as Block] : []), { kind: 'heading', level: 1, runs: [{ text: slide.title || `Slide ${i + 1}` }] },
            ...slide.lines.map((line): Block => ({ kind: 'item', runs: [{ text: line }], depth: 0, ordered: false, number: 1 })),
          ])
        } else blocks = toolId === 'html-to-pdf' ? htmlToBlocks(text) : toolId === 'markdown-to-pdf' ? markdownToBlocks(text) : plainToBlocks(text)
        const heading = blocks.find(block => block.kind === 'heading')
        result = await blocksToPdf(blocks, heading?.kind === 'heading' ? runsText(heading.runs) : file ? baseName(file.name) : 'Document')
      }
      const name = `${file ? baseName(file.name) : toolId.replace('-to-pdf', '')}.pdf`
      downloadBytes(result.bytes, name)
      setStatus(`Saved ${name} (${count(result.pages, 'page')}, ${kib(result.bytes.length)}).${result.images ? ' Text in scripts the built-in PDF fonts lack was drawn as pictures, so it cannot be selected.' : ''}`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create PDF.'); setStatus('') }
    finally { running.current = false; setBusy(false) }
  }
  return <div className="form-stack">
    {office ? <FilePicker label={office.label} accept={office.accept} files={files} onPick={setFiles} /> : <>
      <FilePicker label="Open a file (optional)" accept={TEXT_ACCEPT[toolId]} files={files} onPick={setFiles} />
      <TextField label="Source content" format={toolId === 'html-to-pdf' ? 'html' : toolId === 'markdown-to-pdf' ? 'markdown' : 'prose'} rows={10} value={text} onValueChange={value => { setText(value); setStatus(''); setError('') }} />
    </>}
    <p className="muted">{office?.note ?? (toolId === 'html-to-pdf' ? 'Keeps headings, lists, tables, emphasis and code. CSS, scripts and pictures are ignored.' : toolId === 'markdown-to-pdf' ? 'Creates a real text PDF on A4 with headings, lists, tables, quotes and code.' : 'Creates a real text PDF on A4. Lines and spaces are kept as typed.')}</p>
    <div className="button-row"><button type="button" className="button button-primary" disabled={busy} onClick={() => void run()}><Download size={15} aria-hidden /> {busy ? 'Creating…' : 'Export PDF'}</button></div>
    <Notice error={error} status={status} />
  </div>
}
