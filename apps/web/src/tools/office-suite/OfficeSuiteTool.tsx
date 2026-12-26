import { useEffect, useMemo, useRef, useState } from 'react'
import { lazy, Suspense } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Download, Image as ImageIcon,
  Plus, RotateCcw, Trash2,
} from 'lucide-react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { PDFDocument } from 'pdf-lib'
import { renderMarkdown, sanitizeDocument } from '../../components/text-workspace/documents'
import { TextField } from '../../components/text-workspace/TextField'
import { safeStorage } from '../../safe-storage'
import { parseCsv } from '../data/data-core'
import { docxToBlocks, xlsxToSheets } from '../pdf-suite/office-read'
import { createDocxFromPages, createPdfFromTables } from '../pdf-suite/pdf-suite-core'
import { createPptx, DECK_THEMES, type DeckSlide, type DeckTheme, type SlideLayout } from '../pdf-suite/pptx-write'
import { blocksToDocx, blocksToPdf, htmlToBlocks, markdownToBlocks, plainToBlocks, withTitle } from '../pdf-suite/rich-doc'
import {
  blocksToHtml,
  blocksToMarkdown,
  createFormulaMemo,
  DOCUMENT_TEMPLATES,
  gridToCsv,
  gridToJson,
  gridToMarkdownTable,
  htmlToPlainText,
  indexToColLabel,
  LETTER_TEMPLATES,
  PRESENTATION_TEMPLATES,
  resolveCell,
  SPREADSHEET_TEMPLATES,
  type DeckSlideDraft,
} from './core'
import { OfficeNav } from './OfficeNav'
import { createXlsx, type XlsxSheet } from './xlsx-write'
import './office-suite.css'

const RichTextComposer = lazy(() => import('../../components/text-workspace/RichTextComposer'))

type Props = { toolId: string; files?: File[]; onOutput?: (file: File) => void }
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const PICTURE_TEXT = ' Text in scripts the built-in PDF fonts lack was drawn as pictures, so it cannot be selected.'
const fileSlug = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'document'
const messageOf = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback
const cloneSheets = (sheets: ReadonlyArray<XlsxSheet>): XlsxSheet[] =>
  sheets.map(s => ({ name: s.name, headerRow: s.headerRow ?? true, rows: s.rows.map(r => [...r]) }))
const cloneSlides = (slides: ReadonlyArray<DeckSlideDraft>): DeckSlideDraft[] => slides.map(s => ({ ...s }))

const DRAFT_KEYS = {
  word: 'paperclip:draft:word-editor',
  sheet: 'paperclip:draft:spreadsheet-editor',
  deck: 'paperclip:draft:presentation-editor',
  letter: 'paperclip:draft:letter-generator',
} as const

function readJsonDraft<T>(key: string): T | null {
  const raw = safeStorage.getItem(key)
  if (typeof raw !== 'string') return null
  try { return JSON.parse(raw) as T } catch { return null }
}

const DEFAULT_DOC_MD = '# Executive Summary\n\nWrite and format your document locally in the browser.\n\n- Switch between **Rich text** and **Markdown**\n- Import existing `.docx`, `.md`, `.html`, or `.txt` files\n- Export to Word (`.docx`), PDF, HTML, Markdown, or plain text'
const DEFAULT_SENDER = 'Aarav Sharma\na.sharma@example.com'
const DEFAULT_RECIPIENT = 'Hiring Team\nAcme Labs'

const LAYOUT_LABELS: Record<SlideLayout, string> = {
  cover: 'Title cover',
  bullets: 'Title & bullets',
  'two-column': 'Two columns',
  quote: 'Quote / callout',
}

const bulletsOf = (body: string) => body.split('\n').map(line => line.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean)
const safeHtmlShell = (title: string, bodyHtml: string) => {
  const esc = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc}</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1.25rem;line-height:1.65;color:#14161a}pre{background:#f2f4f8;padding:.85rem;overflow:auto;border-radius:6px}blockquote{border-left:3px solid #14161a;margin:1rem 0;padding-left:1rem;color:#575e69}table{border-collapse:collapse;margin:1rem 0}th,td{border:1px solid #d0d5dd;padding:.45rem .65rem}mark{padding:0 .12em;border-radius:2px}</style></head><body>${bodyHtml}</body></html>`
}

/** Splits text into lines that fit, at the largest size up to `size` where everything stays inside `height`. */
function fitText(ctx: CanvasRenderingContext2D, paragraphs: string[], width: number, height: number, size: number, font: (px: number) => string, bullet = false) {
  for (let px = size; ; px -= 2) {
    ctx.font = font(px)
    const lines = paragraphs.flatMap(text => {
      const out = ['']
      for (const word of text.split(/(?<=\s)/)) {
        if (out.at(-1) && ctx.measureText(out.at(-1)! + word.trimEnd()).width > width) out.push('')
        out[out.length - 1] += word
      }
      return out.map((line, i) => ({ text: line.trimEnd(), first: bullet && i === 0 }))
    })
    if (px <= 14 || lines.length * px * 1.5 <= height) return { px, lines }
  }
}

function renderSlideToCanvas(ctx: CanvasRenderingContext2D, slide: DeckSlideDraft, index: number, total: number, theme: DeckTheme) {
  ctx.setTransform(1.5, 0, 0, 1.5, 0, 0)
  ctx.fillStyle = `#${theme.bg}`
  ctx.fillRect(0, 0, 1280, 720)
  ctx.fillStyle = `#${theme.surface}`
  ctx.fillRect(0, 0, 1280, 16)
  ctx.fillStyle = `#${theme.accent}`
  ctx.fillRect(0, 0, 308, 16)

  const padX = 84
  if (slide.layout === 'cover') {
    ctx.fillStyle = `#${theme.accent}`
    ctx.fillRect(padX, 240, 112, 8)
    const title = fitText(ctx, [slide.title || 'Untitled'], 1112, 190, 62, px => `700 ${px}px system-ui, sans-serif`)
    ctx.fillStyle = `#${theme.ink}`
    title.lines.forEach((line, n) => ctx.fillText(line.text, padX, 315 + n * title.px * 1.2))
    const subTop = 315 + title.lines.length * title.px * 1.2 + 24
    const subLines = slide.subtitle ? [slide.subtitle] : bulletsOf(slide.body)
    if (subLines.length) {
      const sub = fitText(ctx, subLines, 1080, 640 - subTop, 30, px => `400 ${px}px system-ui, sans-serif`)
      ctx.fillStyle = `#${theme.muted}`
      sub.lines.forEach((line, n) => ctx.fillText(line.text, padX, subTop + n * sub.px * 1.4))
    }
  } else if (slide.layout === 'quote') {
    ctx.fillStyle = `#${theme.accent}`
    ctx.fillRect(padX, 180, 12, 360)
    const q = fitText(ctx, [slide.title || 'Quote'], 1040, 260, 48, px => `italic 500 ${px}px system-ui, sans-serif`)
    ctx.fillStyle = `#${theme.ink}`
    const startY = 300 - ((q.lines.length - 1) * q.px * 1.32) / 2
    q.lines.forEach((line, n) => ctx.fillText(line.text, padX + 48, startY + n * q.px * 1.32))
    const attr = bulletsOf(slide.body)
    if (attr.length) {
      ctx.fillStyle = `#${theme.muted}`
      ctx.font = '600 26px system-ui, sans-serif'
      ctx.fillText(attr.join(' · '), padX + 48, 505)
    }
  } else if (slide.layout === 'two-column') {
    const title = fitText(ctx, [slide.title || 'Slide'], 1112, 110, 46, px => `700 ${px}px system-ui, sans-serif`)
    ctx.fillStyle = `#${theme.ink}`
    title.lines.forEach((line, n) => ctx.fillText(line.text, padX, 108 + n * title.px * 1.2))
    const top = 108 + title.lines.length * title.px * 1.2 + 38
    const colW = 528
    const left = fitText(ctx, bulletsOf(slide.body), colW - 30, 640 - top, 28, px => `${px}px system-ui, sans-serif`, true)
    const right = fitText(ctx, bulletsOf(slide.bodyRight), colW - 30, 640 - top, 28, px => `${px}px system-ui, sans-serif`, true)
    ctx.fillStyle = `#${theme.muted}`
    left.lines.forEach((line, n) => {
      if (line.first) ctx.fillText('•', padX, top + n * left.px * 1.5)
      ctx.fillText(line.text, padX + 28, top + n * left.px * 1.5)
    })
    right.lines.forEach((line, n) => {
      if (line.first) ctx.fillText('•', padX + colW + 56, top + n * right.px * 1.5)
      ctx.fillText(line.text, padX + colW + 84, top + n * right.px * 1.5)
    })
  } else {
    const title = fitText(ctx, [slide.title || 'Slide'], 1112, 120, 48, px => `700 ${px}px system-ui, sans-serif`)
    ctx.fillStyle = `#${theme.ink}`
    title.lines.forEach((line, n) => ctx.fillText(line.text, padX, 108 + n * title.px * 1.2))
    const top = 108 + title.lines.length * title.px * 1.2 + 36
    const body = fitText(ctx, bulletsOf(slide.body), 1072, 640 - top, 30, px => `${px}px system-ui, sans-serif`, true)
    ctx.fillStyle = `#${theme.muted}`
    body.lines.forEach((line, n) => {
      if (line.first) ctx.fillText('•', padX + 4, top + n * body.px * 1.5)
      ctx.fillText(line.text, padX + 34, top + n * body.px * 1.5)
    })
  }

  ctx.fillStyle = `#${theme.muted}`
  ctx.font = '600 18px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText(`${index + 1} / ${total}`, 1280 - padX, 682)
  ctx.textAlign = 'left'
}

function downloadBytes(bytes: Uint8Array, name: string, mime: string, onOutput?: (file: File) => void) {
  const buf = new Uint8Array(bytes)
  const blob = new Blob([buf.buffer], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  if (onOutput) onOutput(new File([blob], name, { type: mime }))
  setTimeout(() => URL.revokeObjectURL(url), 1200)
}

export default function OfficeSuiteTool({ toolId, files: incoming, onOutput }: Props) {
  const savedWord = useMemo(() => toolId === 'word-editor' ? readJsonDraft<{ title?: string; body?: string; richHtml?: string; mode?: 'rich' | 'markdown' }>(DRAFT_KEYS.word) : null, [toolId])
  const savedSheet = useMemo(() => toolId === 'spreadsheet-editor' ? readJsonDraft<{ name?: string; templateId?: string; sheets?: XlsxSheet[] }>(DRAFT_KEYS.sheet) : null, [toolId])
  const savedDeck = useMemo(() => toolId === 'presentation-editor' ? readJsonDraft<{ templateId?: string; themeId?: string; slides?: DeckSlideDraft[] }>(DRAFT_KEYS.deck) : null, [toolId])
  const savedLetter = useMemo(() => toolId === 'letter-generator' ? readJsonDraft<{ kind?: keyof typeof LETTER_TEMPLATES; sender?: string; recipient?: string; subject?: string; body?: string }>(DRAFT_KEYS.letter) : null, [toolId])

  const [docTitle, setDocTitle] = useState(() => typeof savedWord?.title === 'string' ? savedWord.title : 'Paperclip Document')
  const [docBody, setDocBody] = useState(() => typeof savedWord?.body === 'string' ? savedWord.body : DEFAULT_DOC_MD)
  const [richHtml, setRichHtml] = useState(() => typeof savedWord?.richHtml === 'string' ? sanitizeDocument(savedWord.richHtml) : sanitizeDocument(renderMarkdown(DEFAULT_DOC_MD)))
  const [richKey, setRichKey] = useState(0)
  const [editMode, setEditMode] = useState<'rich' | 'markdown'>(toolId === 'word-editor' ? (savedWord?.mode === 'markdown' ? 'markdown' : 'rich') : 'markdown')
  const [selectedTemplate, setSelectedTemplate] = useState<string>(DOCUMENT_TEMPLATES[0].id)
  const [tplCategory, setTplCategory] = useState<string>('All')
  const loaded = useRef<File | undefined>(undefined)

  // Spreadsheet multi-sheet state
  const [sheetTemplateId, setSheetTemplateId] = useState<string>(() => typeof savedSheet?.templateId === 'string' ? savedSheet.templateId : SPREADSHEET_TEMPLATES[0].id)
  const [workbookName, setWorkbookName] = useState(() => typeof savedSheet?.name === 'string' ? savedSheet.name : 'invoice-line-items')
  const [sheets, setSheets] = useState<XlsxSheet[]>(() => Array.isArray(savedSheet?.sheets) && savedSheet.sheets.length ? cloneSheets(savedSheet.sheets) : cloneSheets(SPREADSHEET_TEMPLATES[0].sheets))
  const [activeSheet, setActiveSheet] = useState(0)
  const [activeCell, setActiveCell] = useState({ r: 1, c: 3 })

  // Presentation state
  const [deckTemplateId, setDeckTemplateId] = useState<string>(() => typeof savedDeck?.templateId === 'string' ? savedDeck.templateId : PRESENTATION_TEMPLATES[0].id)
  const [themeId, setThemeId] = useState<string>(() => typeof savedDeck?.themeId === 'string' ? savedDeck.themeId : PRESENTATION_TEMPLATES[0].themeId)
  const [slides, setSlides] = useState<DeckSlideDraft[]>(() => Array.isArray(savedDeck?.slides) && savedDeck.slides.length ? cloneSlides(savedDeck.slides) : cloneSlides(PRESENTATION_TEMPLATES[0].slides))
  const [activeSlide, setActiveSlide] = useState(0)

  // Letter state
  const validLetterKind = savedLetter?.kind && Object.hasOwn(LETTER_TEMPLATES, savedLetter.kind) ? savedLetter.kind : 'cover'
  const [letterKind, setLetterKind] = useState<keyof typeof LETTER_TEMPLATES>(validLetterKind)
  const [sender, setSender] = useState(() => typeof savedLetter?.sender === 'string' ? savedLetter.sender : DEFAULT_SENDER)
  const [recipient, setRecipient] = useState(() => typeof savedLetter?.recipient === 'string' ? savedLetter.recipient : DEFAULT_RECIPIENT)
  const [subject, setSubject] = useState<string>(() => typeof savedLetter?.subject === 'string' ? savedLetter.subject : LETTER_TEMPLATES[validLetterKind].subject)
  const [letterBody, setLetterBody] = useState<string>(() => typeof savedLetter?.body === 'string' ? savedLetter.body : LETTER_TEMPLATES[validLetterKind].body)

  // Document scanner state
  const [scanFiles, setScanFiles] = useState<File[]>(incoming ?? [])
  const [threshold, setThreshold] = useState(145)
  const [bwMode, setBwMode] = useState(true)
  const [scanPreview, setScanPreview] = useState('')
  const [scanPreviewIndex, setScanPreviewIndex] = useState(0)
  const scanCanvas = useRef<HTMLCanvasElement>(null)

  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
    setStatus('')
    setEditMode(toolId === 'word-editor' ? (savedWord?.mode === 'markdown' ? 'markdown' : 'rich') : 'markdown')
  }, [toolId, savedWord])

  useEffect(() => {
    if (toolId === 'word-editor') {
      safeStorage.setItem(DRAFT_KEYS.word, JSON.stringify({ title: docTitle, body: docBody, richHtml, mode: editMode }))
    }
  }, [toolId, docTitle, docBody, richHtml, editMode])

  useEffect(() => {
    if (toolId === 'spreadsheet-editor') {
      safeStorage.setItem(DRAFT_KEYS.sheet, JSON.stringify({ name: workbookName, templateId: sheetTemplateId, sheets }))
    }
  }, [toolId, workbookName, sheetTemplateId, sheets])

  useEffect(() => {
    if (toolId === 'presentation-editor') {
      safeStorage.setItem(DRAFT_KEYS.deck, JSON.stringify({ templateId: deckTemplateId, themeId, slides }))
    }
  }, [toolId, deckTemplateId, themeId, slides])

  useEffect(() => {
    if (toolId === 'letter-generator') {
      safeStorage.setItem(DRAFT_KEYS.letter, JSON.stringify({ kind: letterKind, sender, recipient, subject, body: letterBody }))
    }
  }, [toolId, letterKind, sender, recipient, subject, letterBody])

  useEffect(() => {
    if (toolId !== 'document-scanner') return
    const target = scanFiles[Math.min(scanPreviewIndex, Math.max(0, scanFiles.length - 1))]
    if (!target || !scanCanvas.current) { setScanPreview(''); return }
    let cancelled = false
    const url = URL.createObjectURL(target)
    const im = new Image()
    im.onload = () => {
      URL.revokeObjectURL(url)
      if (cancelled || !scanCanvas.current) return
      const canvas = scanCanvas.current
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      const scale = Math.min(1, 900 / Math.max(im.width, im.height))
      canvas.width = Math.max(1, Math.round(im.width * scale))
      canvas.height = Math.max(1, Math.round(im.height * scale))
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(im, 0, 0, canvas.width, canvas.height)
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const d = imgData.data
      for (let p = 0; p < d.length; p += 4) {
        const lum = 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!
        const val = bwMode ? (lum >= threshold ? 255 : 18) : Math.max(0, Math.min(255, (lum - 128) * 1.4 + 135))
        d[p] = val; d[p + 1] = val; d[p + 2] = val
      }
      ctx.putImageData(imgData, 0, 0)
      canvas.toBlob(blob => { if (!cancelled && blob) setScanPreview(URL.createObjectURL(blob)) }, 'image/jpeg', 0.85)
    }
    im.onerror = () => URL.revokeObjectURL(url)
    im.src = url
    return () => { cancelled = true }
  }, [toolId, scanFiles, scanPreviewIndex, threshold, bwMode])

  useEffect(() => {
    const file = incoming?.[0]
    if (!file || loaded.current === file) return
    loaded.current = file
    if (toolId === 'document-scanner') setScanFiles(incoming)
    else if (toolId === 'spreadsheet-editor') void importSpreadsheet(file)
    else if (toolId === 'word-editor') void openDocumentFile(file)
  }, [incoming, toolId])

  useEffect(() => () => { if (scanPreview) URL.revokeObjectURL(scanPreview) }, [scanPreview])

  const importSpreadsheet = async (file?: File) => {
    if (!file) return
    setError(''); setStatus('')
    try {
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.xlsx')) {
        const parsed = await xlsxToSheets(new Uint8Array(await file.arrayBuffer()))
        const limited = parsed.map(sheet => {
          const width = Math.max(1, ...sheet.rows.map(r => r.length))
          if (sheet.rows.length > 1000 || width > 60) {
            throw new Error(`Sheet "${sheet.name}" is ${sheet.rows.length.toLocaleString()} × ${width}. This editor handles up to 1,000 rows and 60 columns per sheet.`)
          }
          return { name: sheet.name, headerRow: true, rows: sheet.rows.map(r => Array.from({ length: width }, (_, i) => r[i] ?? '')) }
        })
        setSheets(limited)
        setActiveSheet(0)
        setActiveCell({ r: 0, c: 0 })
        setWorkbookName(fileSlug(file.name.replace(/\.xlsx$/i, '')))
        setStatus(`Imported ${limited.length} ${limited.length === 1 ? 'sheet' : 'sheets'} from ${file.name}. Cell values loaded cleanly; formulas can be edited right in the grid.`)
        return
      }
      const text = await file.text()
      const firstLine = text.split('\n', 1)[0] ?? ''
      const rows = parseCsv(text, /\.tsv$/i.test(file.name) || (!firstLine.includes(',') && firstLine.includes('\t')) ? '\t' : ',')
      const width = Math.max(0, ...rows.map(row => row.length))
      if (!width) throw new Error('That file has no cells to import.')
      if (rows.length > 1000 || width > 60) throw new Error(`That sheet is ${rows.length.toLocaleString()} rows by ${width} columns. This editor handles up to 1,000 rows and 60 columns.`)
      const cleanRows = rows.map(row => Array.from({ length: width }, (_, i) => row[i] ?? ''))
      const base = file.name.replace(/\.[^.]+$/, '') || 'Imported'
      setSheets([{ name: base.slice(0, 31), headerRow: true, rows: cleanRows }])
      setActiveSheet(0)
      setActiveCell({ r: 0, c: 0 })
      setWorkbookName(fileSlug(base))
      setStatus(`Imported ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} from ${file.name}.`)
    } catch (cause) { setError(messageOf(cause, 'Could not read that file.')) }
  }

  const openDocumentFile = async (file?: File) => {
    if (!file) return
    setError(''); setStatus('')
    try {
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.docx')) {
        if (file.size > 15 * 1024 * 1024) throw new Error('Choose a DOCX file up to 15 MiB.')
        const blocks = await docxToBlocks(new Uint8Array(await file.arrayBuffer()))
        const html = sanitizeDocument(blocksToHtml(blocks))
        const md = blocksToMarkdown(blocks)
        setRichHtml(html || '<p></p>')
        setDocBody(md)
        setRichKey(k => k + 1)
        const heading = blocks.find(b => b.kind === 'heading')
        const autoTitle = heading && 'runs' in heading ? heading.runs.map(r => r.text).join('').trim() : ''
        setDocTitle(autoTitle || file.name.replace(/\.docx$/i, ''))
        setStatus(`Opened ${file.name} (${blocks.length} blocks).`)
        return
      }
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose a text or HTML file up to 2 MiB.')
      const text = await file.text()
      if (/\.html?$/i.test(file.name)) {
        const safe = sanitizeDocument(text)
        setRichHtml(safe || '<p></p>')
        setDocBody(blocksToMarkdown(htmlToBlocks(safe)))
        setEditMode('rich')
        setRichKey(k => k + 1)
        const match = /<title[^>]*>([^<]+)<\/title>/i.exec(text) ?? /<h1[^>]*>([^<]+)<\/h1>/i.exec(safe)
        setDocTitle(match?.[1]?.trim() || file.name.replace(/\.[^.]+$/, ''))
        setStatus(`Opened ${file.name}.`)
        return
      }
      setDocBody(text)
      setRichHtml(sanitizeDocument(renderMarkdown(text)))
      setRichKey(k => k + 1)
      setDocTitle(/^#\s+(.+)$/m.exec(text)?.[1].trim() || file.name.replace(/\.[^.]+$/, ''))
      setStatus(`Opened ${file.name}.`)
    } catch (cause) { setError(messageOf(cause, 'Could not read that file.')) }
  }

  const exportPdf = async (blocks: Parameters<typeof blocksToPdf>[0], title: string, name: string) => {
    setError(''); setStatus('')
    try {
      const result = await blocksToPdf(blocks, title)
      downloadBytes(result.bytes, name, 'application/pdf', onOutput)
      setStatus(`Exported ${name} (${result.pages} ${result.pages === 1 ? 'page' : 'pages'}).${result.images ? PICTURE_TEXT : ''}`)
    } catch (cause) { setError(messageOf(cause, 'Could not create the PDF.')) }
  }

  // Template category list computed once
  const templateCategories = useMemo(
    () => ['All', ...Array.from(new Set(DOCUMENT_TEMPLATES.map(t => t.category)))],
    [],
  )

  if (toolId === 'spreadsheet-editor') {
    const safeIdx = Math.min(activeSheet, Math.max(0, sheets.length - 1))
    const current = sheets[safeIdx] ?? { name: 'Sheet 1', headerRow: true, rows: [['']] }
    const grid = current.rows
    const width = Math.max(1, grid[0]?.length ?? 1)
    const selR = Math.min(activeCell.r, Math.max(0, grid.length - 1))
    const selC = Math.min(activeCell.c, Math.max(0, width - 1))
    const selRaw = grid[selR]?.[selC] ?? ''
    const memo = createFormulaMemo()
    const selValue = selRaw.startsWith('=') ? resolveCell(grid, selR, selC, memo) : selRaw

    const updateCurrentRows = (fn: (rows: string[][]) => string[][]) => {
      setSheets(prev => prev.map((sheet, idx) => idx === safeIdx ? { ...sheet, rows: fn(sheet.rows) } : sheet))
    }
    const updateCell = (r: number, c: number, val: string) => {
      updateCurrentRows(rows => rows.map((row, ri) => ri === r ? row.map((cell, ci) => ci === c ? val : cell) : row))
    }
    const renameSheet = (name: string) => {
      setSheets(prev => prev.map((sheet, idx) => idx === safeIdx ? { ...sheet, name } : sheet))
    }
    const addSheet = () => {
      const nextName = `Sheet ${sheets.length + 1}`
      setSheets(prev => [...prev, { name: nextName, headerRow: true, rows: [['Column A', 'Column B', 'Column C'], ['', '', ''], ['', '', ''], ['', '', '']] }])
      setActiveSheet(sheets.length)
      setActiveCell({ r: 0, c: 0 })
    }
    const deleteSheet = () => {
      if (sheets.length < 2) return
      setSheets(prev => prev.filter((_, idx) => idx !== safeIdx))
      setActiveSheet(Math.max(0, safeIdx - 1))
      setActiveCell({ r: 0, c: 0 })
    }
    const evaluatedAllSheets = () => sheets.map(sheet => {
      const m = createFormulaMemo()
      return {
        name: sheet.name,
        rows: sheet.rows.map((row, r) => row.map((_, c) => resolveCell(sheet.rows, r, c, m))),
      }
    })
    const slug = fileSlug(workbookName)

    return (
      <div className="pc-office">
        <OfficeNav toolId={toolId} />

        <div className="pc-office-bar">
          <label className="pc-office-inline">
            Template
            <select
              aria-label="Spreadsheet template"
              value={sheetTemplateId}
              onChange={e => {
                const tpl = SPREADSHEET_TEMPLATES.find(t => t.id === e.target.value)
                if (!tpl) return
                setSheetTemplateId(tpl.id)
                setSheets(cloneSheets(tpl.sheets))
                setWorkbookName(fileSlug(tpl.name))
                setActiveSheet(0)
                setActiveCell({ r: 0, c: 0 })
                setStatus(`Loaded ${tpl.name} template.`)
                setError('')
              }}
            >
              {SPREADSHEET_TEMPLATES.map(tpl => <option key={tpl.id} value={tpl.id}>{tpl.name}</option>)}
            </select>
          </label>
          <label className="pc-office-inline">
            File name
            <input aria-label="Workbook file name" value={workbookName} onChange={e => setWorkbookName(e.target.value)} style={{ width: 170 }} />
          </label>
          <label className="button" style={{ cursor: 'pointer', position: 'relative', overflow: 'hidden' }}>
            Import XLSX / CSV
            <input
              type="file"
              aria-label="Import XLSX, CSV, or TSV file"
              accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
              onChange={e => { void importSpreadsheet(e.currentTarget.files?.[0]); e.currentTarget.value = '' }}
            />
          </label>
          <button type="button" className="button button-ghost" onClick={() => {
            safeStorage.removeItem(DRAFT_KEYS.sheet)
            const tpl = SPREADSHEET_TEMPLATES[0]
            setSheetTemplateId(tpl.id)
            setWorkbookName('invoice-line-items')
            setSheets(cloneSheets(tpl.sheets))
            setActiveSheet(0)
            setActiveCell({ r: 1, c: 3 })
            setStatus('Reset workbook to sample.')
            setError('')
          }}><RotateCcw size={14} aria-hidden="true" /> Reset sample</button>
        </div>

        <div className="pc-office-bar">
          <button type="button" className="button" onClick={() => updateCurrentRows(g => [...g, Array(width).fill('')])}><Plus size={14} aria-hidden="true" /> Add row</button>
          <button type="button" className="button" onClick={() => updateCurrentRows(g => g.map(r => [...r, '']))}><Plus size={14} aria-hidden="true" /> Add column</button>
          <button type="button" className="button" disabled={grid.length < 2} onClick={() => { updateCurrentRows(g => g.filter((_, i) => i !== selR)); setActiveCell(p => ({ ...p, r: Math.max(0, selR - 1) })) }}><Trash2 size={14} aria-hidden="true" /> Delete row {selR + 1}</button>
          <button type="button" className="button" disabled={width < 2} onClick={() => { updateCurrentRows(g => g.map(r => r.filter((_, i) => i !== selC))); setActiveCell(p => ({ ...p, c: Math.max(0, selC - 1) })) }}><Trash2 size={14} aria-hidden="true" /> Delete col {indexToColLabel(selC)}</button>
        </div>

        <div className="pc-sheet-formula">
          <span className="pc-sheet-ref" aria-label="Active cell reference">{indexToColLabel(selC)}{selR + 1}</span>
          <input
            aria-label={`Formula bar for ${indexToColLabel(selC)}${selR + 1}`}
            placeholder="Value or formula (e.g. =SUM(B2:B4))"
            value={selRaw}
            onChange={e => updateCell(selR, selC, e.target.value)}
          />
          <span className="pc-sheet-eval" aria-label="Evaluated cell value">{selRaw.startsWith('=') ? `= ${selValue}` : (selValue || 'Empty')}</span>
        </div>

        <div className="pc-sheet-wrap">
          <table className="pc-sheet-table" aria-label={`Spreadsheet ${current.name}`}>
            <thead>
              <tr>
                <th>#</th>
                {Array.from({ length: width }, (_, c) => <th key={c}>{indexToColLabel(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {grid.map((row, r) => (
                <tr key={r}>
                  <th>{r + 1}</th>
                  {Array.from({ length: width }, (_, c) => {
                    const cell = row[c] ?? ''
                    const isActive = r === selR && c === selC
                    return (
                      <td key={c} className={isActive ? 'is-active' : undefined}>
                        <input
                          aria-label={`Cell ${indexToColLabel(c)}${r + 1}`}
                          value={cell}
                          onFocus={() => setActiveCell({ r, c })}
                          onChange={e => updateCell(r, c, e.target.value)}
                        />
                        {cell.startsWith('=') && <span className="pc-sheet-val">= {resolveCell(grid, r, c, memo)}</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pc-sheet-tabs" role="tablist" aria-label="Workbook sheets">
          {sheets.map((sheet, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={idx === safeIdx}
              className="button"
              onClick={() => { setActiveSheet(idx); setActiveCell({ r: 0, c: 0 }) }}
            >
              {sheet.name || `Sheet ${idx + 1}`}
            </button>
          ))}
          <button type="button" className="button" onClick={addSheet}><Plus size={14} aria-hidden="true" /> Sheet</button>
          <input
            className="pc-sheet-rename"
            aria-label="Rename active sheet"
            maxLength={31}
            value={current.name}
            onChange={e => renameSheet(e.target.value)}
          />
          <button type="button" className="button" disabled={sheets.length < 2} onClick={deleteSheet}><Trash2 size={14} aria-hidden="true" /> Delete sheet</button>
        </div>

        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => {
            setError(''); setStatus('')
            try {
              const bytes = createXlsx(sheets)
              downloadBytes(bytes, `${slug}.xlsx`, XLSX)
              setStatus(`Exported ${slug}.xlsx (${sheets.length} ${sheets.length === 1 ? 'sheet' : 'sheets'}) with live formulas and styled headers.`)
            } catch (cause) { setError(messageOf(cause, 'Could not export Excel file.')) }
          }}><Download size={14} aria-hidden="true" /> Export Excel (.xlsx)</button>
          <button type="button" className="button" onClick={() => {
            const csv = gridToCsv(grid, true)
            downloadBytes(new TextEncoder().encode(`\ufeff${csv}`), `${fileSlug(current.name)}.csv`, 'text/csv')
            setError(''); setStatus(`Exported evaluated ${fileSlug(current.name)}.csv.`)
          }}><Download size={14} aria-hidden="true" /> Export CSV</button>
          <button type="button" className="button" onClick={() => {
            setError(''); setStatus('')
            void createPdfFromTables(evaluatedAllSheets(), workbookName || 'Spreadsheet')
              .then(res => {
                downloadBytes(res.bytes, `${slug}.pdf`, 'application/pdf', onOutput)
                setStatus(`Exported ${slug}.pdf (${res.pages} ${res.pages === 1 ? 'page' : 'pages'}).`)
              })
              .catch(cause => setError(messageOf(cause, 'Could not export PDF.')))
          }}><Download size={14} aria-hidden="true" /> Export PDF</button>
          <button type="button" className="button" onClick={() => {
            downloadBytes(new TextEncoder().encode(gridToJson(grid, true)), `${fileSlug(current.name)}.json`, 'application/json')
            setError(''); setStatus(`Exported ${fileSlug(current.name)}.json.`)
          }}><Download size={14} aria-hidden="true" /> Export JSON</button>
          <button type="button" className="button" onClick={() => {
            downloadBytes(new TextEncoder().encode(gridToMarkdownTable(grid, true)), `${fileSlug(current.name)}.md`, 'text/markdown')
            setError(''); setStatus(`Exported Markdown table ${fileSlug(current.name)}.md.`)
          }}><Download size={14} aria-hidden="true" /> Export Markdown</button>
        </div>

        <p className="muted">Supports live formulas such as <code>=SUM(B2:B4)</code>, <code>=IF(B2&gt;10, &quot;High&quot;, &quot;Low&quot;)</code>, <code>=AVG(...)</code>, <code>=MEDIAN(...)</code>, <code>=MIN(...)</code>, <code>=MAX(...)</code>, <code>=PRODUCT(...)</code>, <code>=COUNT(...)</code>, <code>=COUNTA(...)</code>, <code>=ROUND(D5*10%, 2)</code>, <code>=SQRT(...)</code>, <code>=FLOOR(...)</code>, <code>=CEIL(...)</code>, and <code>=CONCAT(...)</code>. Drafts save automatically on this device.</p>
        {error && <p className="intake-error" role="alert">{error}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'presentation-editor') {
    const safeIdx = Math.min(activeSlide, Math.max(0, slides.length - 1))
    const slide = slides[safeIdx] ?? slides[0]!
    const theme = DECK_THEMES.find(t => t.id === themeId) ?? DECK_THEMES[0]
    const updateSlide = (patch: Partial<DeckSlideDraft>) => {
      setSlides(prev => prev.map((s, idx) => idx === safeIdx ? { ...s, ...patch } : s))
    }
    const moveSlide = (dir: -1 | 1) => {
      const target = safeIdx + dir
      if (target < 0 || target >= slides.length) return
      setSlides(prev => {
        const next = [...prev]
        const [item] = next.splice(safeIdx, 1)
        next.splice(target, 0, item!)
        return next
      })
      setActiveSlide(target)
    }
    const duplicateSlide = () => {
      setSlides(prev => {
        const next = [...prev]
        next.splice(safeIdx + 1, 0, { ...slide })
        return next
      })
      setActiveSlide(safeIdx + 1)
    }
    const exportDeck = async (kind: 'pptx' | 'pdf' | 'png') => {
      setError(''); setStatus('')
      const total = `${slides.length} ${slides.length === 1 ? 'slide' : 'slides'}`
      const baseSlug = fileSlug(slides[0]?.title || 'presentation')
      try {
        if (kind === 'pptx') {
          const deckSlides: DeckSlide[] = slides.map(s => ({
            title: s.title,
            subtitle: s.subtitle || undefined,
            bullets: bulletsOf(s.body),
            bulletsRight: s.layout === 'two-column' ? bulletsOf(s.bodyRight) : undefined,
            layout: s.layout,
            notes: s.notes,
          }))
          downloadBytes(createPptx(deckSlides, theme), `${baseSlug}.pptx`, PPTX)
          setStatus(`Exported ${total} (${theme.name} theme) to ${baseSlug}.pptx with editable shapes and speaker notes.`)
          return
        }
        const canvas = document.createElement('canvas')
        canvas.width = 1920; canvas.height = 1080
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('This browser could not draw the slides.')
        if (kind === 'png') {
          renderSlideToCanvas(ctx, slide, safeIdx, slides.length, theme)
          const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
          if (!blob) throw new Error('Could not export the slide image.')
          downloadBytes(new Uint8Array(await blob.arrayBuffer()), `${baseSlug}-slide-${safeIdx + 1}.png`, 'image/png')
          setStatus(`Exported slide ${safeIdx + 1} as PNG (1920 × 1080).`)
          return
        }
        const pdf = await PDFDocument.create()
        for (const [i, s] of slides.entries()) {
          renderSlideToCanvas(ctx, s, i, slides.length, theme)
          const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
          if (!blob) throw new Error(`Could not draw slide ${i + 1}.`)
          const page = pdf.addPage([960, 540])
          page.drawImage(await pdf.embedPng(await blob.arrayBuffer()), { x: 0, y: 0, width: 960, height: 540 })
        }
        downloadBytes(await pdf.save(), `${baseSlug}.pdf`, 'application/pdf', onOutput)
        setStatus(`Exported ${total} to ${baseSlug}.pdf. Speaker notes are included in the PPTX export.`)
      } catch (cause) { setError(messageOf(cause, 'Could not export the presentation.')) }
    }

    const leftBullets = bulletsOf(slide.body)
    const rightBullets = bulletsOf(slide.bodyRight)

    return (
      <div className="pc-office">
        <OfficeNav toolId={toolId} />

        <div className="pc-office-bar">
          <label className="pc-office-inline">
            Deck template
            <select
              aria-label="Presentation template"
              value={deckTemplateId}
              onChange={e => {
                const tpl = PRESENTATION_TEMPLATES.find(t => t.id === e.target.value)
                if (!tpl) return
                setDeckTemplateId(tpl.id)
                setThemeId(tpl.themeId)
                setSlides(cloneSlides(tpl.slides))
                setActiveSlide(0)
                setStatus(`Loaded ${tpl.name} deck.`)
                setError('')
              }}
            >
              {PRESENTATION_TEMPLATES.map(tpl => <option key={tpl.id} value={tpl.id}>{tpl.name}</option>)}
            </select>
          </label>
          <div className="pc-theme-swatches" role="group" aria-label="Slide color theme">
            {DECK_THEMES.map(t => (
              <button key={t.id} type="button" className="pc-theme-btn" aria-pressed={t.id === theme.id} onClick={() => setThemeId(t.id)}>
                <span className="pc-theme-dot" style={{ background: `linear-gradient(135deg, #${t.bg} 45%, #${t.accent} 45%)` }} aria-hidden="true" />
                {t.name}
              </button>
            ))}
          </div>
        </div>

        <div className="pc-deck-rail" role="group" aria-label="Slides">
          {slides.map((s, idx) => (
            <button
              key={idx}
              type="button"
              className="pc-slide-thumb"
              aria-pressed={idx === safeIdx}
              aria-label={`Slide ${idx + 1}: ${s.title || 'Untitled'}`}
              style={{ background: `#${theme.bg}`, color: `#${theme.ink}` }}
              onClick={() => setActiveSlide(idx)}
            >
              <span className="pc-slide-thumb-bar" style={{ background: `#${theme.surface}` }}><span style={{ background: `#${theme.accent}` }} /></span>
              <span className="pc-slide-thumb-title">{s.title || 'Untitled slide'}</span>
              <span className="pc-slide-thumb-num">{idx + 1}</span>
            </button>
          ))}
        </div>

        <div className="pc-office-bar">
          <button type="button" className="button" onClick={() => {
            setSlides(prev => [...prev, { title: `Slide ${prev.length + 1}`, subtitle: '', body: 'Key point', bodyRight: '', layout: 'bullets', notes: '' }])
            setActiveSlide(slides.length)
          }}><Plus size={14} aria-hidden="true" /> Add slide</button>
          <button type="button" className="button" onClick={duplicateSlide}><Copy size={14} aria-hidden="true" /> Duplicate</button>
          <button type="button" className="button" disabled={safeIdx === 0} onClick={() => moveSlide(-1)} aria-label="Move slide left"><ArrowLeft size={14} aria-hidden="true" /> Left</button>
          <button type="button" className="button" disabled={safeIdx >= slides.length - 1} onClick={() => moveSlide(1)} aria-label="Move slide right"><ArrowRight size={14} aria-hidden="true" /> Right</button>
          <button type="button" className="button" disabled={slides.length < 2} onClick={() => {
            setSlides(prev => prev.filter((_, idx) => idx !== safeIdx))
            setActiveSlide(Math.max(0, safeIdx - 1))
          }}><Trash2 size={14} aria-hidden="true" /> Remove</button>
          <button type="button" className="button button-ghost" onClick={() => {
            safeStorage.removeItem(DRAFT_KEYS.deck)
            const tpl = PRESENTATION_TEMPLATES[0]
            setDeckTemplateId(tpl.id)
            setThemeId(tpl.themeId)
            setSlides(cloneSlides(tpl.slides))
            setActiveSlide(0)
            setStatus('Reset presentation to sample.')
            setError('')
          }}><RotateCcw size={14} aria-hidden="true" /> Reset sample</button>
        </div>

        <div className="pc-deck-grid">
          <div className="form-stack">
            <label className="field">Layout
              <select aria-label="Slide layout" value={slide.layout} onChange={e => updateSlide({ layout: e.target.value as SlideLayout })}>
                {(Object.keys(LAYOUT_LABELS) as SlideLayout[]).map(layout => (
                  <option key={layout} value={layout}>{LAYOUT_LABELS[layout]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              {slide.layout === 'quote' ? 'Quote text' : 'Slide title'}
              <input value={slide.title} onChange={e => updateSlide({ title: e.target.value })} />
            </label>
            {slide.layout === 'cover' ? (
              <label className="field">Subtitle<input value={slide.subtitle} onChange={e => updateSlide({ subtitle: e.target.value })} /></label>
            ) : (
              <TextField
                label={slide.layout === 'quote' ? 'Attribution' : slide.layout === 'two-column' ? 'Left column bullets (one per line)' : 'Bullet points (one per line)'}
                rows={slide.layout === 'quote' ? 2 : 5}
                value={slide.body}
                onValueChange={v => updateSlide({ body: v })}
              />
            )}
            {slide.layout === 'two-column' && (
              <TextField label="Right column bullets (one per line)" rows={5} value={slide.bodyRight} onValueChange={v => updateSlide({ bodyRight: v })} />
            )}
            <TextField label="Speaker notes" rows={3} value={slide.notes} onValueChange={v => updateSlide({ notes: v })} />
          </div>

          <div className="pc-slide-preview-wrap">
            <div
              className="pc-slide-preview"
              role="region"
              aria-label={`Live preview of slide ${safeIdx + 1}`}
              style={{ background: `#${theme.bg}`, color: `#${theme.ink}` }}
            >
              <div className="pc-slide-bar" style={{ background: `#${theme.surface}` }}>
                <span style={{ background: `#${theme.accent}` }} />
              </div>

              {slide.layout === 'cover' && (
                <div className="pc-slide-cover">
                  <div className="pc-slide-accent-rule" style={{ background: `#${theme.accent}` }} />
                  <h3>{slide.title || 'Untitled presentation'}</h3>
                  {(slide.subtitle || leftBullets.length > 0) && (
                    <p style={{ color: `#${theme.muted}` }}>{slide.subtitle || leftBullets.join(' · ')}</p>
                  )}
                </div>
              )}

              {slide.layout === 'bullets' && (
                <>
                  <h3 className="pc-slide-head">{slide.title || 'Slide title'}</h3>
                  <ul className="pc-slide-bullets" style={{ color: `#${theme.muted}` }}>
                    {(leftBullets.length ? leftBullets : ['Add bullet points on the left']).map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                </>
              )}

              {slide.layout === 'two-column' && (
                <>
                  <h3 className="pc-slide-head">{slide.title || 'Comparison'}</h3>
                  <div className="pc-slide-cols">
                    <ul className="pc-slide-bullets" style={{ color: `#${theme.muted}` }}>
                      {(leftBullets.length ? leftBullets : ['Left column']).map((b, i) => <li key={i}>{b}</li>)}
                    </ul>
                    <ul className="pc-slide-bullets" style={{ color: `#${theme.muted}` }}>
                      {(rightBullets.length ? rightBullets : ['Right column']).map((b, i) => <li key={i}>{b}</li>)}
                    </ul>
                  </div>
                </>
              )}

              {slide.layout === 'quote' && (
                <div className="pc-slide-quote" style={{ borderLeftColor: `#${theme.accent}` }}>
                  <blockquote>{slide.title || 'Add a memorable quote here.'}</blockquote>
                  {leftBullets.length > 0 && <p style={{ color: `#${theme.muted}` }}>{leftBullets.join(' · ')}</p>}
                </div>
              )}

              <span className="pc-slide-num" style={{ color: `#${theme.muted}` }}>{safeIdx + 1} / {slides.length}</span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: '.8rem' }}>Live 16:9 preview · {theme.name} theme · {LAYOUT_LABELS[slide.layout]}</p>
          </div>
        </div>

        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => void exportDeck('pptx')}><Download size={14} aria-hidden="true" /> Export PowerPoint (.pptx)</button>
          <button type="button" className="button" onClick={() => void exportDeck('pdf')}><Download size={14} aria-hidden="true" /> Export PDF</button>
          <button type="button" className="button" onClick={() => void exportDeck('png')}><ImageIcon size={14} aria-hidden="true" /> Export slide PNG</button>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'letter-generator') {
    const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    const fullLetter = `${sender}\n\n${today}\n\n${recipient}\n\nSubject: ${subject}\n\n${letterBody}\n\n${sender.split('\n')[0] ?? ''}`
    const safeLetterHtml = safeHtmlShell(subject || 'Letter', `<div style="white-space:pre-wrap">${fullLetter.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`)
    return (
      <div className="pc-office">
        <OfficeNav toolId={toolId} />
        <div className="pc-letter-grid">
          <div className="form-stack">
            <label className="field">Letter template
              <select value={letterKind} onChange={e => {
                const k = e.target.value as keyof typeof LETTER_TEMPLATES
                setLetterKind(k)
                setSubject(LETTER_TEMPLATES[k].subject)
                setLetterBody(LETTER_TEMPLATES[k].body)
              }}>
                {Object.entries(LETTER_TEMPLATES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '.75rem' }}>
              <TextField label="Sender details" rows={3} value={sender} onValueChange={setSender} />
              <TextField label="Recipient details" rows={3} value={recipient} onValueChange={setRecipient} />
            </div>
            <label className="field">Subject<input value={subject} onChange={e => setSubject(e.target.value)} /></label>
            <TextField label="Letter body" rows={8} value={letterBody} onValueChange={setLetterBody} />
            <div className="button-row">
              <button type="button" className="button button-primary" onClick={() => void exportPdf(plainToBlocks(fullLetter), subject || 'Letter', `${fileSlug(subject)}.pdf`)}><Download size={14} aria-hidden="true" /> Export PDF</button>
              <button type="button" className="button" onClick={() => {
                downloadBytes(createDocxFromPages([fullLetter], subject), `${fileSlug(subject)}.docx`, DOCX)
                setError(''); setStatus(`Exported ${fileSlug(subject)}.docx.`)
              }}><Download size={14} aria-hidden="true" /> Export DOCX</button>
              <button type="button" className="button" onClick={() => {
                downloadBytes(new TextEncoder().encode(safeLetterHtml), `${fileSlug(subject)}.html`, 'text/html')
                setError(''); setStatus(`Exported ${fileSlug(subject)}.html.`)
              }}><Download size={14} aria-hidden="true" /> Export HTML</button>
              <button type="button" className="button button-ghost" onClick={() => {
                safeStorage.removeItem(DRAFT_KEYS.letter)
                setLetterKind('cover')
                setSender(DEFAULT_SENDER)
                setRecipient(DEFAULT_RECIPIENT)
                setSubject(LETTER_TEMPLATES.cover.subject)
                setLetterBody(LETTER_TEMPLATES.cover.body)
                setStatus('Reset letter to sample.')
                setError('')
              }}><RotateCcw size={14} aria-hidden="true" /> Reset sample</button>
            </div>
          </div>
          <div className="pc-letter-paper" role="region" aria-label="Formatted letter preview">
            <div>{sender}</div>
            <div style={{ color: '#575e69' }}>{today}</div>
            <div>{recipient}</div>
            <div className="pc-letter-subject">Subject: {subject}</div>
            <div>{letterBody}</div>
            <div><strong>{sender.split('\n')[0] ?? ''}</strong></div>
          </div>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    )
  }

  if (toolId === 'document-scanner') {
    const runScan = async () => {
      setError(''); setStatus('')
      if (!scanFiles.length) { setError('Choose one or more document photos first.'); return }
      try {
        const pdf = await PDFDocument.create()
        const canvas = scanCanvas.current!
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        for (let i = 0; i < scanFiles.length; i++) {
          const url = URL.createObjectURL(scanFiles[i]!)
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image()
            im.onload = () => { URL.revokeObjectURL(url); resolve(im) }
            im.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not open ${scanFiles[i]!.name}. Use a PNG, JPEG or WebP photo.`)) }
            im.src = url
          })
          const scale = Math.min(1, 1800 / Math.max(img.width, img.height))
          canvas.width = Math.max(1, Math.round(img.width * scale))
          canvas.height = Math.max(1, Math.round(img.height * scale))
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const d = imgData.data
          for (let p = 0; p < d.length; p += 4) {
            const lum = 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!
            const val = bwMode ? (lum >= threshold ? 255 : 18) : Math.max(0, Math.min(255, (lum - 128) * 1.4 + 135))
            d[p] = val; d[p + 1] = val; d[p + 2] = val
          }
          ctx.putImageData(imgData, 0, 0)
          const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', 0.9))
          if (!blob) throw new Error('Could not encode scanned page.')
          if (i === 0) setScanPreview(URL.createObjectURL(blob))
          const jpg = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()))
          // The long edge matches A4, so pages print at a normal paper size.
          const fit = 841.89 / Math.max(canvas.width, canvas.height)
          const page = pdf.addPage([canvas.width * fit, canvas.height * fit])
          page.drawImage(jpg, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
        }
        downloadBytes(await pdf.save(), 'scanned-document.pdf', 'application/pdf', onOutput)
        setStatus(`Saved ${scanFiles.length} ${scanFiles.length === 1 ? 'page' : 'pages'} to scanned-document.pdf.`)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not scan document.')
      }
    }
    const moveScanFile = (idx: number, dir: -1 | 1) => {
      const target = idx + dir
      if (target < 0 || target >= scanFiles.length) return
      setScanFiles(prev => {
        const next = [...prev]
        const [item] = next.splice(idx, 1)
        next.splice(target, 0, item!)
        return next
      })
      setScanPreviewIndex(target)
    }
    const removeScanFile = (idx: number) => {
      setScanFiles(prev => prev.filter((_, i) => i !== idx))
      setScanPreviewIndex(prev => Math.max(0, Math.min(prev, scanFiles.length - 2)))
    }
    const safeScanIdx = Math.min(scanPreviewIndex, Math.max(0, scanFiles.length - 1))
    return (
      <div className="form-stack">
        <label className="field">Choose document photo(s)<input type="file" accept="image/*" multiple onChange={e => { setScanFiles(Array.from(e.target.files ?? [])); setScanPreviewIndex(0); setStatus(''); setError('') }} /></label>
        {scanFiles.length > 0 && (
          <ul className="pc-scan-list" aria-label="Pages to scan">
            {scanFiles.map((file, idx) => (
              <li key={`${file.name}-${file.lastModified}-${idx}`} data-active={idx === safeScanIdx}>
                <button type="button" className="pc-scan-name button-ghost" style={{ border: 0, background: 'none', textAlign: 'left', padding: 0, color: 'inherit' }} onClick={() => setScanPreviewIndex(idx)}>
                  <strong>Page {idx + 1}</strong>
                  <span>{file.name}</span>
                </button>
                <div className="pc-scan-actions">
                  <button type="button" className="button button-ghost icon-button" aria-label={`Move page ${idx + 1} up`} disabled={idx === 0} onClick={() => moveScanFile(idx, -1)}><ArrowUp size={15} aria-hidden="true" /></button>
                  <button type="button" className="button button-ghost icon-button" aria-label={`Move page ${idx + 1} down`} disabled={idx >= scanFiles.length - 1} onClick={() => moveScanFile(idx, 1)}><ArrowDown size={15} aria-hidden="true" /></button>
                  <button type="button" className="button button-ghost icon-button" aria-label={`Remove page ${idx + 1}`} onClick={() => removeScanFile(idx)}><Trash2 size={15} aria-hidden="true" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="muted">Live preview updates as you adjust the filter. Crop photos first: edges are not detected or straightened, and text is not made searchable.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
          <label className="field">B&W threshold ({threshold})<input type="range" min={60} max={220} disabled={!bwMode} value={threshold} onChange={e => setThreshold(Number(e.target.value))} /></label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}><input type="checkbox" checked={bwMode} onChange={e => setBwMode(e.target.checked)} /> High-contrast B&W scan filter</label>
        </div>
        {error && <p className="intake-error" role="alert">{error}</p>}
        <div className="button-row">
          <button type="button" className="button button-primary" disabled={!scanFiles.length} onClick={() => void runScan()}><Download size={14} aria-hidden="true" /> Scan & export PDF{scanFiles.length ? ` (${scanFiles.length} ${scanFiles.length === 1 ? 'page' : 'pages'})` : ''}</button>
        </div>
        {status && <p className="muted" role="status">{status}</p>}
        <canvas ref={scanCanvas} style={{ display: 'none' }} />
        {scanPreview && <img src={scanPreview} alt={`Live scan preview of page ${safeScanIdx + 1}`} style={{ maxWidth: '100%', maxHeight: 420, border: '1px solid var(--line-mid)', borderRadius: 8, background: '#fff' }} />}
      </div>
    )
  }

  // word-editor & document-templates
  const switchMode = (next: 'rich' | 'markdown') => {
    if (next === editMode) return
    if (next === 'rich') {
      setRichHtml(sanitizeDocument(renderMarkdown(docBody)))
      setRichKey(k => k + 1)
    } else {
      setDocBody(blocksToMarkdown(htmlToBlocks(richHtml)))
    }
    setEditMode(next)
  }
  const currentBlocks = editMode === 'rich' ? htmlToBlocks(richHtml) : markdownToBlocks(docBody)
  const exportBlocks = withTitle(currentBlocks, docTitle)
  const needsTitleHeading = exportBlocks.length > currentBlocks.length
  const safeTitle = docTitle.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const renderedHtml = editMode === 'rich'
    ? sanitizeDocument(`${needsTitleHeading ? `<h1>${safeTitle}</h1>` : ''}${richHtml}`)
    : DOMPurify.sanitize(`${needsTitleHeading ? `<h1>${safeTitle}</h1>` : ''}${marked.parse(docBody)}`)
  const plainForCount = htmlToPlainText(renderedHtml)
  const words = plainForCount ? plainForCount.split(/\s+/).filter(Boolean).length : 0
  const readMins = words ? Math.max(1, Math.round(words / 220)) : 0
  const slug = fileSlug(docTitle)
  const visibleTemplates = tplCategory === 'All'
    ? DOCUMENT_TEMPLATES
    : DOCUMENT_TEMPLATES.filter(t => t.category === tplCategory)

  return (
    <div className="pc-office">
      <OfficeNav toolId={toolId} />

      {toolId === 'document-templates' && (
        <div className="form-stack">
          <div className="pc-tpl-cats" role="group" aria-label="Filter templates by category">
            {templateCategories.map(cat => (
              <button key={cat} type="button" aria-pressed={tplCategory === cat} onClick={() => setTplCategory(cat)}>
                {cat}
              </button>
            ))}
          </div>
          <div className="pc-tpl-grid" role="group" aria-label="Document templates">
            {visibleTemplates.map(tpl => (
              <button
                key={tpl.id}
                type="button"
                className="pc-tpl-card"
                aria-pressed={selectedTemplate === tpl.id}
                onClick={() => {
                  setSelectedTemplate(tpl.id)
                  setDocTitle(tpl.name)
                  setDocBody(tpl.content)
                  setRichHtml(sanitizeDocument(renderMarkdown(tpl.content)))
                  setRichKey(k => k + 1)
                  setStatus(`Loaded ${tpl.name} template.`)
                  setError('')
                }}
              >
                <span className="pc-tpl-tag">{tpl.category}</span>
                <strong>{tpl.name}</strong>
                <small>{tpl.summary}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="pc-office-bar">
        <div className="pc-office-seg" role="group" aria-label="Editor mode">
          <button type="button" aria-pressed={editMode === 'rich'} onClick={() => switchMode('rich')}>Rich text</button>
          <button type="button" aria-pressed={editMode === 'markdown'} onClick={() => switchMode('markdown')}>Markdown</button>
        </div>
        {toolId === 'word-editor' && (
          <>
            <label className="button" style={{ cursor: 'pointer', position: 'relative', overflow: 'hidden' }}>
              Open DOCX / MD / HTML / TXT
              <input
                type="file"
                aria-label="Open Word DOCX, Markdown, HTML, or text file"
                accept=".docx,.md,.markdown,.html,.htm,.txt,text/plain,text/markdown,text/html,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
                onChange={e => { void openDocumentFile(e.currentTarget.files?.[0]); e.currentTarget.value = '' }}
              />
            </label>
            <button type="button" className="button button-ghost" onClick={() => {
              safeStorage.removeItem(DRAFT_KEYS.word)
              setDocTitle('Paperclip Document')
              setDocBody(DEFAULT_DOC_MD)
              setRichHtml(sanitizeDocument(renderMarkdown(DEFAULT_DOC_MD)))
              setRichKey(k => k + 1)
              setStatus('Reset document to sample.')
              setError('')
            }}><RotateCcw size={14} aria-hidden="true" /> Reset sample</button>
          </>
        )}
      </div>

      <label className="field">Document title<input value={docTitle} onChange={e => setDocTitle(e.target.value)} /></label>

      {editMode === 'rich' ? (
        <Suspense fallback={<p className="muted" role="status">Loading rich text editor…</p>}>
          <RichTextComposer
            key={richKey}
            value={richHtml}
            label="Document content"
            onChange={change => setRichHtml(change.html)}
          />
        </Suspense>
      ) : (
        <>
          <TextField label="Document content (Markdown supported)" format="markdown" rows={10} value={docBody} onValueChange={setDocBody} />
          <div className="pc-doc-preview" role="region" aria-label="Document preview" dangerouslySetInnerHTML={{ __html: renderedHtml }} />
        </>
      )}

      <div className="pc-doc-stats" aria-live="polite">
        <span>{words.toLocaleString()} {words === 1 ? 'word' : 'words'}</span>
        <span>{plainForCount.length.toLocaleString()} chars</span>
        <span>~{readMins} min read</span>
      </div>

      <div className="button-row">
        <button type="button" className="button button-primary" onClick={() => {
          downloadBytes(blocksToDocx(exportBlocks, docTitle), `${slug}.docx`, DOCX)
          setError(''); setStatus(`Exported ${slug}.docx.`)
        }}><Download size={14} aria-hidden="true" /> Export Word (.docx)</button>
        <button type="button" className="button" onClick={() => void exportPdf(exportBlocks, docTitle || 'Document', `${slug}.pdf`)}><Download size={14} aria-hidden="true" /> Export PDF</button>
        <button type="button" className="button" onClick={() => {
          downloadBytes(new TextEncoder().encode(safeHtmlShell(docTitle || 'Document', renderedHtml)), `${slug}.html`, 'text/html')
          setError(''); setStatus(`Exported ${slug}.html.`)
        }}><Download size={14} aria-hidden="true" /> Export HTML</button>
        <button type="button" className="button" onClick={() => {
          const md = editMode === 'rich'
            ? blocksToMarkdown(exportBlocks)
            : `${needsTitleHeading ? `# ${docTitle.trim()}\n\n` : ''}${docBody}`
          downloadBytes(new TextEncoder().encode(md), `${slug}.md`, 'text/markdown')
          setError(''); setStatus(`Exported ${slug}.md.`)
        }}><Download size={14} aria-hidden="true" /> Export Markdown</button>
        <button type="button" className="button" onClick={() => {
          downloadBytes(new TextEncoder().encode(plainForCount), `${slug}.txt`, 'text/plain')
          setError(''); setStatus(`Exported ${slug}.txt.`)
        }}><Download size={14} aria-hidden="true" /> Export TXT</button>
      </div>
      {error && <p className="intake-error" role="alert">{error}</p>}
      {status && <p className="muted" role="status">{status}</p>}
    </div>
  )
}
