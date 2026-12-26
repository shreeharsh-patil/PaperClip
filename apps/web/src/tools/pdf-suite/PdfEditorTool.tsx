import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { AnnotationMode, type RenderTask } from 'pdfjs-dist'
import { PDFDocument } from 'pdf-lib'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Bold,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  Grid2x2,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  PenLine,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Search,
  Square,
  Stamp,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
  Upload,
  UserCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  HIGHLIGHT_SWATCHES,
  INK_SWATCHES,
  clamp,
  drawMarksOnCanvas,
  exportEditedPdf,
  formatSignatureDate,
  hitTestMark,
  isAspectLocked,
  isImageLike,
  isLineLike,
  loadImageCached,
  markBounds,
  moveMark,
  normalizeRect,
  parseTargetPageIndices,
  placementRect,
  pointFromClient,
  reorderArray,
  resizeMark,
  rotateMarkByAngle,
  rotateMarkClockwise90,
  type EditorSource,
  type FontFamily,
  type Handle,
  type Mark,
  type MarkType,
  type PageEntry,
  type Point,
  type TextAlign,
} from './pdf-editor-core'
import { loadPdf, pdfErrorMessage } from './pdf-errors'
import { inspectPdfForm, type FormValue } from './pdf-form-core'
import { pageText } from './pdf-text'
import { openPdf } from './pdfjs-open'
import { baseName } from './pdf-ui'
import SignatureModal, { type CreatedSignature } from './SignatureModal'
import './pdf-editor.css'

type Mode = 'select' | MarkType
type Props = { toolId?: string; files?: File[]; onOutput?: (file: File) => void }
type PendingPlacement = {
  kind: 'signature' | 'initials' | 'image' | 'stamp'
  dataUrl: string
  ratio: number
  label: string
  sigKind?: 'draw' | 'type' | 'upload'
}
type MarksMap = Record<number, Mark[]>
type InteractionState =
  | { kind: 'move'; markId: number; start: Point; initial: Mark; snapshot: MarksMap }
  | { kind: 'resize'; markId: number; handle: Handle; start: Point; initial: Mark; snapshot: MarksMap }
  | { kind: 'draw-shape'; start: Point; points: Point[]; snapshot: MarksMap }

const MAX_BYTES = 60 * 1024 * 1024
const MAX_PAGES = 150
const MAX_FILES = 8
const MAX_HISTORY = 60
const describeError = (error: unknown) => pdfErrorMessage(error, 'Could not finish the PDF operation.')
const createId = (() => { let id = 0; return () => ++id })()

const TOOL_META: Record<string, { title: string; subtitle: string; suffix: string; defaultMode: Mode; defaultGrid?: boolean }> = {
  'pdf-sign': {
    title: 'Sign PDF',
    subtitle: 'Create a signature, initials, date, or text and place it on any exact page and position.',
    suffix: 'signed',
    defaultMode: 'select',
  },
  'pdf-annotate': {
    title: 'PDF Annotator',
    subtitle: 'Highlight, underline, draw, add comments, shapes, rich text, or signatures locally.',
    suffix: 'annotated',
    defaultMode: 'highlight',
  },
  'pdf-organizer': {
    title: 'Page Organizer',
    subtitle: 'Drag to reorder, rotate, duplicate, insert blank pages, or click any page to edit.',
    suffix: 'organized',
    defaultMode: 'select',
    defaultGrid: true,
  },
  'pdf-editor': {
    title: 'PDF Editor',
    subtitle: 'Edit pages, add rich text, sign, whiteout, annotate, fill forms, and permanently redact.',
    suffix: 'edited',
    defaultMode: 'select',
  },
}

const cloneMarks = (map: MarksMap): MarksMap => {
  const copy: MarksMap = {}
  for (const key of Object.keys(map)) {
    const id = Number(key)
    copy[id] = map[id].map(mark => ({
      ...mark,
      points: mark.points?.map(p => ({ ...p })),
      strokes: mark.strokes?.map(s => s.map(p => ({ ...p }))),
    }))
  }
  return copy
}

const safeCapture = (target: Element, pointerId: number) => {
  try { target.setPointerCapture(pointerId) } catch { /* ignore unsupported synthetic events */ }
}

function PageThumbCanvas({ source, index, rotation, size = 84 }: { source?: EditorSource; index: number; rotation: number; size?: number }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!source) return
    let live = true
    let task: RenderTask | undefined
    void (async () => {
      try {
        const page = await source.doc.getPage(index + 1)
        if (!live) return
        const totalRot = ((page.rotate + rotation) % 360 + 360) % 360
        const base = page.getViewport({ scale: 1, rotation: totalRot })
        const scale = size / Math.max(base.width, base.height)
        const viewport = page.getViewport({ scale: Math.max(0.08, scale), rotation: totalRot })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.ceil(viewport.width))
        canvas.height = Math.max(1, Math.ceil(viewport.height))
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        task = page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE })
        await task.promise
        if (!live) { canvas.width = canvas.height = 0; return }
        setUrl(canvas.toDataURL('image/jpeg', 0.72))
        canvas.width = canvas.height = 0
      } catch { /* cancelled or unreadable thumbnail */ }
    })()
    return () => { live = false; task?.cancel() }
  }, [source, index, rotation, size])

  if (!url) return <span className="jk-pdf-thumb-placeholder" aria-hidden="true" />
  return <img src={url} alt="" className="jk-pdf-thumb-img" draggable={false} />
}

export default function PdfEditorTool({ toolId = 'pdf-editor', files: incoming = [], onOutput }: Props) {
  const meta = TOOL_META[toolId] ?? TOOL_META['pdf-editor']
  const isSignTool = toolId === 'pdf-sign'

  const [sources, setSources] = useState<EditorSource[]>([])
  const sourcesRef = useRef<EditorSource[]>([])
  const [pages, setPages] = useState<PageEntry[]>([])
  const pagesRef = useRef<PageEntry[]>([])
  const [selectedId, setSelectedId] = useState<number>()
  const [selectedMarkId, setSelectedMarkId] = useState<number | null>(null)
  const [editingTextId, setEditingTextId] = useState<number | null>(null)
  const [marks, setMarks] = useState<MarksMap>({})
  const marksRef = useRef<MarksMap>({})
  const [undoStack, setUndoStack] = useState<MarksMap[]>([])
  const [redoStack, setRedoStack] = useState<MarksMap[]>([])
  const [formValues, setFormValues] = useState<Record<number, Record<string, FormValue>>>({})

  const [viewMode, setViewMode] = useState<'edit' | 'grid'>(meta.defaultGrid ? 'grid' : 'edit')
  const [mode, setMode] = useState<Mode>(meta.defaultMode)
  const [zoom, setZoom] = useState(1)
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 860, h: 660 })
  const [pageMeta, setPageMeta] = useState<{ w: number; h: number }>({ w: 612, h: 792 })
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const [pageJump, setPageJump] = useState('1')

  // Reusable signing assets
  const [savedSignature, setSavedSignature] = useState<CreatedSignature | null>(null)
  const [savedInitials, setSavedInitials] = useState<CreatedSignature | null>(null)
  const [savedStamp, setSavedStamp] = useState<CreatedSignature | null>(null)
  const [fullName, setFullName] = useState('')
  const [dateFormat, setDateFormat] = useState<'iso' | 'dmy' | 'mdy' | 'long'>('long')
  const [sigModal, setSigModal] = useState<{ open: boolean; purpose: 'signature' | 'initials' | 'stamp' }>({ open: false, purpose: 'signature' })
  const [pendingPlacement, setPendingPlacement] = useState<PendingPlacement | null>(null)
  const [hoverPoint, setHoverPoint] = useState<Point | null>(null)

  // Default tool style for new marks
  const [textDraft, setTextDraft] = useState('')
  const [textFont, setTextFont] = useState<FontFamily>('sans')
  const [textSize, setTextSize] = useState(14)
  const [textBold, setTextBold] = useState(false)
  const [textItalic, setTextItalic] = useState(false)
  const [textUnderline, setTextUnderline] = useState(false)
  const [textStrike, setTextStrike] = useState(false)
  const [textAlign, setTextAlign] = useState<TextAlign>('left')
  const [textColor, setTextColor] = useState('#14161a')
  const [textBgColor, setTextBgColor] = useState('')
  const [strokeColor, setStrokeColor] = useState<string>(isSignTool ? '#152b84' : '#1746d1')
  const [highlightColor, setHighlightColor] = useState<string>('#ffdc20')
  const [fillColor, setFillColor] = useState<string>('transparent')
  const [strokeWidth, setStrokeWidth] = useState<number>(2.4)
  const [opacity, setOpacity] = useState<number>(1)
  const [copyRange, setCopyRange] = useState('all')

  const [search, setSearch] = useState('')
  const [searchResults, setSearchResults] = useState<PageEntry[]>([])
  const [dragPageIdx, setDragPageIdx] = useState<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)
  const [dropFileOver, setDropFileOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [overlayTick, setOverlayTick] = useState(0)

  const fileInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const pageArea = useRef<HTMLDivElement>(null)
  const canvasStackRef = useRef<HTMLDivElement>(null)
  const pageCanvas = useRef<HTMLCanvasElement>(null)
  const markCanvas = useRef<HTMLCanvasElement>(null)
  const renderTask = useRef<RenderTask | null>(null)
  const interaction = useRef<InteractionState | null>(null)
  const seenFiles = useRef(new WeakSet<File>())
  const pageIdCounter = useRef(1)

  const activeEntry = pages.find(p => p.id === selectedId)
  const activeIndex = pages.findIndex(p => p.id === selectedId)
  const activeSource = activeEntry ? sources.find(s => s.id === activeEntry.source) : undefined
  const pageMarks = useMemo(() => (selectedId ? marks[selectedId] ?? [] : []), [marks, selectedId])
  const selectedMark = useMemo(() => pageMarks.find(m => m.id === selectedMarkId) ?? null, [pageMarks, selectedMarkId])
  const totalMarkCount = useMemo(() => Object.values(marks).reduce((sum, list) => sum + list.length, 0), [marks])
  const hasRedaction = useMemo(() => Object.values(marks).some(list => list.some(m => m.type === 'redact')), [marks])

  useEffect(() => { sourcesRef.current = sources }, [sources])
  useEffect(() => { pagesRef.current = pages }, [pages])
  useEffect(() => { marksRef.current = marks }, [marks])
  useEffect(() => { if (activeIndex >= 0) setPageJump(String(activeIndex + 1)) }, [activeIndex])

  useEffect(() => {
    const element = pageArea.current
    if (!element) return
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect
      const w = rect?.width ?? 860
      const h = rect?.height ?? 660
      setStageSize({ w: Math.max(240, w - 36), h: Math.max(360, h - 36) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [sources.length, viewMode])

  useEffect(() => () => {
    renderTask.current?.cancel()
    for (const source of sourcesRef.current) void source.task.destroy()
  }, [])

  const pushHistory = useCallback((snapshot: MarksMap) => {
    setUndoStack(prev => [...prev.slice(-(MAX_HISTORY - 1)), cloneMarks(snapshot)])
    setRedoStack([])
  }, [])

  const mutateMarks = useCallback((updater: (prev: MarksMap) => MarksMap, recordHistory = true) => {
    if (recordHistory) pushHistory(marksRef.current)
    setMarks(prev => {
      const next = updater(prev)
      marksRef.current = next
      return next
    })
  }, [pushHistory])

  const undo = useCallback(() => {
    setUndoStack(prev => {
      if (!prev.length) return prev
      const previous = prev.at(-1)!
      setRedoStack(r => [...r, cloneMarks(marksRef.current)])
      marksRef.current = previous
      setMarks(previous)
      setSelectedMarkId(null)
      setEditingTextId(null)
      setStatus('Undid last change.')
      return prev.slice(0, -1)
    })
  }, [])

  const redo = useCallback(() => {
    setRedoStack(prev => {
      if (!prev.length) return prev
      const next = prev.at(-1)!
      setUndoStack(u => [...u, cloneMarks(marksRef.current)])
      marksRef.current = next
      setMarks(next)
      setSelectedMarkId(null)
      setEditingTextId(null)
      setStatus('Redid change.')
      return prev.slice(0, -1)
    })
  }, [])

  const deleteSelectedMark = useCallback(() => {
    if (!selectedId || selectedMarkId === null) return
    mutateMarks(prev => ({
      ...prev,
      [selectedId]: (prev[selectedId] ?? []).filter(m => m.id !== selectedMarkId),
    }))
    setSelectedMarkId(null)
    setEditingTextId(null)
    setStatus('Item removed.')
  }, [selectedId, selectedMarkId, mutateMarks])

  const appendFiles = useCallback(async (selected: File[]) => {
    const pdfFiles = selected.filter(file => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
    if (!pdfFiles.length) { setError('Choose a PDF file.'); return }
    setBusy(true); setError(''); setStatus('Opening PDF…')
    try {
      const base = sourcesRef.current
      if (base.length + pdfFiles.length > MAX_FILES) throw new Error(`Open up to ${MAX_FILES} PDF files in one project.`)
      const totalBytes = [...base.map(s => s.file), ...pdfFiles].reduce((sum, file) => sum + file.size, 0)
      if (totalBytes > MAX_BYTES) throw new Error('The combined PDF size limit is 60 MiB.')
      const additions: EditorSource[] = []
      const newPages: PageEntry[] = []
      let pageCount = pagesRef.current.length
      for (const file of pdfFiles) {
        const bytes = await file.arrayBuffer()
        const form = inspectPdfForm(await loadPdf(bytes.slice(0)))
        const task = openPdf(new Uint8Array(bytes))
        const doc = await task.promise
        if (pageCount + doc.numPages > MAX_PAGES) {
          await task.destroy()
          throw new Error(`A project can contain up to ${MAX_PAGES} pages.`)
        }
        pageCount += doc.numPages
        const source: EditorSource = { id: createId(), file, task, doc, form }
        additions.push(source)
        for (let index = 0; index < doc.numPages; index++) {
          newPages.push({ id: pageIdCounter.current++, source: source.id, index, rotation: 0 })
        }
      }
      additions.forEach(s => seenFiles.current.add(s.file))
      sourcesRef.current = [...base, ...additions]
      setSources(sourcesRef.current)
      setFormValues(previous => {
        const next = { ...previous }
        additions.forEach(source => {
          next[source.id] = Object.fromEntries(source.form.fields.map(field => [field.name, field.value]))
        })
        return next
      })
      setPages(prev => {
        const merged = [...prev, ...newPages]
        pagesRef.current = merged
        return merged
      })
      setSelectedId(id => id ?? newPages[0]?.id)
      setStatus(`Opened ${newPages.length} ${newPages.length === 1 ? 'page' : 'pages'}.`)
    } catch (reason) {
      setError(describeError(reason)); setStatus('')
    } finally { setBusy(false) }
  }, [])

  useEffect(() => {
    const unseen = incoming.filter(file => !seenFiles.current.has(file))
    if (unseen.length) {
      unseen.forEach(file => seenFiles.current.add(file))
      void appendFiles(unseen)
    }
  }, [incoming, appendFiles])

  // Render base PDF page separately from overlay marks to eliminate flicker while dragging or typing.
  useEffect(() => {
    if (viewMode !== 'edit' || !activeEntry || !activeSource || !pageCanvas.current || !markCanvas.current) return
    let live = true
    renderTask.current?.cancel()
    const draw = async () => {
      try {
        const page = await activeSource.doc.getPage(activeEntry.index + 1)
        if (!live || !pageCanvas.current || !markCanvas.current) return
        const totalRot = ((page.rotate + activeEntry.rotation) % 360 + 360) % 360
        const baseViewport = page.getViewport({ scale: 1, rotation: totalRot })
        const fitScale = Math.min(
          1.5,
          stageSize.w / Math.max(1, baseViewport.width),
          Math.min(Math.max(480, stageSize.h), 580) / Math.max(1, baseViewport.height),
        )
        const cssScale = Math.max(0.25, fitScale * zoom)
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const cssW = Math.max(1, Math.round(baseViewport.width * cssScale))
        const cssH = Math.max(1, Math.round(baseViewport.height * cssScale))
        const viewport = page.getViewport({ scale: cssScale * dpr, rotation: totalRot })

        const canvas = pageCanvas.current
        canvas.width = Math.max(1, Math.ceil(viewport.width))
        canvas.height = Math.max(1, Math.ceil(viewport.height))
        canvas.style.width = `${cssW}px`
        canvas.style.height = `${cssH}px`

        const overlay = markCanvas.current
        overlay.width = canvas.width
        overlay.height = canvas.height
        overlay.style.width = `${cssW}px`
        overlay.style.height = `${cssH}px`

        setPageMeta({ w: baseViewport.width, h: baseViewport.height })
        setDisplaySize({ w: cssW, h: cssH })

        const task = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_FORMS })
        renderTask.current = task
        await task.promise
        if (live) setOverlayTick(t => t + 1)
      } catch (reason) {
        if (live && !(reason instanceof Error && reason.name === 'RenderingCancelledException')) {
          setError(describeError(reason))
        }
      }
    }
    void draw()
    return () => { live = false; renderTask.current?.cancel() }
  }, [activeEntry, activeSource, stageSize, zoom, viewMode])

  // Render overlay marks + ghost placement preview instantly.
  useEffect(() => {
    if (viewMode !== 'edit' || !markCanvas.current || !displaySize.w || !displaySize.h) return
    const overlay = markCanvas.current
    const ctx = overlay.getContext('2d')
    if (!ctx) return
    const dprX = overlay.width / Math.max(1, displaySize.w)
    const dprY = overlay.height / Math.max(1, displaySize.h)
    ctx.setTransform(dprX, 0, 0, dprY, 0, 0)
    const pxPerPt = displaySize.w / Math.max(1, pageMeta.w)
    drawMarksOnCanvas(ctx, pageMarks, displaySize.w, displaySize.h, pxPerPt, true, () => setOverlayTick(t => t + 1))

    if (pendingPlacement && hoverPoint && isImageLike(mode as MarkType)) {
      const rect = placementRect(
        hoverPoint,
        pendingPlacement.ratio,
        pageMeta.w,
        pageMeta.h,
        pendingPlacement.kind === 'initials' ? 0.12 : pendingPlacement.kind === 'stamp' ? 0.18 : 0.24,
        pendingPlacement.kind === 'initials' ? 0.08 : 0.14,
      )
      const ghost: Mark = {
        id: -999,
        type: pendingPlacement.kind,
        ...rect,
        imageData: pendingPlacement.dataUrl,
        imageRatio: pendingPlacement.ratio,
        opacity: 0.62,
      }
      drawMarksOnCanvas(ctx, [ghost], displaySize.w, displaySize.h, pxPerPt, false, () => setOverlayTick(t => t + 1))
      ctx.save()
      ctx.strokeStyle = '#1746d1'
      ctx.setLineDash([4, 3])
      ctx.lineWidth = 1.2
      ctx.strokeRect(rect.x * displaySize.w, rect.y * displaySize.h, rect.w * displaySize.w, rect.h * displaySize.h)
      ctx.restore()
    }
  }, [pageMarks, displaySize, pageMeta, viewMode, overlayTick, pendingPlacement, hoverPoint, mode])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!pages.length || sigModal.open) return
      const target = event.target as HTMLElement | null
      const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'))
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z' && !typing) {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (mod && event.key.toLowerCase() === 'y' && !typing) {
        event.preventDefault()
        redo()
        return
      }
      if (typing) return
      if (event.key === 'Escape') {
        if (pendingPlacement) { setPendingPlacement(null); setHoverPoint(null); setMode('select'); setStatus('Placement cancelled.') }
        else if (editingTextId !== null) setEditingTextId(null)
        else if (selectedMarkId !== null) setSelectedMarkId(null)
        else if (mode !== 'select') setMode('select')
        return
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedMarkId !== null) {
        event.preventDefault()
        deleteSelectedMark()
        return
      }
      if (selectedMarkId !== null && selectedId && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault()
        const step = event.shiftKey ? 0.02 : 0.004
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        mutateMarks(prev => ({
          ...prev,
          [selectedId]: (prev[selectedId] ?? []).map(m => (m.id === selectedMarkId ? moveMark(m, dx, dy) : m)),
        }))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pages.length, sigModal.open, undo, redo, pendingPlacement, editingTextId, selectedMarkId, selectedId, mode, deleteSelectedMark, mutateMarks])

  useEffect(() => {
    setSelectedMarkId(null)
    setEditingTextId(null)
  }, [selectedId])

  function updatePages(next: PageEntry[], pick = selectedId, message = '') {
    pagesRef.current = next
    setPages(next)
    setSelectedId(pick)
    if (message) setStatus(message)
    setError('')
  }

  function movePage(index: number, to: number) {
    if (index < 0 || to < 0 || to >= pages.length || index === to) return
    updatePages(reorderArray(pages, index, to), pages[index].id, 'Page order updated.')
  }

  function rotatePage(entry: PageEntry, delta: 90 | -90) {
    const nextPages = pages.map(p => (p.id === entry.id ? { ...p, rotation: ((p.rotation + delta) % 360 + 360) % 360 } : p))
    updatePages(nextPages, entry.id, delta === 90 ? 'Rotated page 90° right.' : 'Rotated page 90° left.')
    if ((marks[entry.id] ?? []).length) {
      const oldW = pageMeta.w || 612
      const oldH = pageMeta.h || 792
      mutateMarks(prev => ({
        ...prev,
        [entry.id]: (prev[entry.id] ?? []).map(m => {
          let next = m
          const turns = delta === 90 ? 1 : 3
          for (let i = 0; i < turns; i++) {
            const curW = i % 2 === 0 ? oldW : oldH
            const curH = i % 2 === 0 ? oldH : oldW
            next = rotateMarkClockwise90(next, curW, curH)
          }
          return next
        }),
      }))
    }
  }

  function rotateAllPages(delta: 90 | -90) {
    const nextPages = pages.map(p => ({ ...p, rotation: ((p.rotation + delta) % 360 + 360) % 360 }))
    updatePages(nextPages, selectedId, delta === 90 ? 'Rotated all pages 90° right.' : 'Rotated all pages 90° left.')
    const activeW = pageMeta.w || 612, activeH = pageMeta.h || 792
    if (Object.values(marks).some(list => list.length)) {
      mutateMarks(prev => {
        const next: MarksMap = {}
        for (const [idStr, list] of Object.entries(prev)) {
          const turns = delta === 90 ? 1 : 3
          next[Number(idStr)] = list.map(m => {
            let cur = m
            for (let i = 0; i < turns; i++) cur = rotateMarkClockwise90(cur, i % 2 === 0 ? activeW : activeH, i % 2 === 0 ? activeH : activeW)
            return cur
          })
        }
        return next
      })
    }
  }

  function rotateSelectedMark(deltaDeg: number) {
    if (!selectedId || !selectedMark) return
    const nextMark = rotateMarkByAngle(selectedMark, deltaDeg, pageMeta.w || 612, pageMeta.h || 792)
    mutateMarks(prev => ({
      ...prev,
      [selectedId]: (prev[selectedId] ?? []).map(m => (m.id === selectedMark.id ? nextMark : m)),
    }))
    setStatus(`Rotated item ${deltaDeg > 0 ? `${deltaDeg}° clockwise` : `${Math.abs(deltaDeg)}° counter-clockwise`}.`)
  }

  function duplicatePage(entry: PageEntry) {
    if (pages.length >= MAX_PAGES) return
    const idx = pages.findIndex(p => p.id === entry.id)
    const clone: PageEntry = { ...entry, id: pageIdCounter.current++ }
    const next = [...pages.slice(0, idx + 1), clone, ...pages.slice(idx + 1)]
    mutateMarks(prev => ({
      ...prev,
      [clone.id]: (prev[entry.id] ?? []).map(m => ({
        ...m,
        id: createId(),
        points: m.points?.map(p => ({ ...p })),
        strokes: m.strokes?.map(s => s.map(p => ({ ...p }))),
      })),
    }))
    updatePages(next, clone.id, 'Page duplicated.')
  }

  function deletePage(entry: PageEntry) {
    if (pages.length < 2) return
    const idx = pages.findIndex(p => p.id === entry.id)
    const next = pages.filter(p => p.id !== entry.id)
    mutateMarks(prev => {
      const copy = { ...prev }
      delete copy[entry.id]
      return copy
    })
    updatePages(next, next[Math.min(idx, next.length - 1)].id, 'Page removed from export.')
  }

  async function insertBlankPage(after = true) {
    try {
      const doc = await PDFDocument.create()
      doc.addPage([pageMeta.w || 612, pageMeta.h || 792])
      const bytes = await doc.save()
      const file = new File([new Uint8Array(bytes).buffer as ArrayBuffer], 'blank-page.pdf', { type: 'application/pdf' })
      if (!pages.length) { await appendFiles([file]); return }
      if (pages.length >= MAX_PAGES) throw new Error(`A project can contain up to ${MAX_PAGES} pages.`)
      const task = openPdf(bytes)
      const pdfDoc = await task.promise
      const source: EditorSource = { id: createId(), file, task, doc: pdfDoc, form: { fields: [], unsupported: [] } }
      seenFiles.current.add(file)
      sourcesRef.current = [...sourcesRef.current, source]
      setSources(sourcesRef.current)
      const entry: PageEntry = { id: pageIdCounter.current++, source: source.id, index: 0, rotation: 0, blank: true }
      const insertAt = after && activeIndex >= 0 ? activeIndex + 1 : pages.length
      updatePages([...pages.slice(0, insertAt), entry, ...pages.slice(insertAt)], entry.id, 'Blank page inserted.')
    } catch (reason) { setError(describeError(reason)) }
  }

  function placeMarkOnPage(mark: Omit<Mark, 'id'>, pageEntryId = selectedId, selectAfter = true) {
    if (!pageEntryId) return undefined
    const newMark: Mark = { ...mark, id: createId() }
    mutateMarks(prev => ({ ...prev, [pageEntryId]: [...(prev[pageEntryId] ?? []), newMark] }))
    if (selectAfter) setSelectedMarkId(newMark.id)
    setError('')
    return newMark
  }

  function updateSelectedMark(patch: Partial<Mark>, recordHistory = true) {
    if (!selectedId || selectedMarkId === null) return
    mutateMarks(prev => ({
      ...prev,
      [selectedId]: (prev[selectedId] ?? []).map(m => (m.id === selectedMarkId ? { ...m, ...patch } : m)),
    }), recordHistory)
  }

  function duplicateSelectedMark(offset = 0.025) {
    if (!selectedId || !selectedMark) return
    const clone: Omit<Mark, 'id'> = {
      ...selectedMark,
      points: selectedMark.points?.map(p => ({ ...p })),
      strokes: selectedMark.strokes?.map(s => s.map(p => ({ ...p }))),
    }
    const moved = moveMark({ ...clone, id: -1 }, offset, offset)
    const { id: _ignored, ...rest } = moved
    placeMarkOnPage(rest, selectedId, true)
    setStatus('Duplicated item.')
  }

  function reorderSelectedLayer(dir: 'front' | 'back') {
    if (!selectedId || selectedMarkId === null) return
    mutateMarks(prev => {
      const list = prev[selectedId] ?? []
      const idx = list.findIndex(m => m.id === selectedMarkId)
      if (idx < 0) return prev
      const target = dir === 'front' ? list.length - 1 : 0
      return { ...prev, [selectedId]: reorderArray(list, idx, target) }
    })
    setStatus(dir === 'front' ? 'Moved to front.' : 'Sent to back.')
  }

  function moveMarkToPage(targetPageId: number) {
    if (!selectedId || !selectedMark || targetPageId === selectedId) return
    mutateMarks(prev => ({
      ...prev,
      [selectedId]: (prev[selectedId] ?? []).filter(m => m.id !== selectedMark.id),
      [targetPageId]: [...(prev[targetPageId] ?? []), selectedMark],
    }))
    setSelectedId(targetPageId)
    setSelectedMarkId(selectedMark.id)
    const pos = pages.findIndex(p => p.id === targetPageId)
    setStatus(`Moved item to page ${pos + 1}.`)
  }

  function copySelectedToRange() {
    if (!selectedId || !selectedMark) return
    try {
      const indices = parseTargetPageIndices(copyRange, pages.length)
      const targets = indices.map(i => pages[i]).filter(p => p && p.id !== selectedId)
      if (!targets.length) { setStatus('Already on the selected page(s).'); return }
      mutateMarks(prev => {
        const next = { ...prev }
        for (const page of targets) {
          next[page.id] = [
            ...(next[page.id] ?? []),
            {
              ...selectedMark,
              id: createId(),
              points: selectedMark.points?.map(p => ({ ...p })),
              strokes: selectedMark.strokes?.map(s => s.map(p => ({ ...p }))),
            },
          ]
        }
        return next
      })
      setStatus(`Copied to ${targets.length} more ${targets.length === 1 ? 'page' : 'pages'}.`)
      setError('')
    } catch (reason) {
      setError(describeError(reason))
    }
  }

  function armPlacement(kind: PendingPlacement['kind'], sig: CreatedSignature) {
    setPendingPlacement({ kind, dataUrl: sig.dataUrl, ratio: sig.ratio, label: sig.label, sigKind: sig.kind })
    setMode(kind)
    setViewMode('edit')
    setSelectedMarkId(null)
    setStatus(`Click anywhere on page ${activeIndex + 1} (or pick another page first) to place your ${kind}.`)
  }

  function handleSignatureSaved(sig: CreatedSignature) {
    void loadImageCached(sig.dataUrl).catch(() => undefined)
    if (sigModal.purpose === 'initials') {
      setSavedInitials(sig)
      armPlacement('initials', sig)
    } else if (sigModal.purpose === 'stamp') {
      setSavedStamp(sig)
      armPlacement('stamp', sig)
    } else {
      setSavedSignature(sig)
      armPlacement('signature', sig)
    }
  }

  function quickPlaceText(value: string, opts?: { fontSize?: number; label?: string; bgColor?: string }) {
    if (!activeEntry) return
    const textValue = value.trim() || 'Type text here'
    const size = opts?.fontSize ?? textSize
    const lines = textValue.split('\n')
    const approxWidthPt = Math.max(90, Math.min(pageMeta.w * 0.6, Math.max(...lines.map(l => l.length)) * size * 0.56 + 18))
    const approxHeightPt = Math.max(size * 1.55, lines.length * size * 1.3 + 10)
    const w = clamp(approxWidthPt / pageMeta.w, 0.08, 0.8)
    const h = clamp(approxHeightPt / pageMeta.h, 0.028, 0.6)
    const placed = placeMarkOnPage({
      type: 'text',
      x: clamp(0.5 - w / 2, 0, 1 - w),
      y: clamp(0.5 - h / 2, 0, 1 - h),
      w,
      h,
      text: textValue,
      fontFamily: textFont,
      fontSize: size,
      bold: textBold,
      italic: textItalic,
      underline: textUnderline,
      strike: textStrike,
      align: textAlign,
      color: textColor,
      bgColor: opts?.bgColor ?? (textBgColor || undefined),
      opacity,
      label: opts?.label,
    })
    setMode('select')
    if (placed && !value.trim()) setEditingTextId(placed.id)
    setStatus('Drag to position or resize from the corners.')
  }

  function onSurfacePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!activeEntry || !canvasStackRef.current) return
    const rect = canvasStackRef.current.getBoundingClientRect()
    const pt = pointFromClient(rect, event.clientX, event.clientY)

    if (mode === 'select') {
      const hit = hitTestMark(pageMarks, pt, 0.012, pageMeta.w || 612, pageMeta.h || 792)
      if (hit) {
        setSelectedMarkId(hit.id)
        setEditingTextId(null)
        interaction.current = {
          kind: 'move',
          markId: hit.id,
          start: pt,
          initial: { ...hit, points: hit.points?.map(p => ({ ...p })), strokes: hit.strokes?.map(s => s.map(p => ({ ...p }))) },
          snapshot: cloneMarks(marksRef.current),
        }
        safeCapture(event.currentTarget, event.pointerId)
      } else {
        setSelectedMarkId(null)
        setEditingTextId(null)
      }
      return
    }

    if (isImageLike(mode) && pendingPlacement) {
      const placedRect = placementRect(
        pt,
        pendingPlacement.ratio,
        pageMeta.w,
        pageMeta.h,
        pendingPlacement.kind === 'initials' ? 0.12 : pendingPlacement.kind === 'stamp' ? 0.18 : 0.24,
        pendingPlacement.kind === 'initials' ? 0.08 : 0.14,
      )
      placeMarkOnPage({
        type: pendingPlacement.kind,
        ...placedRect,
        imageData: pendingPlacement.dataUrl,
        imageRatio: pendingPlacement.ratio,
        signatureKind: pendingPlacement.sigKind,
        label: pendingPlacement.label,
        opacity,
      })
      setPendingPlacement(null)
      setHoverPoint(null)
      setMode('select')
      setStatus('Placed! Drag to fine-tune position, resize from any corner, or copy to other pages.')
      return
    }

    if (mode === 'text') {
      const content = textDraft.trim() || 'Click to edit'
      const lines = content.split('\n')
      const wPt = Math.max(120, Math.min(pageMeta.w * 0.55, Math.max(...lines.map(l => l.length)) * textSize * 0.58 + 20))
      const hPt = Math.max(textSize * 1.55, lines.length * textSize * 1.32 + 12)
      const w = clamp(wPt / pageMeta.w, 0.08, 0.85)
      const h = clamp(hPt / pageMeta.h, 0.03, 0.65)
      const created = placeMarkOnPage({
        type: 'text',
        x: clamp(pt.x, 0, 1 - w),
        y: clamp(pt.y - h / 2, 0, 1 - h),
        w,
        h,
        text: content,
        fontFamily: textFont,
        fontSize: textSize,
        bold: textBold,
        italic: textItalic,
        underline: textUnderline,
        strike: textStrike,
        align: textAlign,
        color: textColor,
        bgColor: textBgColor || undefined,
        opacity,
      })
      setMode('select')
      if (created && !textDraft.trim()) setEditingTextId(created.id)
      return
    }

    if (mode === 'note') {
      const created = placeMarkOnPage({
        type: 'note',
        x: clamp(pt.x - 0.02, 0, 0.95),
        y: clamp(pt.y - 0.02, 0, 0.95),
        w: 0.04,
        h: 0.036,
        text: '',
        color: '#ffc93d',
        opacity: 1,
      })
      setMode('select')
      if (created) setStatus('Type your comment in the Properties panel on the right.')
      return
    }

    interaction.current = { kind: 'draw-shape', start: pt, points: [pt], snapshot: cloneMarks(marksRef.current) }
    safeCapture(event.currentTarget, event.pointerId)
  }

  function onSurfacePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (!canvasStackRef.current || !activeEntry) return
    const rect = canvasStackRef.current.getBoundingClientRect()
    const pt = pointFromClient(rect, event.clientX, event.clientY)
    if (pendingPlacement && isImageLike(mode)) setHoverPoint(pt)

    const current = interaction.current
    if (!current || !selectedId) return
    if (current.kind === 'move') {
      const dx = pt.x - current.start.x
      const dy = pt.y - current.start.y
      const moved = moveMark(current.initial, dx, dy)
      setMarks(prev => ({ ...prev, [selectedId]: (prev[selectedId] ?? []).map(m => (m.id === current.markId ? moved : m)) }))
      return
    }
    if (current.kind === 'resize') {
      const dx = pt.x - current.start.x
      const dy = pt.y - current.start.y
      const resized = resizeMark(current.initial, current.handle, dx, dy, pageMeta.w / Math.max(1, pageMeta.h))
      setMarks(prev => ({ ...prev, [selectedId]: (prev[selectedId] ?? []).map(m => (m.id === current.markId ? resized : m)) }))
      return
    }
    if (current.kind === 'draw-shape') {
      const nextPts = mode === 'draw' || mode === 'signature' ? [...current.points, pt] : [current.start, pt]
      current.points = nextPts
      if (markCanvas.current && displaySize.w && displaySize.h) {
        const ctx = markCanvas.current.getContext('2d')
        if (ctx) {
          const pxPerPt = displaySize.w / Math.max(1, pageMeta.w)
          drawMarksOnCanvas(ctx, pageMarks, displaySize.w, displaySize.h, pxPerPt, true)
          const r = normalizeRect(current.start, pt)
          const draft: Mark =
            mode === 'draw' || mode === 'signature'
              ? { id: -1, type: mode, ...r, strokes: [nextPts], color: strokeColor, strokeWidth, opacity }
              : isLineLike(mode)
                ? { id: -1, type: mode, ...r, points: [current.start, pt], color: strokeColor, strokeWidth, opacity }
                : {
                    id: -1,
                    type: mode as MarkType,
                    ...r,
                    color: mode === 'highlight' ? highlightColor : strokeColor,
                    fillColor: mode === 'whiteout' ? '#ffffff' : fillColor,
                    strokeWidth,
                    opacity: mode === 'highlight' ? 0.38 : opacity,
                  }
          drawMarksOnCanvas(ctx, [draft], displaySize.w, displaySize.h, pxPerPt, false)
        }
      }
    }
  }

  function onSurfacePointerUp() {
    const current = interaction.current
    interaction.current = null
    if (!current || !selectedId) return
    if (current.kind === 'move' || current.kind === 'resize') {
      const before = current.snapshot[selectedId]?.find(m => m.id === current.markId)
      const after = marksRef.current[selectedId]?.find(m => m.id === current.markId)
      if (before && after && (
        before.x !== after.x || before.y !== after.y ||
        before.w !== after.w || before.h !== after.h ||
        JSON.stringify(before.points) !== JSON.stringify(after.points)
      )) {
        pushHistory(current.snapshot)
      }
      return
    }
    if (current.kind === 'draw-shape') {
      const pts = current.points
      if (mode === 'draw' || mode === 'signature') {
        if (pts.length >= 2) {
          const bounds = markBounds({ id: -1, type: 'draw', x: 0, y: 0, w: 0, h: 0, strokes: [pts] })
          placeMarkOnPage({
            type: mode,
            ...bounds,
            strokes: [pts],
            color: strokeColor,
            strokeWidth: mode === 'signature' ? Math.max(2, strokeWidth) : strokeWidth,
            opacity,
            label: mode === 'signature' ? 'Signature' : 'Drawing',
          }, selectedId, true)
          if (mode === 'signature') setMode('select')
        }
        return
      }
      if (pts.length < 2) return
      const [a, b] = [pts[0], pts.at(-1)!]
      const r = normalizeRect(a, b)
      if (isLineLike(mode)) {
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.012) return
        placeMarkOnPage({ type: mode, ...r, points: [a, b], color: strokeColor, strokeWidth, opacity }, selectedId, true)
      } else if (r.w >= 0.008 || r.h >= 0.008) {
        placeMarkOnPage({
          type: mode as MarkType,
          ...r,
          w: Math.max(0.01, r.w),
          h: Math.max(mode === 'underline' || mode === 'strike' ? 0.01 : 0.008, r.h),
          color: mode === 'highlight' ? highlightColor : mode === 'strike' ? '#b42318' : strokeColor,
          fillColor: mode === 'whiteout' ? '#ffffff' : fillColor,
          strokeWidth,
          opacity: mode === 'highlight' ? 0.36 : opacity,
        }, selectedId, true)
      }
      setOverlayTick(t => t + 1)
    }
  }

  function startSelectionDrag(event: ReactPointerEvent<HTMLElement>, mark: Mark, handle?: Handle) {
    if (!selectedId || !canvasStackRef.current) return
    event.stopPropagation()
    const rect = canvasStackRef.current.getBoundingClientRect()
    const pt = pointFromClient(rect, event.clientX, event.clientY)
    setSelectedMarkId(mark.id)
    interaction.current = handle
      ? {
          kind: 'resize',
          markId: mark.id,
          handle,
          start: pt,
          initial: { ...mark, points: mark.points?.map(p => ({ ...p })), strokes: mark.strokes?.map(s => s.map(p => ({ ...p }))) },
          snapshot: cloneMarks(marksRef.current),
        }
      : {
          kind: 'move',
          markId: mark.id,
          start: pt,
          initial: { ...mark, points: mark.points?.map(p => ({ ...p })), strokes: mark.strokes?.map(s => s.map(p => ({ ...p }))) },
          snapshot: cloneMarks(marksRef.current),
        }
    safeCapture(event.currentTarget, event.pointerId)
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
        const content = pageText((await page.getTextContent()).items).replace(/\s+/g, ' ').toLocaleLowerCase()
        if (content.includes(query)) matches.push(entry)
      }
      setSearchResults(matches)
      setStatus(matches.length ? `Found ${matches.length} matching ${matches.length === 1 ? 'page' : 'pages'}.` : 'No matching text found.')
    } catch (reason) { setError(describeError(reason)); setStatus('') }
    finally { setBusy(false) }
  }

  async function handleExport() {
    if (!pages.length || busy) return
    setBusy(true); setError(''); setStatus('Preparing PDF…')
    try {
      const stem = sources[0] ? baseName(sources[0].file.name) : 'document'
      const fileName = `${stem}-${meta.suffix}.pdf`
      const { file, redactedCount, vectorEditedCount } = await exportEditedPdf({
        sources,
        pages,
        marks,
        formValues,
        fileName,
      })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500)
      onOutput?.(file)
      if (redactedCount > 0) {
        setStatus(`Saved ${file.name}. ${redactedCount} ${redactedCount === 1 ? 'page was' : 'pages were'} rebuilt as images so redacted content cannot be recovered.`)
      } else if (vectorEditedCount > 0) {
        setStatus(`Saved ${file.name}. Edits added directly to ${vectorEditedCount} ${vectorEditedCount === 1 ? 'page' : 'pages'} while keeping original PDF text sharp and selectable.`)
      } else {
        setStatus(`Saved ${file.name} (${pages.length} ${pages.length === 1 ? 'page' : 'pages'}).`)
      }
    } catch (reason) {
      setError(describeError(reason)); setStatus('')
    } finally { setBusy(false) }
  }

  function clearProject() {
    for (const source of sourcesRef.current) void source.task.destroy()
    sourcesRef.current = []
    pagesRef.current = []
    marksRef.current = {}
    setSources([]); setPages([]); setSelectedId(undefined); setSelectedMarkId(null); setEditingTextId(null)
    setMarks({}); setUndoStack([]); setRedoStack([]); setFormValues({})
    setSearchResults([]); setPendingPlacement(null); setHoverPoint(null)
    setError(''); setStatus('Project cleared.')
  }

  function onDropFiles(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDropFileOver(false)
    if (event.dataTransfer.files?.length) void appendFiles(Array.from(event.dataTransfer.files))
  }

  function onImageChosen(file: File | undefined) {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('Choose a PNG, JPEG, or WebP image.'); return }
    if (file.size > 20 * 1024 * 1024) { setError('Choose an image smaller than 20 MiB.'); return }
    void (async () => {
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the selected image.'))
          reader.onerror = () => reject(new Error('Could not read the selected image.'))
          reader.readAsDataURL(file)
        })
        const image = await loadImageCached(dataUrl)
        armPlacement('image', { dataUrl, ratio: image.naturalWidth / Math.max(1, image.naturalHeight), kind: 'upload', label: 'Image' })
      } catch (reason) { setError(describeError(reason)) }
    })()
  }

  function renderInspectorPosition(mark: Mark) {
    const b = markBounds(mark)
    const updateCoord = (key: 'x' | 'y' | 'w' | 'h', percentVal: string) => {
      const n = Number(percentVal)
      if (!Number.isFinite(n)) return
      const v = clamp(n / 100, key === 'w' || key === 'h' ? 0.015 : 0, 1)
      if (key === 'x') updateSelectedMark(moveMark(mark, v - b.x, 0), false)
      else if (key === 'y') updateSelectedMark(moveMark(mark, 0, v - b.y), false)
      else if (key === 'w') {
        const nextW = Math.min(v, 1 - b.x)
        const nextH = isAspectLocked(mark) && mark.imageRatio
          ? clamp((nextW * pageMeta.w) / mark.imageRatio / pageMeta.h, 0.02, 1 - b.y)
          : b.h
        updateSelectedMark({ w: nextW, h: nextH }, false)
      } else {
        const nextH = Math.min(v, 1 - b.y)
        const nextW = isAspectLocked(mark) && mark.imageRatio
          ? clamp((nextH * pageMeta.h * mark.imageRatio) / pageMeta.w, 0.025, 1 - b.x)
          : b.w
        updateSelectedMark({ h: nextH, w: nextW }, false)
      }
    }
    return (
      <div className="jk-prop-section">
        <div className="jk-prop-label">Exact page & position</div>
        <label className="jk-prop-row">
          <span>Page</span>
          <select
            aria-label="Move item to page"
            value={selectedId ?? ''}
            onChange={e => moveMarkToPage(Number(e.currentTarget.value))}
          >
            {pages.map((p, i) => (
              <option key={p.id} value={p.id}>Page {i + 1}</option>
            ))}
          </select>
        </label>
        <div className="jk-prop-coords">
          <label><span>X %</span><input type="number" aria-label="X position percent" min={0} max={99} step={0.5} value={+(b.x * 100).toFixed(1)} onChange={e => updateCoord('x', e.currentTarget.value)} /></label>
          <label><span>Y %</span><input type="number" aria-label="Y position percent" min={0} max={99} step={0.5} value={+(b.y * 100).toFixed(1)} onChange={e => updateCoord('y', e.currentTarget.value)} /></label>
          <label><span>W %</span><input type="number" aria-label="Width percent" min={2} max={100} step={0.5} value={+(b.w * 100).toFixed(1)} onChange={e => updateCoord('w', e.currentTarget.value)} /></label>
          <label><span>H %</span><input type="number" aria-label="Height percent" min={1.5} max={100} step={0.5} value={+(b.h * 100).toFixed(1)} onChange={e => updateCoord('h', e.currentTarget.value)} /></label>
        </div>
        <small className="jk-prop-hint">
          {Math.round(b.x * pageMeta.w)}, {Math.round(b.y * pageMeta.h)} pt · {Math.round(b.w * pageMeta.w)} × {Math.round(b.h * pageMeta.h)} pt
        </small>
        <div className="jk-prop-label" style={{ marginTop: 4 }}>Rotate item</div>
        <div className="jk-prop-rotate">
          <button type="button" aria-label="Rotate selected item left 90°" onClick={() => rotateSelectedMark(-90)}><RotateCcw size={13} /> -90°</button>
          <button type="button" aria-label="Rotate selected item right 90°" onClick={() => rotateSelectedMark(90)}><RotateCw size={13} /> +90°</button>
          {!mark.strokes?.length && !isLineLike(mark.type) && (
            <label className="jk-sig-slider" style={{ gridColumn: '1 / -1' }}>
              <span>Angle {Math.round(mark.rotation ?? 0)}°</span>
              <input
                type="range"
                aria-label="Item rotation angle"
                min={-180}
                max={180}
                step={5}
                value={Math.round(mark.rotation ?? 0)}
                onChange={e => updateSelectedMark({ rotation: Number(e.currentTarget.value) }, false)}
              />
            </label>
          )}
        </div>
        <div className="jk-prop-copy">
          <input
            type="text"
            aria-label="Pages to copy item to"
            value={copyRange}
            placeholder="all, odd, even, 1-3"
            onChange={e => setCopyRange(e.currentTarget.value)}
          />
          <button type="button" onClick={copySelectedToRange}>Copy</button>
        </div>
      </div>
    )
  }

  function renderRichTextControls(target: Mark | null) {
    const family = target ? (target.fontFamily ?? 'sans') : textFont
    const size = target ? (target.fontSize ?? 14) : textSize
    const bold = target ? Boolean(target.bold) : textBold
    const italic = target ? Boolean(target.italic) : textItalic
    const underline = target ? Boolean(target.underline) : textUnderline
    const strike = target ? Boolean(target.strike) : textStrike
    const align = target ? (target.align ?? 'left') : textAlign
    const color = target ? (target.color ?? '#14161a') : textColor
    const bgColor = target ? (target.bgColor ?? '') : textBgColor
    const itemOpacity = target ? (target.opacity ?? 1) : opacity

    const setField = <K extends keyof Mark>(key: K, val: Mark[K]) => {
      if (target) updateSelectedMark({ [key]: val })
      if (key === 'fontFamily') setTextFont(val as FontFamily)
      if (key === 'fontSize') setTextSize(val as number)
      if (key === 'bold') setTextBold(Boolean(val))
      if (key === 'italic') setTextItalic(Boolean(val))
      if (key === 'underline') setTextUnderline(Boolean(val))
      if (key === 'strike') setTextStrike(Boolean(val))
      if (key === 'align') setTextAlign(val as TextAlign)
      if (key === 'color') setTextColor(String(val))
      if (key === 'bgColor') setTextBgColor(String(val ?? ''))
      if (key === 'opacity') setOpacity(Number(val))
    }

    return (
      <div className="jk-prop-section">
        <div className="jk-prop-label">Rich text formatting</div>
        {target ? (
          <label className="jk-prop-col">
            <span>Text content</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={target.text ?? ''}
              onChange={e => {
                const val = e.currentTarget.value
                const lines = val.split('\n').length
                const neededH = clamp((lines * size * 1.32 + 12) / Math.max(1, pageMeta.h), 0.03, 0.9)
                updateSelectedMark({ text: val, h: Math.max(target.h, neededH) }, false)
              }}
            />
          </label>
        ) : (
          <label className="jk-prop-col">
            <span>Text to place</span>
            <textarea
              rows={2}
              maxLength={2000}
              placeholder="Type text, then click anywhere on the page"
              value={textDraft}
              onChange={e => setTextDraft(e.currentTarget.value)}
            />
          </label>
        )}
        <div className="jk-prop-grid-2">
          <label>
            <span>Font</span>
            <select aria-label="Font family" value={family} onChange={e => setField('fontFamily', e.currentTarget.value as FontFamily)}>
              <option value="sans">Sans</option>
              <option value="serif">Serif</option>
              <option value="mono">Mono</option>
              <option value="script">Script</option>
            </select>
          </label>
          <label>
            <span>Size (pt)</span>
            <input type="number" aria-label="Font size" min={6} max={120} step={1} value={size} onChange={e => setField('fontSize', Math.max(6, Math.min(120, Number(e.currentTarget.value) || 14)))} />
          </label>
        </div>
        <div className="jk-style-buttons" role="group" aria-label="Text style and alignment">
          <button type="button" aria-label="Bold" aria-pressed={bold} onClick={() => setField('bold', !bold)}><Bold size={14} /></button>
          <button type="button" aria-label="Italic" aria-pressed={italic} onClick={() => setField('italic', !italic)}><Italic size={14} /></button>
          <button type="button" aria-label="Underline" aria-pressed={underline} onClick={() => setField('underline', !underline)}><Underline size={14} /></button>
          <button type="button" aria-label="Strikethrough" aria-pressed={strike} onClick={() => setField('strike', !strike)}><Strikethrough size={14} /></button>
          <span className="jk-mini-div" />
          <button type="button" aria-label="Align left" aria-pressed={align === 'left'} onClick={() => setField('align', 'left')}><AlignLeft size={14} /></button>
          <button type="button" aria-label="Align center" aria-pressed={align === 'center'} onClick={() => setField('align', 'center')}><AlignCenter size={14} /></button>
          <button type="button" aria-label="Align right" aria-pressed={align === 'right'} onClick={() => setField('align', 'right')}><AlignRight size={14} /></button>
        </div>
        <div className="jk-sig-swatches" role="group" aria-label="Text color">
          <span>Color</span>
          {INK_SWATCHES.map(sw => (
            <button key={sw} type="button" className="jk-color-swatch" style={{ backgroundColor: sw }} aria-label={`Text color ${sw}`} aria-pressed={color.toLowerCase() === sw.toLowerCase()} onClick={() => setField('color', sw)} />
          ))}
          <label className="jk-color-custom" aria-label="Custom text color">
            <input type="color" aria-label="Custom text color" value={color} onChange={e => setField('color', e.currentTarget.value)} />
          </label>
        </div>
        <div className="jk-prop-bg">
          <span>Background</span>
          <div className="jk-bg-chips">
            <button type="button" aria-pressed={!bgColor} onClick={() => setField('bgColor', undefined)}>None</button>
            <button type="button" aria-pressed={bgColor === '#ffffff'} onClick={() => setField('bgColor', '#ffffff')}>Whiteout</button>
            <button type="button" aria-pressed={bgColor === '#fff3a8'} onClick={() => setField('bgColor', '#fff3a8')}>Highlight</button>
            <label className="jk-color-custom" aria-label="Custom background color">
              <input type="color" aria-label="Custom background color" value={bgColor || '#ffffff'} onChange={e => setField('bgColor', e.currentTarget.value)} />
            </label>
          </div>
        </div>
        <label className="jk-sig-slider">
          <span>Opacity {Math.round(itemOpacity * 100)}%</span>
          <input type="range" min={0.1} max={1} step={0.05} value={itemOpacity} onChange={e => setField('opacity', Number(e.currentTarget.value))} />
        </label>
      </div>
    )
  }

  const activeBounds = selectedMark ? markBounds(selectedMark) : null
  const handleList: Handle[] = selectedMark
    ? selectedMark.type === 'text'
      ? ['nw', 'ne', 'sw', 'se', 'e', 'w']
      : isLineLike(selectedMark.type)
        ? ['nw', 'se']
        : ['nw', 'ne', 'sw', 'se']
    : []

  return (
    <section
      className={`jk-pdf-editor${dropFileOver ? ' is-file-over' : ''}`}
      aria-label={`${meta.title} workspace`}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropFileOver(true) } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDropFileOver(false) }}
      onDrop={onDropFiles}
    >
      <input
        ref={fileInput}
        className="jk-pdf-file-input"
        aria-label="Add PDF files"
        type="file"
        multiple
        accept=".pdf,application/pdf"
        onChange={e => {
          const picked = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          void appendFiles(picked)
        }}
      />
      <input
        ref={imageInput}
        className="jk-pdf-file-input"
        aria-label="Choose an image to place"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={e => { onImageChosen(e.currentTarget.files?.[0]); e.currentTarget.value = '' }}
      />

      <SignatureModal
        open={sigModal.open}
        purpose={sigModal.purpose}
        initialName={sigModal.purpose === 'initials' ? fullName.split(/\s+/).filter(Boolean).map(w => w[0]).join('').toUpperCase() : fullName}
        onOpenChange={open => setSigModal(prev => ({ ...prev, open }))}
        onSave={handleSignatureSaved}
      />

      {!pages.length ? (
        <div className="jk-pdf-empty">
          <span className="jk-pdf-empty-icon">{isSignTool ? <PenLine size={25} /> : <FileText size={25} />}</span>
          <h2>{isSignTool ? 'Drop a PDF to sign' : `Drop a PDF for ${meta.title}`}</h2>
          <p>{meta.subtitle} Files stay privately in this browser tab — nothing is uploaded.</p>
          <div className="jk-pdf-empty-actions">
            <button type="button" onClick={() => fileInput.current?.click()}><Upload size={15} /> Choose PDF files</button>
            <button type="button" className="subtle" onClick={() => void insertBlankPage(false)}>Start with a blank page</button>
          </div>
          {(error || status) && (
            <p className={error ? 'jk-pdf-error' : 'jk-pdf-status'} role={error ? 'alert' : 'status'}>{error || status}</p>
          )}
        </div>
      ) : (
        <>
          <div className="jk-pdf-editor-topline">
            <div>
              <span>{meta.title}</span>
              <small>
                {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                {totalMarkCount > 0 ? ` · ${totalMarkCount} ${totalMarkCount === 1 ? 'edit' : 'edits'}` : ''}
                {hasRedaction ? ' · Contains redactions (pages flatten on export)' : ' · Local, zero uploads'}
              </small>
            </div>
            <div className="jk-pdf-top-actions">
              {isSignTool && (
                <button
                  type="button"
                  className="jk-pdf-secondary"
                  onClick={() => savedSignature ? armPlacement('signature', savedSignature) : setSigModal({ open: true, purpose: 'signature' })}
                >
                  <PenLine size={15} /> {savedSignature ? 'Place signature' : 'Create signature'}
                </button>
              )}
              <button type="button" className="jk-pdf-export" disabled={busy} onClick={() => void handleExport()}>
                <Download size={15} /> {busy ? 'Exporting…' : isSignTool ? 'Download signed PDF' : 'Export PDF'}
              </button>
            </div>
          </div>

          <div className="jk-pdf-toolbar" role="toolbar" aria-label="PDF editing tools">
            <button type="button" aria-pressed={mode === 'select' && viewMode === 'edit'} onClick={() => { setMode('select'); setPendingPlacement(null); setViewMode('edit') }}>
              <MousePointer2 size={15} /> Select
            </button>
            <button type="button" aria-pressed={mode === 'signature'} onClick={() => {
              setViewMode('edit')
              if (savedSignature) armPlacement('signature', savedSignature)
              else setSigModal({ open: true, purpose: 'signature' })
            }}>
              <PenLine size={15} /> Sign
            </button>
            <button type="button" aria-pressed={mode === 'text'} onClick={() => { setMode('text'); setPendingPlacement(null); setViewMode('edit') }}>
              <Type size={15} /> Text
            </button>
            <button type="button" aria-pressed={mode === 'highlight'} onClick={() => { setMode('highlight'); setPendingPlacement(null); setViewMode('edit') }}>
              <Highlighter size={15} /> Highlight
            </button>
            <button type="button" aria-pressed={mode === 'draw'} onClick={() => { setMode('draw'); setPendingPlacement(null); setViewMode('edit') }}>
              <Pencil size={15} /> Draw
            </button>
            <button type="button" aria-pressed={mode === 'image'} onClick={() => { setViewMode('edit'); imageInput.current?.click() }}>
              <ImagePlus size={15} /> Image
            </button>
            <button type="button" aria-pressed={mode === 'note'} onClick={() => { setMode('note'); setPendingPlacement(null); setViewMode('edit') }}>
              <MessageSquarePlus size={15} /> Note
            </button>
            <button type="button" aria-pressed={mode === 'whiteout'} onClick={() => { setMode('whiteout'); setPendingPlacement(null); setViewMode('edit') }}>
              <Eraser size={15} /> Whiteout
            </button>
            <button type="button" aria-pressed={mode === 'redact'} onClick={() => { setMode('redact'); setPendingPlacement(null); setViewMode('edit') }}>
              <span className="jk-redact-symbol" /> Redact
            </button>
            <button type="button" aria-label="Rectangle" title="Rectangle" aria-pressed={mode === 'rectangle'} onClick={() => { setMode('rectangle'); setPendingPlacement(null); setViewMode('edit') }}>
              <Square size={15} />
            </button>
            <button type="button" aria-label="Ellipse" title="Ellipse" aria-pressed={mode === 'ellipse'} onClick={() => { setMode('ellipse'); setPendingPlacement(null); setViewMode('edit') }}>
              <Circle size={15} />
            </button>
            <button type="button" aria-label="Line" title="Line" aria-pressed={mode === 'line'} onClick={() => { setMode('line'); setPendingPlacement(null); setViewMode('edit') }}>
              <Minus size={15} />
            </button>
            <button type="button" aria-label="Arrow" title="Arrow" aria-pressed={mode === 'arrow'} onClick={() => { setMode('arrow'); setPendingPlacement(null); setViewMode('edit') }}>
              <ArrowUpRight size={15} />
            </button>
            <button type="button" aria-label="Underline" title="Underline" aria-pressed={mode === 'underline'} onClick={() => { setMode('underline'); setPendingPlacement(null); setViewMode('edit') }}>
              <Underline size={15} />
            </button>
            <button type="button" aria-label="Strikethrough" title="Strikethrough" aria-pressed={mode === 'strike'} onClick={() => { setMode('strike'); setPendingPlacement(null); setViewMode('edit') }}>
              <Strikethrough size={15} />
            </button>
            <span className="jk-pdf-toolbar-divider" />
            <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!undoStack.length} onClick={undo}><Undo2 size={15} /></button>
            <button type="button" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!redoStack.length} onClick={redo}><Redo2 size={15} /></button>
            <button type="button" aria-label="Grid view" title="Toggle all-pages grid view" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode(v => v === 'grid' ? 'edit' : 'grid')}>
              <Grid2x2 size={15} />
            </button>
            {viewMode === 'edit' && (
              <>
                <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(0.5, +(v - 0.15).toFixed(2)))}><ZoomOut size={15} /></button>
                <span className="jk-pdf-zoom-label">{Math.round(zoom * 100)}%</span>
                <button type="button" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(2.5, +(v + 0.15).toFixed(2)))}><ZoomIn size={15} /></button>
              </>
            )}
          </div>

          {pendingPlacement && (
            <div className="jk-pdf-banner" role="status">
              <span>Click anywhere on page {activeIndex + 1} to place your <strong>{pendingPlacement.kind}</strong> (switch pages in the left panel first if needed).</span>
              <button type="button" onClick={() => { setPendingPlacement(null); setHoverPoint(null); setMode('select') }}>Cancel</button>
            </div>
          )}

          <div className="jk-pdf-editor-layout">
            <aside className="jk-pdf-pages-panel" aria-label="Pages">
              <div className="jk-pdf-panel-title">
                <strong>Pages</strong>
                <span>{pages.length}</span>
              </div>
              <ol>
                {pages.map((entry, index) => {
                  const source = sources.find(s => s.id === entry.source)
                  const count = (marks[entry.id] ?? []).length
                  return (
                    <li
                      key={entry.id}
                      draggable
                      className={dragOverIdx === index ? 'is-drag-over' : undefined}
                      onDragStart={() => setDragPageIdx(index)}
                      onDragOver={e => { e.preventDefault(); setDragOverIdx(index) }}
                      onDragLeave={() => setDragOverIdx(null)}
                      onDrop={e => {
                        e.preventDefault()
                        setDragOverIdx(null)
                        if (dragPageIdx !== null) movePage(dragPageIdx, index)
                        setDragPageIdx(null)
                      }}
                    >
                      <button
                        type="button"
                        aria-current={entry.id === selectedId ? 'page' : undefined}
                        onClick={() => { setSelectedId(entry.id); setViewMode('edit') }}
                      >
                        <span className="jk-pdf-thumb-frame">
                          <PageThumbCanvas source={source} index={entry.index} rotation={entry.rotation} size={52} />
                        </span>
                        <span className="jk-pdf-thumb-meta">
                          <strong>Page {index + 1}</strong>
                          <small>{entry.rotation ? `${entry.rotation}° · ` : ''}{count > 0 ? `${count} ${count === 1 ? 'mark' : 'marks'}` : (source?.file.name ?? 'PDF')}</small>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <div className="jk-pdf-rail-actions">
                <button type="button" className="jk-pdf-add-file" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={14} /> Add PDFs</button>
                <button type="button" className="jk-pdf-add-file" disabled={busy || pages.length >= MAX_PAGES} onClick={() => void insertBlankPage(true)}><FilePlus2 size={14} /> Blank page</button>
                <button type="button" className="jk-pdf-add-file" disabled={busy} onClick={() => rotateAllPages(90)}><RotateCw size={14} /> Rotate all 90°</button>
              </div>
            </aside>

            <div className="jk-pdf-page-center">
              <div className="jk-pdf-page-actions">
                <button type="button" title="Previous page" aria-label="Previous page" disabled={activeIndex <= 0} onClick={() => setSelectedId(pages[activeIndex - 1]?.id)}><ChevronLeft size={16} /></button>
                <form className="jk-page-jump" onSubmit={e => {
                  e.preventDefault()
                  const num = Number(pageJump)
                  if (Number.isInteger(num) && num >= 1 && num <= pages.length) { setSelectedId(pages[num - 1].id); setViewMode('edit') }
                }}>
                  <input
                    type="number"
                    aria-label="Go to page number"
                    min={1}
                    max={pages.length}
                    value={pageJump}
                    onChange={e => setPageJump(e.currentTarget.value)}
                    onBlur={() => {
                      const num = Number(pageJump)
                      if (Number.isInteger(num) && num >= 1 && num <= pages.length) setSelectedId(pages[num - 1].id)
                      else if (activeIndex >= 0) setPageJump(String(activeIndex + 1))
                    }}
                  />
                  <span>/ {pages.length}</span>
                </form>
                <button type="button" title="Next page" aria-label="Next page" disabled={activeIndex < 0 || activeIndex >= pages.length - 1} onClick={() => setSelectedId(pages[activeIndex + 1]?.id)}><ChevronRight size={16} /></button>
                <span className="jk-pdf-page-action-gap" />
                <button type="button" className="jk-page-rot-btn" title="Rotate page left 90°" aria-label="Rotate left 90°" onClick={() => activeEntry && rotatePage(activeEntry, -90)}><RotateCcw size={15} /><span>Rotate left</span></button>
                <button type="button" className="jk-page-rot-btn" title="Rotate page right 90°" aria-label="Rotate right 90°" onClick={() => activeEntry && rotatePage(activeEntry, 90)}><RotateCw size={15} /><span>Rotate right</span></button>
                <button type="button" title="Move page earlier" aria-label="Move page earlier" disabled={activeIndex <= 0} onClick={() => movePage(activeIndex, activeIndex - 1)}><ArrowUp size={15} /></button>
                <button type="button" title="Move page later" aria-label="Move page later" disabled={activeIndex < 0 || activeIndex >= pages.length - 1} onClick={() => movePage(activeIndex, activeIndex + 1)}><ArrowDown size={15} /></button>
                <button type="button" title="Duplicate page" aria-label="Duplicate page" disabled={pages.length >= MAX_PAGES} onClick={() => activeEntry && duplicatePage(activeEntry)}><Copy size={15} /></button>
                <button type="button" title="Delete page" aria-label="Delete page" disabled={pages.length < 2} onClick={() => activeEntry && deletePage(activeEntry)}><Trash2 size={15} /></button>
              </div>

              {viewMode === 'grid' ? (
                <div className="jk-pdf-grid-stage">
                  {pages.map((entry, index) => {
                    const source = sources.find(s => s.id === entry.source)
                    const count = (marks[entry.id] ?? []).length
                    return (
                      <div
                        key={entry.id}
                        draggable
                        className={`jk-grid-card${entry.id === selectedId ? ' is-active' : ''}${dragOverIdx === index ? ' is-drag-over' : ''}`}
                        onDragStart={() => setDragPageIdx(index)}
                        onDragOver={e => { e.preventDefault(); setDragOverIdx(index) }}
                        onDragLeave={() => setDragOverIdx(null)}
                        onDrop={e => {
                          e.preventDefault()
                          setDragOverIdx(null)
                          if (dragPageIdx !== null) movePage(dragPageIdx, index)
                          setDragPageIdx(null)
                        }}
                      >
                        <button
                          type="button"
                          className="jk-grid-thumb"
                          aria-label={`Open page ${index + 1}`}
                          onClick={() => { setSelectedId(entry.id); setViewMode('edit') }}
                        >
                          <PageThumbCanvas source={source} index={entry.index} rotation={entry.rotation} size={180} />
                          <span className="jk-grid-badge">{index + 1}</span>
                          {count > 0 && <span className="jk-grid-count">{count} {count === 1 ? 'edit' : 'edits'}</span>}
                        </button>
                        <div className="jk-grid-controls">
                          <button type="button" aria-label={`Move page ${index + 1} left`} disabled={index === 0} onClick={() => movePage(index, index - 1)}><ArrowLeft size={13} /></button>
                          <button type="button" aria-label={`Move page ${index + 1} right`} disabled={index === pages.length - 1} onClick={() => movePage(index, index + 1)}><ArrowRight size={13} /></button>
                          <button type="button" aria-label={`Rotate page ${index + 1}`} onClick={() => rotatePage(entry, 90)}><RotateCw size={13} /></button>
                          <button type="button" aria-label={`Duplicate page ${index + 1}`} disabled={pages.length >= MAX_PAGES} onClick={() => duplicatePage(entry)}><Copy size={13} /></button>
                          <button type="button" aria-label={`Delete page ${index + 1}`} disabled={pages.length < 2} onClick={() => deletePage(entry)}><Trash2 size={13} /></button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="jk-pdf-page-stage" ref={pageArea}>
                  <div className="jk-pdf-canvas-stack" ref={canvasStackRef} data-mode={mode} hidden={!activeEntry}>
                    <canvas ref={pageCanvas} aria-label={`PDF page ${activeIndex + 1}`} />
                    <canvas
                      ref={markCanvas}
                      aria-label="PDF page interactive overlay"
                      onPointerDown={onSurfacePointerDown}
                      onPointerMove={onSurfacePointerMove}
                      onPointerUp={onSurfacePointerUp}
                      onPointerCancel={onSurfacePointerUp}
                      onPointerLeave={() => setHoverPoint(null)}
                    />
                    {selectedMark && activeBounds && displaySize.w > 0 && (
                      <>
                        {editingTextId !== selectedMark.id && (() => {
                          const rotRad = ((selectedMark.rotation ?? 0) * Math.PI) / 180
                          const hasRot = Boolean(selectedMark.rotation && !selectedMark.strokes?.length && !isLineLike(selectedMark.type))
                          const cx = activeBounds.x + activeBounds.w / 2
                          const cy = activeBounds.y + activeBounds.h / 2
                          const wPx = activeBounds.w * displaySize.w
                          const hPx = activeBounds.h * displaySize.h
                          const visHalfH = hasRot
                            ? (Math.abs(wPx * Math.sin(rotRad)) + Math.abs(hPx * Math.cos(rotRad))) / 2
                            : hPx / 2
                          const visHalfW = hasRot
                            ? (Math.abs(wPx * Math.cos(rotRad)) + Math.abs(hPx * Math.sin(rotRad))) / 2
                            : wPx / 2
                          const topPct = ((cy * displaySize.h - visHalfH) / Math.max(1, displaySize.h)) * 100
                          const rightPct = (1 - (cx * displaySize.w + visHalfW) / Math.max(1, displaySize.w)) * 100
                          return (
                            <div
                              className="jk-selection-bar"
                              style={{
                                top: `max(4px, calc(${topPct}% - 34px))`,
                                right: `max(4px, ${rightPct}%)`,
                              }}
                              onPointerDown={e => e.stopPropagation()}
                            >
                              <button type="button" title="Rotate left 90°" aria-label="Rotate item left 90°" onClick={() => rotateSelectedMark(-90)}><RotateCcw size={12} /></button>
                              <button type="button" title="Rotate right 90°" aria-label="Rotate item right 90°" onClick={() => rotateSelectedMark(90)}><RotateCw size={12} /></button>
                              <button type="button" title="Duplicate" aria-label="Duplicate selected item" onClick={() => duplicateSelectedMark()}><Copy size={12} /></button>
                              <button type="button" title="Bring forward" aria-label="Bring selected item forward" onClick={() => reorderSelectedLayer('front')}><Layers size={12} /></button>
                              <button type="button" title="Delete" aria-label="Delete selected item" onClick={deleteSelectedMark}><Trash2 size={12} /></button>
                            </div>
                          )
                        })()}
                        <div
                          className="jk-selection-box"
                          style={{
                            left: `${activeBounds.x * 100}%`,
                            top: `${activeBounds.y * 100}%`,
                            width: `${activeBounds.w * 100}%`,
                            height: `${activeBounds.h * 100}%`,
                            transform: selectedMark.rotation && !selectedMark.strokes?.length && !isLineLike(selectedMark.type)
                              ? `rotate(${selectedMark.rotation}deg)`
                              : undefined,
                          }}
                          onPointerDown={e => startSelectionDrag(e, selectedMark)}
                          onPointerMove={onSurfacePointerMove}
                          onPointerUp={onSurfacePointerUp}
                          onPointerCancel={onSurfacePointerUp}
                          onDoubleClick={e => {
                            if (selectedMark.type === 'text') { e.stopPropagation(); setEditingTextId(selectedMark.id) }
                          }}
                        >
                          {editingTextId === selectedMark.id && selectedMark.type === 'text' ? (
                            <textarea
                              className="jk-inline-text-editor"
                              aria-label="Edit text on page"
                              autoFocus
                              value={selectedMark.text ?? ''}
                              style={{
                                fontFamily: selectedMark.fontFamily === 'serif' ? 'Georgia, serif' : selectedMark.fontFamily === 'mono' ? 'monospace' : selectedMark.fontFamily === 'script' ? 'cursive' : 'sans-serif',
                                fontSize: `${Math.max(8, (selectedMark.fontSize ?? 14) * (displaySize.w / Math.max(1, pageMeta.w)))}px`,
                                fontWeight: selectedMark.bold ? 700 : 400,
                                fontStyle: selectedMark.italic ? 'italic' : 'normal',
                                textAlign: selectedMark.align ?? 'left',
                                color: selectedMark.color ?? '#14161a',
                                background: selectedMark.bgColor || 'rgba(255,255,255,0.9)',
                              }}
                              onPointerDown={e => e.stopPropagation()}
                              onChange={e => {
                                const val = e.currentTarget.value
                                const lines = val.split('\n').length
                                const neededH = clamp((lines * (selectedMark.fontSize ?? 14) * 1.32 + 12) / Math.max(1, pageMeta.h), 0.03, 0.9)
                                updateSelectedMark({ text: val, h: Math.max(selectedMark.h, neededH) }, false)
                              }}
                              onBlur={() => setEditingTextId(null)}
                              onKeyDown={e => { if (e.key === 'Escape') setEditingTextId(null) }}
                            />
                          ) : (
                            handleList.map(h => (
                              <span
                                key={h}
                                className={`jk-resize-handle jk-handle-${h}`}
                                onPointerDown={e => startSelectionDrag(e, selectedMark, h)}
                                onPointerMove={onSurfacePointerMove}
                                onPointerUp={onSurfacePointerUp}
                                onPointerCancel={onSurfacePointerUp}
                              />
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              <p className="jk-pdf-status" role="status">
                {status || (mode === 'redact'
                  ? 'Drag a box over content to permanently redact it. On export, every page of that PDF becomes a flat image with metadata stripped.'
                  : mode === 'signature'
                    ? pendingPlacement ? 'Click the exact spot on this page to place your signature.' : 'Draw your signature directly on the page, or use the Sign panel on the right.'
                    : mode === 'text'
                      ? 'Click anywhere on the page to add a styled text box.'
                      : mode === 'whiteout'
                        ? 'Drag a white box to cover old text, then add new text on top.'
                        : 'Select any item to drag, resize, edit, duplicate, or nudge with arrow keys.')}
              </p>
            </div>

            <aside className="jk-pdf-properties" aria-label="Tools and properties">
              <div className="jk-pdf-panel-title">
                <strong>{selectedMark ? `Edit ${selectedMark.label ?? selectedMark.type}` : isSignTool ? 'Sign fields' : 'Properties'}</strong>
                {selectedMark && <button type="button" className="jk-clear-sel" onClick={() => setSelectedMarkId(null)}>Done</button>}
              </div>

              <div className="jk-prop-scroll">
                {!selectedMark && (isSignTool || mode === 'signature') && (
                  <div className="jk-prop-section">
                    <div className="jk-prop-label">Signature & fields</div>
                    <div className="jk-sign-field-list">
                      <div className="jk-sign-field-card">
                        {savedSignature ? (
                          <button type="button" className="jk-sign-asset-btn" onClick={() => armPlacement('signature', savedSignature)}>
                            <img src={savedSignature.dataUrl} alt="Saved signature" />
                            <span>Place signature</span>
                          </button>
                        ) : (
                          <button type="button" className="jk-sign-field-btn" onClick={() => setSigModal({ open: true, purpose: 'signature' })}>
                            <PenLine size={15} /> Create signature
                          </button>
                        )}
                        {savedSignature && (
                          <button type="button" className="jk-sign-edit-btn" onClick={() => setSigModal({ open: true, purpose: 'signature' })}>Edit</button>
                        )}
                      </div>
                      <div className="jk-sign-field-card">
                        {savedInitials ? (
                          <button type="button" className="jk-sign-asset-btn" onClick={() => armPlacement('initials', savedInitials)}>
                            <img src={savedInitials.dataUrl} alt="Saved initials" />
                            <span>Place initials</span>
                          </button>
                        ) : (
                          <button type="button" className="jk-sign-field-btn" onClick={() => setSigModal({ open: true, purpose: 'initials' })}>
                            <UserCheck size={15} /> Add initials
                          </button>
                        )}
                        {savedInitials && (
                          <button type="button" className="jk-sign-edit-btn" onClick={() => setSigModal({ open: true, purpose: 'initials' })}>Edit</button>
                        )}
                      </div>
                      <div className="jk-sign-field-card">
                        {savedStamp ? (
                          <button type="button" className="jk-sign-asset-btn" onClick={() => armPlacement('stamp', savedStamp)}>
                            <img src={savedStamp.dataUrl} alt="Saved stamp" />
                            <span>Place stamp</span>
                          </button>
                        ) : (
                          <button type="button" className="jk-sign-field-btn" onClick={() => setSigModal({ open: true, purpose: 'stamp' })}>
                            <Stamp size={15} /> Company stamp
                          </button>
                        )}
                        {savedStamp && (
                          <button type="button" className="jk-sign-edit-btn" onClick={() => setSigModal({ open: true, purpose: 'stamp' })}>Edit</button>
                        )}
                      </div>
                      <div className="jk-prop-col">
                        <label className="jk-prop-col">
                          <span>Full name</span>
                          <input type="text" placeholder="Jordan Patel" value={fullName} onChange={e => setFullName(e.currentTarget.value)} />
                        </label>
                        <button type="button" className="jk-sign-field-btn" onClick={() => quickPlaceText(fullName, { fontSize: 13, label: 'Name' })}>
                          <Type size={14} /> Insert name on page {activeIndex + 1}
                        </button>
                      </div>
                      <div className="jk-prop-col">
                        <label className="jk-prop-col">
                          <span>Date format</span>
                          <select value={dateFormat} onChange={e => setDateFormat(e.currentTarget.value as typeof dateFormat)}>
                            <option value="long">{formatSignatureDate('long')}</option>
                            <option value="iso">{formatSignatureDate('iso')}</option>
                            <option value="dmy">{formatSignatureDate('dmy')}</option>
                            <option value="mdy">{formatSignatureDate('mdy')}</option>
                          </select>
                        </label>
                        <button type="button" className="jk-sign-field-btn" onClick={() => quickPlaceText(formatSignatureDate(dateFormat), { fontSize: 12, label: 'Date' })}>
                          <Calendar size={14} /> Insert date on page {activeIndex + 1}
                        </button>
                      </div>
                      <button type="button" className="jk-sign-field-btn" onClick={() => { setMode('text'); setPendingPlacement(null); setViewMode('edit') }}>
                        <Type size={14} /> Add custom rich text
                      </button>
                      <button type="button" className="jk-sign-field-btn" onClick={() => { setMode('signature'); setPendingPlacement(null); setViewMode('edit') }}>
                        <Pencil size={14} /> Draw directly on page
                      </button>
                    </div>
                  </div>
                )}

                {selectedMark && (
                  <>
                    {renderInspectorPosition(selectedMark)}
                    {selectedMark.type === 'text' && renderRichTextControls(selectedMark)}
                    {selectedMark.type === 'note' && (
                      <div className="jk-prop-section">
                        <label className="jk-prop-col">
                          <span>Comment text</span>
                          <textarea
                            rows={4}
                            value={selectedMark.text ?? ''}
                            placeholder="Write your note…"
                            onChange={e => updateSelectedMark({ text: e.currentTarget.value }, false)}
                          />
                        </label>
                        <div className="jk-sig-swatches" role="group" aria-label="Note color">
                          <span>Color</span>
                          {HIGHLIGHT_SWATCHES.map(sw => (
                            <button key={sw} type="button" className="jk-color-swatch" style={{ backgroundColor: sw }} aria-label={`Note color ${sw}`} aria-pressed={(selectedMark.color ?? '#ffdc20').toLowerCase() === sw.toLowerCase()} onClick={() => updateSelectedMark({ color: sw })} />
                          ))}
                        </div>
                      </div>
                    )}
                    {isImageLike(selectedMark.type) && (
                      <div className="jk-prop-section">
                        <label className="jk-sig-slider">
                          <span>Opacity {Math.round((selectedMark.opacity ?? 1) * 100)}%</span>
                          <input type="range" min={0.1} max={1} step={0.05} value={selectedMark.opacity ?? 1} onChange={e => updateSelectedMark({ opacity: Number(e.currentTarget.value) }, false)} />
                        </label>
                      </div>
                    )}
                    {['highlight', 'underline', 'strike', 'rectangle', 'ellipse', 'line', 'arrow', 'draw', 'whiteout'].includes(selectedMark.type) && (
                      <div className="jk-prop-section">
                        {selectedMark.type !== 'whiteout' && (
                          <div className="jk-sig-swatches" role="group" aria-label="Stroke or highlight color">
                            <span>Color</span>
                            {(selectedMark.type === 'highlight' ? HIGHLIGHT_SWATCHES : INK_SWATCHES).map(sw => (
                              <button key={sw} type="button" className="jk-color-swatch" style={{ backgroundColor: sw }} aria-label={`Color ${sw}`} aria-pressed={(selectedMark.color ?? '').toLowerCase() === sw.toLowerCase()} onClick={() => updateSelectedMark({ color: sw })} />
                            ))}
                            <label className="jk-color-custom" aria-label="Custom color">
                              <input type="color" aria-label="Custom color" value={selectedMark.color ?? '#1746d1'} onChange={e => updateSelectedMark({ color: e.currentTarget.value }, false)} />
                            </label>
                          </div>
                        )}
                        {(selectedMark.type === 'rectangle' || selectedMark.type === 'ellipse') && (
                          <div className="jk-prop-bg">
                            <span>Fill</span>
                            <div className="jk-bg-chips">
                              <button type="button" aria-pressed={!selectedMark.fillColor || selectedMark.fillColor === 'transparent'} onClick={() => updateSelectedMark({ fillColor: 'transparent' })}>None</button>
                              <button type="button" aria-pressed={selectedMark.fillColor === '#ffffff'} onClick={() => updateSelectedMark({ fillColor: '#ffffff' })}>White</button>
                              <label className="jk-color-custom" aria-label="Custom fill color">
                                <input type="color" aria-label="Custom fill color" value={selectedMark.fillColor && selectedMark.fillColor !== 'transparent' ? selectedMark.fillColor : '#ffffff'} onChange={e => updateSelectedMark({ fillColor: e.currentTarget.value }, false)} />
                              </label>
                            </div>
                          </div>
                        )}
                        {!['highlight', 'whiteout'].includes(selectedMark.type) && (
                          <label className="jk-sig-slider">
                            <span>Thickness {selectedMark.strokeWidth ?? 2} pt</span>
                            <input type="range" min={1} max={12} step={0.5} value={selectedMark.strokeWidth ?? 2} onChange={e => updateSelectedMark({ strokeWidth: Number(e.currentTarget.value) }, false)} />
                          </label>
                        )}
                        <label className="jk-sig-slider">
                          <span>Opacity {Math.round((selectedMark.opacity ?? (selectedMark.type === 'highlight' ? 0.36 : 1)) * 100)}%</span>
                          <input type="range" min={0.1} max={1} step={0.05} value={selectedMark.opacity ?? (selectedMark.type === 'highlight' ? 0.36 : 1)} onChange={e => updateSelectedMark({ opacity: Number(e.currentTarget.value) }, false)} />
                        </label>
                      </div>
                    )}
                    <div className="jk-prop-section jk-prop-actions">
                      <button type="button" onClick={() => reorderSelectedLayer('front')}>Bring forward</button>
                      <button type="button" onClick={() => reorderSelectedLayer('back')}>Send back</button>
                      <button type="button" onClick={() => duplicateSelectedMark()}>Duplicate</button>
                      <button type="button" className="is-danger" onClick={deleteSelectedMark}>Delete</button>
                    </div>
                  </>
                )}

                {!selectedMark && mode === 'text' && renderRichTextControls(null)}
                {!selectedMark && ['highlight', 'underline', 'strike', 'draw', 'rectangle', 'ellipse', 'line', 'arrow'].includes(mode) && (
                  <div className="jk-prop-section">
                    <div className="jk-prop-label">{mode[0].toUpperCase() + mode.slice(1)} style</div>
                    <div className="jk-sig-swatches" role="group" aria-label="Tool color">
                      <span>Color</span>
                      {(mode === 'highlight' ? HIGHLIGHT_SWATCHES : INK_SWATCHES).map(sw => {
                        const active = mode === 'highlight' ? highlightColor : strokeColor
                        return (
                          <button
                            key={sw}
                            type="button"
                            className="jk-color-swatch"
                            style={{ backgroundColor: sw }}
                            aria-label={`Tool color ${sw}`}
                            aria-pressed={active.toLowerCase() === sw.toLowerCase()}
                            onClick={() => mode === 'highlight' ? setHighlightColor(sw) : setStrokeColor(sw)}
                          />
                        )
                      })}
                      <label className="jk-color-custom" aria-label="Custom tool color">
                        <input type="color" aria-label="Custom tool color" value={mode === 'highlight' ? highlightColor : strokeColor} onChange={e => mode === 'highlight' ? setHighlightColor(e.currentTarget.value) : setStrokeColor(e.currentTarget.value)} />
                      </label>
                    </div>
                    {(mode === 'rectangle' || mode === 'ellipse') && (
                      <div className="jk-prop-bg">
                        <span>Fill</span>
                        <div className="jk-bg-chips">
                          <button type="button" aria-pressed={fillColor === 'transparent'} onClick={() => setFillColor('transparent')}>None</button>
                          <button type="button" aria-pressed={fillColor === '#ffffff'} onClick={() => setFillColor('#ffffff')}>White</button>
                        </div>
                      </div>
                    )}
                    {mode !== 'highlight' && (
                      <label className="jk-sig-slider">
                        <span>Thickness {strokeWidth} pt</span>
                        <input type="range" min={1} max={12} step={0.5} value={strokeWidth} onChange={e => setStrokeWidth(Number(e.currentTarget.value))} />
                      </label>
                    )}
                  </div>
                )}

                {!selectedMark && (
                  <dl className="jk-prop-meta">
                    <dt>Document</dt><dd>{activeSource?.file.name ?? '—'}</dd>
                    <dt>Page size</dt><dd>{Math.round(pageMeta.w)} × {Math.round(pageMeta.h)} pt</dd>
                    <dt>Rotation</dt><dd>{activeEntry?.rotation ?? 0}°</dd>
                    <dt>Edits on page</dt><dd>{pageMarks.length}</dd>
                  </dl>
                )}

                {activeSource && (activeSource.form.fields.length > 0 || activeSource.form.unsupported.length > 0) && (
                  <div className="jk-pdf-form-fields">
                    <strong>Form fields</strong>
                    <p>Values are filled and flattened on export.</p>
                    {activeSource.form.unsupported.length > 0 && (
                      <p role="alert">Unsupported fields: {activeSource.form.unsupported.join(', ')}.</p>
                    )}
                    {activeSource.form.fields.map(field => {
                      const value = formValues[activeSource.id]?.[field.name] ?? field.value
                      const update = (next: FormValue) => setFormValues(prev => ({ ...prev, [activeSource.id]: { ...prev[activeSource.id], [field.name]: next } }))
                      return (
                        <label key={field.name}>
                          <span>{field.name}</span>
                          {field.kind === 'checkbox'
                            ? <input type="checkbox" disabled={field.readOnly} checked={Boolean(value)} onChange={e => update(e.currentTarget.checked)} />
                            : field.kind === 'select' || field.kind === 'radio'
                              ? <select disabled={field.readOnly} value={String(value)} onChange={e => update(e.currentTarget.value)}><option value="">No selection</option>{value && !field.choices?.includes(String(value)) && <option value={String(value)}>{String(value)}</option>}{field.choices?.map(choice => <option key={choice} value={choice}>{choice}</option>)}</select>
                              : field.multiline
                                ? <textarea disabled={field.readOnly} maxLength={field.maxLength} value={String(value)} onChange={e => update(e.currentTarget.value)} />
                                : <input type="text" disabled={field.readOnly} maxLength={field.maxLength} value={String(value)} onChange={e => update(e.currentTarget.value)} />}
                        </label>
                      )
                    })}
                  </div>
                )}

                <div className="jk-pdf-search">
                  <label htmlFor="jk-pdf-search">Search text</label>
                  <div>
                    <input
                      id="jk-pdf-search"
                      value={search}
                      onChange={e => setSearch(e.currentTarget.value)}
                      onKeyDown={e => { if (e.key === 'Enter') void searchDocument() }}
                      placeholder="Find in PDF"
                    />
                    <button type="button" aria-label="Search PDF" disabled={busy} onClick={() => void searchDocument()}><Search size={15} /></button>
                  </div>
                  {searchResults.length > 0 && (
                    <ul>
                      {searchResults.map(result => {
                        const pos = pages.findIndex(p => p.id === result.id)
                        return <li key={result.id}><button type="button" onClick={() => { setSelectedId(result.id); setViewMode('edit') }}>Page {pos + 1}</button></li>
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </aside>
          </div>

          <div className="jk-pdf-editor-footer">
            <span>{pages.length} {pages.length === 1 ? 'page' : 'pages'} · {sources.length} {sources.length === 1 ? 'PDF' : 'PDFs'} · {activeSource?.file.name ?? ''}</span>
            <div>
              <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>Add PDFs</button>
              <button type="button" disabled={busy} onClick={clearProject}>Clear project</button>
            </div>
          </div>
          {error && <p className="jk-pdf-error" role="alert">{error}</p>}
        </>
      )}
    </section>
  )
}
