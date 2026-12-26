import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AnnotationMode, type PDFDocumentProxy, type PageViewport, type RenderTask } from 'pdfjs-dist'
import { degrees, PDFDocument, type PDFPage } from 'pdf-lib'
import {
  ChevronLeft, ChevronRight, Circle, Copy, Download, FileText, Highlighter, ImagePlus, Minus, MousePointer2,
  PenLine, Redo2, RotateCw, Search, Square, Trash2, Type, Undo2, Upload, ZoomIn, ZoomOut,
} from 'lucide-react'
import { keepDetails, PageCopier } from './copy-pages'
import { loadPdf, pdfErrorMessage } from './pdf-errors'
import { flattenPdfForm, inspectPdfForm, type FormScan, type FormValue } from './pdf-form-core'
import { pageText } from './pdf-text'
import { openPdf } from './pdfjs-open'
import './pdf-editor.css'

type Source = { id: number; file: File; task: ReturnType<typeof openPdf>; doc: PDFDocumentProxy; form: FormScan }
type PageEntry = { id: number; source: number; index: number; rotation: number }
type MarkType = 'text' | 'highlight' | 'redact' | 'signature' | 'image' | 'rectangle' | 'ellipse' | 'line'
type Point = { x: number; y: number }
type Mark = { id: number; type: MarkType; points: Point[]; text?: string; size?: number; imageData?: string; imageRatio?: number }
type Mode = 'select' | MarkType
type Props = { files?: File[]; onOutput?: (file: File) => void }
type PageView = { viewport: PageViewport; view: number[] }
type PendingImage = { data: string; ratio: number }

const MAX_BYTES = 60 * 1024 * 1024
const MAX_PAGES = 150
const describeError = (error: unknown) => pdfErrorMessage(error, 'Could not finish the PDF operation.')
const createId = (() => { let id = 0; return () => ++id })()
const imageCache = new Map<string, HTMLImageElement>()

function loadImage(data: string) {
  const cached = imageCache.get(data)
  if (cached?.complete && cached.naturalWidth) return Promise.resolve(cached)
  if (cached) return new Promise<HTMLImageElement>((resolve, reject) => {
    cached.addEventListener('load', () => resolve(cached), { once: true })
    cached.addEventListener('error', () => reject(new Error('Could not load the selected image.')), { once: true })
  })
  const image = new Image()
  imageCache.set(data, image)
  const ready = new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not load the selected image.'))
  })
  image.src = data
  return ready
}

function textToBlob(canvas: HTMLCanvasElement) {
  return new Promise<Uint8Array>((resolve, reject) => canvas.toBlob(async blob => {
    if (!blob) { reject(new Error('Could not prepare the flattened page image.')); return }
    resolve(new Uint8Array(await blob.arrayBuffer()))
  }, 'image/png'))
}

function drawMarks(context: CanvasRenderingContext2D, marks: Mark[], view: PageView, scale: number, clear = true) {
  const { viewport, view: box } = view
  const w = box[2] - box[0], h = box[3] - box[1]
  if (clear) context.clearRect(0, 0, context.canvas.width, context.canvas.height)
  for (const mark of marks) {
    if (mark.type === 'image') {
      if (!mark.imageData) continue
      const image = imageCache.get(mark.imageData)
      if (!image?.complete || !image.naturalWidth) {
        void loadImage(mark.imageData).then(() => drawMarks(context, marks, view, scale, clear)).catch(() => undefined)
        continue
      }
      const point = mark.points[0]
      if (!point) continue
      const [x, y] = viewport.convertToViewportPoint(box[0] + point.x * w, box[1] + point.y * h)
      const ratio = mark.imageRatio || image.naturalWidth / image.naturalHeight
      const width = Math.min(viewport.width * .34, viewport.height * .42 * ratio)
      const height = width / ratio
      const left = Math.max(0, Math.min(viewport.width - width, x - width / 2))
      const top = Math.max(0, Math.min(viewport.height - height, y - height / 2))
      context.drawImage(image, left, top, width, height)
      continue
    }
    if (mark.type === 'text') {
      const point = mark.points[0]
      const [x, y] = viewport.convertToViewportPoint(box[0] + point.x * w, box[1] + point.y * h)
      context.save()
      context.fillStyle = '#171612'
      context.font = `600 ${Math.max(9, (mark.size ?? 16) * scale)}px Inter, Arial, sans-serif`
      context.textBaseline = 'alphabetic'
      context.fillText(mark.text ?? '', x, y)
      context.restore()
      continue
    }
    if (mark.type === 'signature') {
      if (mark.points.length < 2) continue
      context.save()
      context.strokeStyle = '#152b84'
      context.lineWidth = Math.max(1.5, 2.2 * scale)
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.beginPath()
      mark.points.forEach((point, index) => {
        const [x, y] = viewport.convertToViewportPoint(box[0] + point.x * w, box[1] + point.y * h)
        if (index === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      })
      context.stroke()
      context.restore()
      continue
    }
    const [first, second] = mark.points
    if (!first || !second) continue
    const [x1, y1] = viewport.convertToViewportPoint(box[0] + first.x * w, box[1] + first.y * h)
    const [x2, y2] = viewport.convertToViewportPoint(box[0] + second.x * w, box[1] + second.y * h)
    context.save()
    if (mark.type === 'rectangle' || mark.type === 'ellipse' || mark.type === 'line') {
      context.strokeStyle = '#2268d9'
      context.lineWidth = Math.max(1.5, 2 * scale)
      context.beginPath()
      if (mark.type === 'line') { context.moveTo(x1, y1); context.lineTo(x2, y2) }
      else if (mark.type === 'rectangle') context.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
      else context.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2)
      context.stroke(); context.restore(); continue
    }
    if (mark.type === 'redact') context.fillStyle = '#000000'
    else context.fillStyle = 'rgb(255 220 32 / 38%)'
    context.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
    if (mark.type === 'highlight') {
      context.strokeStyle = 'rgb(207 166 0 / 78%)'
      context.lineWidth = Math.max(1, scale)
      context.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
    }
    context.restore()
  }
}

export default function PdfEditorTool({ files: incoming = [], onOutput }: Props) {
  const [sources, setSources] = useState<Source[]>([])
  const sourcesRef = useRef<Source[]>([])
  const [pages, setPages] = useState<PageEntry[]>([])
  const [selectedId, setSelectedId] = useState<number>()
  const [marks, setMarks] = useState<Record<number, Mark[]>>({})
  const [redoMarks, setRedoMarks] = useState<Record<number, Mark[]>>({})
  const [formValues, setFormValues] = useState<Record<number, Record<string, FormValue>>>({})
  const [mode, setMode] = useState<Mode>('select')
  const [zoom, setZoom] = useState(1)
  const [text, setText] = useState('')
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null)
  const [search, setSearch] = useState('')
  const [searchResults, setSearchResults] = useState<PageEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [stageWidth, setStageWidth] = useState(860)
  const fileInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const pageArea = useRef<HTMLDivElement>(null)
  const pageCanvas = useRef<HTMLCanvasElement>(null)
  const markCanvas = useRef<HTMLCanvasElement>(null)
  const renderTask = useRef<RenderTask | null>(null)
  const currentView = useRef<PageView | null>(null)
  const drawStart = useRef<Point | null>(null)
  const draftPoints = useRef<Point[]>([])
  const seenFiles = useRef(new WeakSet<File>())
  const pageId = useRef(1)
  const activeEntry = pages.find(page => page.id === selectedId)
  const activeIndex = pages.findIndex(page => page.id === selectedId)
  const activeSource = activeEntry ? sources.find(source => source.id === activeEntry.source) : undefined
  const pageMarks = selectedId ? marks[selectedId] ?? [] : []

  useEffect(() => { sourcesRef.current = sources }, [sources])
  useEffect(() => {
    const element = pageArea.current
    if (!element) return
    const observer = new ResizeObserver(entries => setStageWidth(Math.max(250, entries[0]?.contentRect.width ?? 860)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [sources.length])
  useEffect(() => () => {
    renderTask.current?.cancel()
    for (const source of sourcesRef.current) void source.task.destroy()
  }, [])

  const appendFiles = useCallback(async (selected: File[]) => {
    const pdfFiles = selected.filter(file => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
    if (!pdfFiles.length) { setError('Choose a PDF file.'); return }
    setBusy(true); setError(''); setStatus('Opening PDF…')
    try {
      const base = sourcesRef.current
      if (base.length + pdfFiles.length > 8) throw new Error('Open up to eight PDF files in one project.')
      if ([...base.map(source => source.file), ...pdfFiles].reduce((sum, file) => sum + file.size, 0) > MAX_BYTES) throw new Error('The combined PDF size limit is 60 MiB.')
      const additions: Source[] = []
      const newPages: PageEntry[] = []
      for (const file of pdfFiles) {
        const bytes = await file.arrayBuffer()
        const form = inspectPdfForm(await loadPdf(bytes.slice(0)))
        const task = openPdf(new Uint8Array(bytes))
        const doc = await task.promise
        if (base.reduce((count, source) => count + source.doc.numPages, 0) + additions.reduce((count, source) => count + source.doc.numPages, 0) + doc.numPages > MAX_PAGES) {
          await task.destroy()
          throw new Error(`A project can contain up to ${MAX_PAGES} pages.`)
        }
        const source = { id: createId(), file, task, doc, form }
        additions.push(source)
        for (let index = 0; index < doc.numPages; index++) newPages.push({ id: pageId.current++, source: source.id, index, rotation: 0 })
      }
      additions.forEach(source => seenFiles.current.add(source.file))
      const nextSources = [...base, ...additions]
      const nextPages = [...pages, ...newPages]
      sourcesRef.current = nextSources
      setFormValues(previous => {
        const next = { ...previous }
        additions.forEach(source => { next[source.id] = Object.fromEntries(source.form.fields.map(field => [field.name, field.value])) })
        return next
      })
      setSources(nextSources); setPages(nextPages); setSelectedId(id => id ?? newPages[0]?.id)
      setStatus(`Opened ${newPages.length} ${newPages.length === 1 ? 'page' : 'pages'}.`)
    } catch (reason) {
      setError(describeError(reason)); setStatus('')
    } finally { setBusy(false) }
  }, [pages])

  useEffect(() => {
    const unseen = incoming.filter(file => !seenFiles.current.has(file))
    if (unseen.length) { unseen.forEach(file => seenFiles.current.add(file)); void appendFiles(unseen) }
  }, [incoming, appendFiles])

  useEffect(() => {
    if (!activeEntry || !activeSource || !pageCanvas.current || !markCanvas.current) return
    let live = true
    renderTask.current?.cancel()
    setStatus('Rendering page…')
    const draw = async () => {
      try {
        const page = await activeSource.doc.getPage(activeEntry.index + 1)
        if (!live || !pageCanvas.current || !markCanvas.current) return
        const rotation = ((page.rotate + activeEntry.rotation) % 360 + 360) % 360
        const baseViewport = page.getViewport({ scale: 1, rotation })
        const scale = Math.min(1, stageWidth / baseViewport.width, 1200 / Math.max(baseViewport.width, baseViewport.height)) * zoom
        const viewport = page.getViewport({ scale, rotation })
        const canvas = pageCanvas.current
        canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height))
        const overlay = markCanvas.current
        overlay.width = canvas.width; overlay.height = canvas.height
        currentView.current = { viewport, view: [...page.view] }
        const task = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_FORMS })
        renderTask.current = task
        await task.promise
        if (!live || !markCanvas.current) return
        const context = markCanvas.current.getContext('2d')
        if (context) drawMarks(context, marks[activeEntry.id] ?? [], { viewport, view: [...page.view] }, scale)
        setStatus('')
      } catch (reason) {
        if (live && !(reason instanceof Error && reason.name === 'RenderingCancelledException')) { setError(describeError(reason)); setStatus('') }
      }
    }
    void draw()
    return () => { live = false; renderTask.current?.cancel() }
  }, [activeEntry, activeSource, marks, stageWidth, zoom])

  function updatePages(next: PageEntry[], selected = selectedId, message = '') {
    setPages(next); setSelectedId(selected); setStatus(message); setError('')
  }
  function movePage(direction: -1 | 1) {
    if (activeIndex < 0) return
    const target = activeIndex + direction
    if (target < 0 || target >= pages.length) return
    const next = [...pages]
    ;[next[activeIndex], next[target]] = [next[target], next[activeIndex]]
    updatePages(next, selectedId, 'Page order updated.')
  }
  function duplicatePage() {
    if (!activeEntry || pages.length >= MAX_PAGES) return
    const clone = { ...activeEntry, id: pageId.current++ }
    const next = [...pages.slice(0, activeIndex + 1), clone, ...pages.slice(activeIndex + 1)]
    setMarks(old => ({ ...old, [clone.id]: [...(old[activeEntry.id] ?? [])] }))
    updatePages(next, clone.id, 'Page duplicated.')
  }
  function deletePage() {
    if (!activeEntry || pages.length < 2) return
    const next = pages.filter(page => page.id !== activeEntry.id)
    setMarks(old => { const copy = { ...old }; delete copy[activeEntry.id]; return copy })
    updatePages(next, next[Math.min(activeIndex, next.length - 1)].id, 'Page removed from this export.')
  }
  function addMark(mark: Omit<Mark, 'id'>) {
    if (!selectedId) return
    setMarks(old => ({ ...old, [selectedId]: [...(old[selectedId] ?? []), { ...mark, id: createId() }] }))
    setRedoMarks(old => ({ ...old, [selectedId]: [] }))
    setError(''); setStatus('Edit added to the page.')
  }
  function undo() {
    if (!selectedId) return
    const current = marks[selectedId] ?? []
    if (!current.length) return
    const removed = current.at(-1)!
    setMarks(old => ({ ...old, [selectedId]: current.slice(0, -1) }))
    setRedoMarks(old => ({ ...old, [selectedId]: [...(old[selectedId] ?? []), removed] }))
  }
  function redo() {
    if (!selectedId) return
    const redo = redoMarks[selectedId] ?? []
    const next = redo.at(-1)
    if (!next) return
    setMarks(old => ({ ...old, [selectedId]: [...(old[selectedId] ?? []), next] }))
    setRedoMarks(old => ({ ...old, [selectedId]: redo.slice(0, -1) }))
  }
  function pdfPoint(x: number, y: number): Point {
    const view = currentView.current
    if (!view) return { x: 0, y: 0 }
    const [pdfX, pdfY] = view.viewport.convertToPdfPoint(x, y)
    return {
      x: Math.max(0, Math.min(1, (pdfX - view.view[0]) / (view.view[2] - view.view[0]))),
      y: Math.max(0, Math.min(1, (pdfY - view.view[1]) / (view.view[3] - view.view[1]))),
    }
  }
  function redrawDraft(points: Point[] | null) {
    if (!markCanvas.current || !currentView.current || !activeEntry) return
    const context = markCanvas.current.getContext('2d')
    if (!context) return
    drawMarks(context, marks[activeEntry.id] ?? [], currentView.current, currentView.current.viewport.scale)
    if (!points?.length) return
    const draftType = mode === 'signature' || mode === 'redact' || mode === 'rectangle' || mode === 'ellipse' || mode === 'line' ? mode : 'highlight'
    const draftMark: Mark = { id: -1, type: draftType, points: mode === 'signature' ? points : points.length === 1 ? [points[0], points[0]] : [points[0], points.at(-1)!] }
    drawMarks(context, [draftMark], currentView.current, currentView.current.viewport.scale, false)
  }
  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (mode === 'select' || !activeEntry) return
    const point = pdfPoint(event.nativeEvent.offsetX, event.nativeEvent.offsetY)
    if (mode === 'image') {
      if (!pendingImage) { setError('Choose an image before placing it.'); return }
      addMark({ type: 'image', points: [point], imageData: pendingImage.data, imageRatio: pendingImage.ratio })
      setPendingImage(null); setMode('select')
      return
    }
    if (mode === 'text') {
      if (!text.trim()) { setError('Enter text before placing it on the page.'); return }
      addMark({ type: 'text', points: [point], text: text.trim(), size: 16 })
      return
    }
    drawStart.current = point; draftPoints.current = [point]; event.currentTarget.setPointerCapture(event.pointerId)
  }
  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawStart.current) return
    const point = pdfPoint(event.nativeEvent.offsetX, event.nativeEvent.offsetY)
    const next = mode === 'signature' ? [...draftPoints.current, point] : [drawStart.current, point]
    draftPoints.current = next; redrawDraft(next)
  }
  function onPointerUp() {
    if (!drawStart.current || !activeEntry) return
    const points = draftPoints.current
    if (mode === 'signature' && points.length > 1) addMark({ type: 'signature', points })
    else if (points.length > 1 && (mode === 'highlight' || mode === 'redact' || mode === 'rectangle' || mode === 'ellipse' || mode === 'line')) addMark({ type: mode, points: [points[0], points.at(-1)!] })
    drawStart.current = null; draftPoints.current = []
  }

  async function searchDocument() {
    const query = search.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
    if (!query) { setSearchResults([]); return }
    setBusy(true); setError(''); setStatus('Searching text…')
    try {
      const matches: PageEntry[] = []
      for (const entry of pages) {
        const source = sources.find(item => item.id === entry.source)
        if (!source) continue
        const page = await source.doc.getPage(entry.index + 1)
        const text = pageText((await page.getTextContent()).items).replace(/\s+/g, ' ').toLocaleLowerCase()
        if (text.includes(query)) matches.push(entry)
      }
      setSearchResults(matches); setStatus(matches.length ? `Found ${matches.length} matching ${matches.length === 1 ? 'page' : 'pages'}.` : 'No matching text found.')
    } catch (reason) { setError(describeError(reason)); setStatus('') }
    finally { setBusy(false) }
  }

  async function startBlank() {
    const doc = await PDFDocument.create()
    doc.addPage([612, 792])
    const bytes = await doc.save()
    await appendFiles([new File([new Uint8Array(bytes).buffer as ArrayBuffer], 'blank-page.pdf', { type: 'application/pdf' })])
  }

  async function exportPdf() {
    if (!pages.length || busy) return
    setBusy(true); setError(''); setStatus('Preparing PDF…')
    const formTasks: ReturnType<typeof openPdf>[] = []
    try {
      const out = await PDFDocument.create()
      const pdfSources = new Map<number, PDFDocument>()
      const renderedSources = new Map<number, PDFDocumentProxy>()
      const usedSourceIds = new Set(pages.map(page => page.source))
      for (const source of sources.filter(item => usedSourceIds.has(item.id))) {
        if (source.form.unsupported.length) throw new Error(`Cannot export ${source.file.name}: unsupported form fields (${source.form.unsupported.join(', ')}).`)
        const sourcePdf = await PDFDocument.load(new Uint8Array(await source.file.arrayBuffer()))
        if (source.form.fields.length) {
          flattenPdfForm(sourcePdf, source.form.fields, formValues[source.id] ?? {})
          // Render marked pages from the filled, flattened source so that the
          // rasterized version includes the values entered in the form.
          const updated = await sourcePdf.save()
          const task = openPdf(updated)
          formTasks.push(task)
          renderedSources.set(source.id, await task.promise)
        }
        pdfSources.set(source.id, sourcePdf)
      }
      // A page can share resources with its neighbours, so once any page of a
      // PDF is redacted every page of that PDF is rebuilt as an image. Nothing
      // is copied from the original file.
      const redactedSources = new Set(pages.filter(page => marks[page.id]?.some(mark => mark.type === 'redact')).map(page => page.source))
      const copier = new PageCopier(out)
      const untouched = new Map<number, PDFPage>()
      for (const [id, sourcePdf] of pdfSources) {
        const plain = redactedSources.has(id) ? [] : pages.filter(page => page.source === id && !marks[page.id]?.length)
        if (plain.length) (await copier.copy(sourcePdf, plain.map(page => page.index))).forEach((page, i) => untouched.set(plain[i].id, page))
      }
      let flattened = 0
      for (const entry of pages) {
        const source = sources.find(item => item.id === entry.source)
        const sourcePdf = pdfSources.get(entry.source)
        if (!source || !sourcePdf) throw new Error('A source PDF is no longer available.')
        const pageMarks = marks[entry.id] ?? []
        await Promise.all(pageMarks.filter(mark => mark.type === 'image' && mark.imageData).map(mark => loadImage(mark.imageData!)))
        const page = untouched.get(entry.id)
        if (page) {
          const currentRotation = page.getRotation().angle
          page.setRotation(degrees((currentRotation + entry.rotation + 360) % 360))
          out.addPage(page)
          continue
        }
        const original = await (renderedSources.get(source.id) ?? source.doc).getPage(entry.index + 1)
        const rotation = ((original.rotate + entry.rotation) % 360 + 360) % 360
        const base = original.getViewport({ scale: 1, rotation })
        const scale = Math.min(2, 3000 / Math.max(base.width, base.height))
        const viewport = original.getViewport({ scale, rotation })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height))
        await original.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_FORMS }).promise
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Could not render an edited page.')
        // This canvas already contains the rendered PDF page. Only the preview
        // overlay should be cleared before drawing marks.
        drawMarks(context, pageMarks, { viewport, view: [...original.view] }, scale, false)
        flattened++
        const png = await textToBlob(canvas)
        const image = await out.embedPng(png)
        const output = out.addPage([viewport.width / scale, viewport.height / scale])
        output.drawImage(image, { x: 0, y: 0, width: output.getWidth(), height: output.getHeight() })
        canvas.width = canvas.height = 0
      }
      copier.relink()
      // A redacted file must not carry the original's title or author.
      if (pdfSources.size === 1 && !redactedSources.size) keepDetails(out, [...pdfSources.values()][0])
      out.setProducer('Paperclip PDF Studio')
      const bytes = await out.save()
      const file = new File([new Uint8Array(bytes).buffer as ArrayBuffer], 'edited-document.pdf', { type: 'application/pdf' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a'); link.href = url; link.download = file.name; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1200)
      onOutput?.(file)
      setStatus(`Exported ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}.${flattened ? ` ${flattened} ${flattened === 1 ? 'was' : 'were'} saved as ${flattened === 1 ? 'an image' : 'images'}, so ${flattened === 1 ? 'its' : 'their'} text can no longer be selected.` : ''}`)
    } catch (reason) { setError(describeError(reason)); setStatus('') }
    finally { await Promise.all(formTasks.map(task => task.destroy())); setBusy(false) }
  }

  function clearProject() {
    for (const source of sourcesRef.current) void source.task.destroy()
    sourcesRef.current = []; setSources([]); setPages([]); setSelectedId(undefined); setMarks({}); setRedoMarks({}); setFormValues({}); setSearchResults([]); setPendingImage(null); setError(''); setStatus('Project cleared.')
  }

  const [pageDimensions, setPageDimensions] = useState('')
  useEffect(() => {
    let live = true
    if (!activeSource || !activeEntry) { setPageDimensions(''); return () => { live = false } }
    void activeSource.doc.getPage(activeEntry.index + 1).then(page => {
      const view = page.getViewport({ scale: 1, rotation: page.rotate + activeEntry.rotation })
      if (live) setPageDimensions(`${Math.round(view.width)} × ${Math.round(view.height)} pt`)
    }).catch(() => { if (live) setPageDimensions('') })
    return () => { live = false }
  }, [activeEntry, activeSource])

  return <section className="jk-pdf-editor" aria-label="PDF Editor workspace">
    <input ref={fileInput} className="jk-pdf-file-input" aria-label="Add PDF files" type="file" multiple accept=".pdf,application/pdf" onChange={event => { const selected = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; void appendFiles(selected) }} />
    <input ref={imageInput} className="jk-pdf-file-input" aria-label="Choose an image to place" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (!file) return
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('Choose a PNG, JPEG, or WebP image.'); return }
      if (file.size > 20 * 1024 * 1024) { setError('Choose an image smaller than 20 MiB.'); return }
      void (async () => {
        try {
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the selected image.'))
            reader.onerror = () => reject(new Error('Could not read the selected image.'))
            reader.readAsDataURL(file)
          })
          const image = await loadImage(data)
          setPendingImage({ data, ratio: image.naturalWidth / image.naturalHeight })
          setMode('image'); setError(''); setStatus('Click the page where you want to place the image.')
        } catch (reason) { setError(describeError(reason)) }
      })()
    }} />
    {!pages.length ? <div className="jk-pdf-empty">
      <span className="jk-pdf-empty-icon"><FileText size={25} /></span>
      <h2>Drop a PDF to edit</h2>
      <p>Several PDFs can be merged into one document. Files stay in this browser tab.</p>
      <div className="jk-pdf-empty-actions"><button type="button" onClick={() => fileInput.current?.click()}><Upload size={15} /> Choose files</button><button type="button" className="subtle" onClick={() => void startBlank()}>Start with a blank page</button></div>
    </div> : <>
      <div className="jk-pdf-editor-topline"><div><span>PDF Editor</span><small>Files never leave this device.</small></div><button type="button" className="jk-pdf-export" disabled={busy} onClick={() => void exportPdf()}><Download size={15} /> {busy ? 'Working…' : 'Export PDF'}</button></div>
      <div className="jk-pdf-toolbar" role="toolbar" aria-label="PDF editing tools">
        <button type="button" aria-pressed={mode === 'select'} onClick={() => setMode('select')}><MousePointer2 size={15} /> Select</button>
        <button type="button" aria-pressed={mode === 'text'} onClick={() => setMode('text')}><Type size={15} /> Add text</button>
        <button type="button" aria-pressed={mode === 'highlight'} onClick={() => setMode('highlight')}><Highlighter size={15} /> Highlight</button>
        <button type="button" aria-pressed={mode === 'image'} onClick={() => imageInput.current?.click()}><ImagePlus size={15} /> Image</button>
        <button type="button" aria-pressed={mode === 'signature'} onClick={() => setMode('signature')}><PenLine size={15} /> Sign</button>
        <button type="button" aria-pressed={mode === 'redact'} onClick={() => setMode('redact')}><span className="jk-redact-symbol" /> Redact</button>
        <button type="button" aria-pressed={mode === 'rectangle'} onClick={() => setMode('rectangle')}><Square size={15} /> Rectangle</button>
        <button type="button" aria-pressed={mode === 'ellipse'} onClick={() => setMode('ellipse')}><Circle size={15} /> Ellipse</button>
        <button type="button" aria-pressed={mode === 'line'} onClick={() => setMode('line')}><Minus size={15} /> Line</button>
        <span className="jk-pdf-toolbar-divider" />
        <button type="button" aria-label="Undo" disabled={!pageMarks.length} onClick={undo}><Undo2 size={15} /></button>
        <button type="button" aria-label="Redo" disabled={!redoMarks[selectedId ?? -1]?.length} onClick={redo}><Redo2 size={15} /></button>
        <button type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(.5, +(value - .1).toFixed(1)))}><ZoomOut size={15} /></button>
        <span className="jk-pdf-zoom-label">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(2, +(value + .1).toFixed(1)))}><ZoomIn size={15} /></button>
      </div>
      {mode === 'text' && <label className="jk-pdf-text-input">Text to add<input value={text} onChange={event => setText(event.target.value)} placeholder="Type, then click a page" maxLength={240} /></label>}
      <div className="jk-pdf-editor-layout">
        <aside className="jk-pdf-pages-panel" aria-label="Pages">
          <div className="jk-pdf-panel-title"><strong>Pages</strong><span>{pages.length}</span></div>
          <ol>{pages.map((entry, index) => {
            const source = sources.find(item => item.id === entry.source)
            return <li key={entry.id}><button type="button" aria-current={entry.id === selectedId ? 'page' : undefined} onClick={() => setSelectedId(entry.id)}><span className="jk-pdf-page-num">{index + 1}</span><span><strong>{source?.file.name ?? 'PDF'}</strong><small>Page {entry.index + 1}{entry.rotation ? ` · ${entry.rotation}°` : ''}</small></span></button></li>
          })}</ol>
          <button type="button" className="jk-pdf-add-file" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={14} /> Add PDFs</button>
        </aside>
        <div className="jk-pdf-page-center">
          <div className="jk-pdf-page-actions">
            <button type="button" title="Previous page" aria-label="Previous page" disabled={activeIndex <= 0} onClick={() => setSelectedId(pages[activeIndex - 1]?.id)}><ChevronLeft size={17} /></button>
            <span>{activeIndex + 1} / {pages.length}</span>
            <button type="button" title="Next page" aria-label="Next page" disabled={activeIndex < 0 || activeIndex >= pages.length - 1} onClick={() => setSelectedId(pages[activeIndex + 1]?.id)}><ChevronRight size={17} /></button>
            <span className="jk-pdf-page-action-gap" />
            <button type="button" title="Rotate 90°" aria-label="Rotate 90°" onClick={() => activeEntry && updatePages(pages.map(page => page.id === activeEntry.id ? { ...page, rotation: (page.rotation + 90) % 360 } : page), selectedId, 'Page rotated.')}><RotateCw size={15} /></button>
            <button type="button" title="Move page up" aria-label="Move page up" disabled={activeIndex <= 0} onClick={() => movePage(-1)}><ChevronLeft size={15} /></button>
            <button type="button" title="Move page down" aria-label="Move page down" disabled={activeIndex < 0 || activeIndex >= pages.length - 1} onClick={() => movePage(1)}><ChevronRight size={15} /></button>
            <button type="button" title="Duplicate page" aria-label="Duplicate page" disabled={pages.length >= MAX_PAGES} onClick={duplicatePage}><Copy size={15} /></button>
            <button type="button" title="Delete page" aria-label="Delete page" disabled={pages.length < 2} onClick={deletePage}><Trash2 size={15} /></button>
          </div>
          <div className="jk-pdf-page-stage" ref={pageArea}>
            <div className="jk-pdf-canvas-stack" data-mode={mode} hidden={!activeEntry}>
              <canvas ref={pageCanvas} aria-label={`PDF page ${activeIndex + 1}`} />
              <canvas ref={markCanvas} aria-label="PDF page annotations" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
            </div>
            {!activeEntry && <span>No page selected.</span>}
          </div>
          <p className="jk-pdf-status" role="status">{status || (mode === 'redact' ? 'Drag a box over content. On export, every page of a redacted PDF is rebuilt as an image so nothing hidden survives.' : mode === 'signature' ? 'Draw your signature on the page.' : mode === 'text' ? 'Enter text above, then click the page to place it.' : mode === 'image' ? 'Choose an image, then click the page to place it.' : mode === 'rectangle' || mode === 'ellipse' || mode === 'line' ? 'Drag on the page to draw the shape.' : 'Select a tool to edit the page. Pages you mark up are exported as images.')}</p>
        </div>
        <aside className="jk-pdf-properties" aria-label="Page properties">
          <div className="jk-pdf-panel-title"><strong>Properties</strong></div>
          <dl><dt>Document</dt><dd>{activeSource?.file.name ?? '—'}</dd><dt>Page</dt><dd>{activeIndex + 1} of {pages.length}</dd><dt>Dimensions</dt><dd>{pageDimensions || '—'}</dd><dt>Rotation</dt><dd>{activeEntry?.rotation ?? 0}°</dd><dt>Edits</dt><dd>{pageMarks.length}</dd></dl>
          {activeSource && (activeSource.form.fields.length > 0 || activeSource.form.unsupported.length > 0) && <div className="jk-pdf-form-fields">
            <strong>Form fields</strong>
            <p>Values are applied and flattened on export. The preview shows the original form.</p>
            {activeSource.form.unsupported.length > 0 && <p role="alert">Unsupported form fields: {activeSource.form.unsupported.join(', ')}. These documents cannot be exported here.</p>}
            {activeSource.form.fields.map(field => {
              const value = formValues[activeSource.id]?.[field.name] ?? field.value
              const update = (next: FormValue) => setFormValues(previous => ({ ...previous, [activeSource.id]: { ...previous[activeSource.id], [field.name]: next } }))
              return <label key={field.name}><span>{field.name}</span>{field.kind === 'checkbox'
                ? <input type="checkbox" disabled={field.readOnly} checked={Boolean(value)} onChange={event => update(event.target.checked)} />
                : field.kind === 'select' || field.kind === 'radio'
                  ? <select disabled={field.readOnly} value={String(value)} onChange={event => update(event.target.value)}><option value="">No selection</option>{value && !field.choices?.includes(String(value)) && <option value={String(value)}>{String(value)}</option>}{field.choices?.map(choice => <option key={choice} value={choice}>{choice}</option>)}</select>
                  : field.multiline
                    ? <textarea disabled={field.readOnly} maxLength={field.maxLength} value={String(value)} onChange={event => update(event.target.value)} />
                    : <input type="text" disabled={field.readOnly} maxLength={field.maxLength} value={String(value)} onChange={event => update(event.target.value)} />}</label>
            })}
          </div>}
          <div className="jk-pdf-search"><label htmlFor="jk-pdf-search">Search text</label><div><input id="jk-pdf-search" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void searchDocument() }} placeholder="Find in PDF" /><button type="button" aria-label="Search PDF" disabled={busy} onClick={() => void searchDocument()}><Search size={15} /></button></div>
            {searchResults.length > 0 && <ul>{searchResults.map(result => { const position = pages.findIndex(page => page.id === result.id); return <li key={result.id}><button type="button" onClick={() => setSelectedId(result.id)}>Page {position + 1}</button></li> })}</ul>}
          </div>
        </aside>
      </div>
      <div className="jk-pdf-editor-footer">
        <span>{pages.length} {pages.length === 1 ? 'page' : 'pages'} · {sources.length} {sources.length === 1 ? 'PDF' : 'PDFs'} · {activeSource?.file.name ?? ''}</span>
        <div><button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>Add PDFs</button><button type="button" disabled={busy} onClick={clearProject}>Clear project</button></div>
      </div>
      {error && <p className="jk-pdf-error" role="alert">{error}</p>}
    </>}
    {!pages.length && (error || status) && <p className={error ? 'jk-pdf-error' : 'jk-pdf-status'} role={error ? 'alert' : 'status'}>{error || status}</p>}
  </section>
}
