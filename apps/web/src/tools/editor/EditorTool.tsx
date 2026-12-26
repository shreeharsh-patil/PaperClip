import { lazy, Suspense, useDeferredValue, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import DocumentPreview from '../../components/text-workspace/DocumentPreview'
import {
  DOCUMENT_LIMIT, VISUAL_EDIT_LIMIT, documentFormat, documentText, plainTextDocument, renderMarkdown, sanitizeDocument, type DocumentFormat,
} from '../../components/text-workspace/documents'
import { readText, suffix } from '../../files'
import DocumentViewer from './DocumentViewer'
import './editor-tool.css'

const NO_FILES: File[] = []
const RichTextComposer = lazy(() => import('../../components/text-workspace/RichTextComposer'))
const SourceEditor = lazy(() => import('../../components/text-workspace/SourceEditor'))
const loading = <p className="pc-document-empty" role="status">Opening editor…</p>

function downloadBlob(name: string, blob: Blob, onOutput?: (file: File) => void) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  onOutput?.(new File([blob], name, { type: blob.type }))
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
function download(name: string, contents: string, type: string) {
  downloadBlob(name, new Blob([contents], { type }))
}
function exportHtml(contents: string) {
  download('paperclip-document.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>Paperclip document</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1.25rem;line-height:1.65;color:#14161a}pre{background:#f2f4f8;padding:.85rem;overflow:auto}blockquote{border-left:3px solid #14161a;margin:1rem 0;padding-left:1rem;color:#575e69}table{border-collapse:collapse}th,td{border:1px solid #d0d5dd;padding:.4rem .6rem}mark{padding:0 .12em;border-radius:2px}</style></head><body>' + sanitizeDocument(contents) + '</body></html>', 'text/html;charset=utf-8')
}
async function exportPdfFromRich(source: string, format: 'html' | 'markdown', onOutput?: (file: File) => void) {
  const { blocksToPdf, htmlToBlocks, markdownToBlocks } = await import('../pdf-suite/rich-doc')
  const blocks = format === 'markdown' ? markdownToBlocks(source) : htmlToBlocks(source)
  const { bytes } = await blocksToPdf(blocks, 'Paperclip document')
  downloadBlob('paperclip-document.pdf', new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], { type: 'application/pdf' }), onOutput)
}
async function exportDocxFromRich(source: string, format: 'html' | 'markdown') {
  const { blocksToDocx, htmlToBlocks, markdownToBlocks } = await import('../pdf-suite/rich-doc')
  const blocks = format === 'markdown' ? markdownToBlocks(source) : htmlToBlocks(source)
  const bytes = blocksToDocx(blocks, 'Paperclip document')
  downloadBlob('paperclip-document.docx', new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
}

function DocumentControls({ kind, files, onLoad, source, text, exportActions, children }: {
  kind: 'rich' | 'markdown'; files: File[]; onLoad: (source: string, format: DocumentFormat) => void;
  source: string; text: string; exportActions: ReactNode; children: ReactNode;
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const [remember, setRemember] = useState(false)
  const [message, setMessage] = useState('')
  const [hasSaved, setHasSaved] = useState(false)
  const key = 'paperclip:editor:v1:' + kind

  useEffect(() => {
    try { setHasSaved(localStorage.getItem(key) !== null) } catch { /* storage disabled */ }
  }, [key])
  useEffect(() => {
    if (!remember) return
    const timer = window.setTimeout(() => {
      try {
        if (new Blob([source]).size > DOCUMENT_LIMIT) {
          setMessage('Draft is too large to save in this browser.')
          return
        }
        localStorage.setItem(key, source)
        setHasSaved(true)
      } catch { setMessage('This browser could not save the draft.') }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [key, remember, source])

  async function importFile(file: File) {
    const sequence = ++request.current
    const format = documentFormat(suffix(file.name))
    if (!format || (kind === 'markdown' && format === 'html')) {
      setMessage(kind === 'rich' ? 'Open an HTML, Markdown, or plain text file.' : 'Open a Markdown or plain text file.')
      return
    }
    if (file.size > DOCUMENT_LIMIT) { setMessage('Choose a document no larger than 1 MiB.'); return }
    try {
      const body = await readText(file)
      if (sequence !== request.current) return
      onLoad(body, format)
      setMessage('Opened ' + file.name)
    } catch {
      if (sequence === request.current) setMessage('The document could not be opened.')
    }
  }

  const firstFile = files[0]
  const importStaged = useEffectEvent((file: File) => void importFile(file))
  useEffect(() => {
    if (firstFile) importStaged(firstFile)
    return () => { request.current += 1 }
  }, [firstFile])

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (file) void importFile(file)
  }

  const [confirmAction, setConfirmAction] = useState<'restore' | 'forget' | null>(null)

  function restore(force = false) {
    if (!force && source.trim() && source !== '<p></p>') { setConfirmAction('restore'); return }
    setConfirmAction(null)
    try {
      const draft = localStorage.getItem(key)
      if (draft === null) { setHasSaved(false); return }
      request.current += 1
      onLoad(draft, kind === 'rich' ? 'html' : 'markdown')
      setMessage('Saved draft restored.')
    } catch { setMessage('This browser could not read the draft.') }
  }

  function forget(force = false) {
    if (!force) { setConfirmAction('forget'); return }
    setConfirmAction(null)
    try {
      localStorage.removeItem(key)
      setRemember(false)
      setHasSaved(false)
      setMessage('Saved draft deleted.')
    } catch { setMessage('This browser could not delete the draft.') }
  }

  const deferredText = useDeferredValue(text)
  const count = useMemo(() => {
    const words = deferredText.trim() ? deferredText.trim().split(/\s+/u).length : 0
    return {
      words,
      characters: Array.from(deferredText).length,
      minutes: words ? Math.max(1, Math.ceil(words / 220)) : 0,
    }
  }, [deferredText])

  return <div className="pc-editor">
    <header className="pc-editor-files">
      <div className="pc-editor-actions">
        <input ref={input} type="file" accept={kind === 'rich' ? '.txt,.html,.htm,.md,.markdown' : '.txt,.md,.markdown'} onChange={choose} hidden />
        <button type="button" onClick={() => input.current?.click()}>Open file</button>
        {exportActions}
      </div>
      <div className="pc-editor-actions">
        <label htmlFor={id}><input id={id} type="checkbox" checked={remember} onChange={event => setRemember(event.currentTarget.checked)} /> Save drafts in this browser</label>
        {hasSaved && (confirmAction ? (
          <>
            <span className="muted" role="status">{confirmAction === 'restore' ? 'Replace current text?' : 'Delete saved draft?'}</span>
            <button type="button" onClick={() => confirmAction === 'restore' ? restore(true) : forget(true)}>Confirm</button>
            <button type="button" onClick={() => setConfirmAction(null)}>Cancel</button>
          </>
        ) : (
          <><button type="button" onClick={() => restore()}>Restore draft</button><button type="button" onClick={() => forget()}>Delete draft</button></>
        ))}
      </div>
    </header>
    {children}
    <footer className="pc-editor-footer">
      <span>{count.words.toLocaleString()} words · {count.characters.toLocaleString()} characters{count.minutes ? ` · ~${count.minutes} min read` : ''}</span>
      <span role="status">{message || 'Files stay on this device.'}</span>
    </footer>
  </div>
}

function RichText({ files, onOutput }: { files: File[]; onOutput?: (file: File) => void }) {
  const [source, setSource] = useState('')
  const [mode, setMode] = useState<'write' | 'source' | 'preview'>('write')
  const [sourceOpened, setSourceOpened] = useState(false)
  const [exportError, setExportError] = useState('')
  const deferred = useDeferredValue(source)
  const text = useMemo(() => deferred.length <= DOCUMENT_LIMIT ? documentText(deferred) : '', [deferred])
  const visualAvailable = source.length <= VISUAL_EDIT_LIMIT
  const hasText = text.trim().length > 0

  function load(contents: string, format: DocumentFormat) {
    const html = format === 'markdown' ? renderMarkdown(contents) : format === 'prose' ? plainTextDocument(contents) : sanitizeDocument(contents)
    setSource(html)
    setExportError('')
    if (html.length > VISUAL_EDIT_LIMIT) {
      setSourceOpened(true)
      setMode('source')
    }
  }

  return (
    <DocumentControls kind="rich" files={files} source={source} text={text} onLoad={load}
      exportActions={<>
        <button type="button" disabled={!hasText} onClick={() => { setExportError(''); void exportPdfFromRich(source, 'html', onOutput).catch(e => setExportError(e instanceof Error ? e.message : 'Could not export PDF.')) }}>Export PDF</button>
        <button type="button" disabled={!hasText} onClick={() => { setExportError(''); void exportDocxFromRich(source, 'html').catch(e => setExportError(e instanceof Error ? e.message : 'Could not export DOCX.')) }}>Export DOCX</button>
        <button type="button" disabled={!source} onClick={() => exportHtml(source)}>Download HTML</button>
        <button type="button" disabled={!source} onClick={() => download('paperclip-document.txt', documentText(source), 'text/plain;charset=utf-8')}>Download text</button>
      </>}>
      {exportError && <p className="pc-document-file-error" role="alert">{exportError}</p>}
      <div className="pc-editor-format" role="group" aria-label="Document view">
        <button type="button" aria-pressed={mode === 'write'} onClick={() => setMode('write')}>Rich text</button>
        <button type="button" aria-pressed={mode === 'source'} onClick={() => { setSourceOpened(true); setMode('source') }}>HTML source</button>
        <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
      </div>
      <div className="pc-editor-content" hidden={mode !== 'write'}>
        {visualAvailable ? (
          <Suspense fallback={loading}>
            <RichTextComposer label="Rich text document" value={source} onChange={change => setSource(change.html)} />
          </Suspense>
        ) : <p className="pc-document-empty">This document is too large for rich text editing. Continue in HTML source.</p>}
      </div>
      {sourceOpened && (
        <div className="pc-editor-content" hidden={mode !== 'source'}>
          <Suspense fallback={loading}>
            <SourceEditor label="HTML source editor" format="html" value={source} onChange={setSource} />
          </Suspense>
        </div>
      )}
      {mode === 'preview' && <div className="pc-editor-content"><DocumentPreview label="Rich text preview" value={source} format="html" /></div>}
    </DocumentControls>
  )
}

function Markdown({ files, onOutput }: { files: File[]; onOutput?: (file: File) => void }) {
  const [source, setSource] = useState('')
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split')
  const [exportError, setExportError] = useState('')

  return (
    <DocumentControls kind="markdown" files={files} source={source} text={source} onLoad={setSource}
      exportActions={<>
        <button type="button" disabled={!source.trim()} onClick={() => { setExportError(''); void exportPdfFromRich(source, 'markdown', onOutput).catch(e => setExportError(e instanceof Error ? e.message : 'Could not export PDF.')) }}>Export PDF</button>
        <button type="button" disabled={!source} onClick={() => download('paperclip-document.md', source, 'text/markdown;charset=utf-8')}>Download Markdown</button>
        <button type="button" disabled={!source} onClick={() => exportHtml(renderMarkdown(source))}>Download HTML</button>
      </>}>
      {exportError && <p className="pc-document-file-error" role="alert">{exportError}</p>}
      <div className="pc-editor-format" role="group" aria-label="Markdown view">
        <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
        <button type="button" aria-pressed={mode === 'split'} onClick={() => setMode('split')}>Split view</button>
        <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
      </div>
      <div className="pc-editor-panes pc-editor-content" data-mode={mode}>
        <section aria-label="Markdown source" hidden={mode === 'preview'}>
          <h3>Markdown source</h3>
          <Suspense fallback={loading}>
            <SourceEditor label="Markdown source editor" format="markdown" value={source} onChange={setSource} />
          </Suspense>
        </section>
        {mode !== 'edit' && (
          <section aria-label="Markdown preview panel">
            <h3>Preview</h3>
            <DocumentPreview label="Markdown preview" value={source} format="markdown" />
          </section>
        )}
      </div>
    </DocumentControls>
  )
}

export default function EditorTool({ toolId, files = NO_FILES, onOutput }: { toolId: string; files?: File[]; onOutput?: (file: File) => void }) {
  if (toolId === 'document-viewer') return <DocumentViewer files={files} />
  return toolId === 'markdown-editor' ? <Markdown files={files} onOutput={onOutput} /> : <RichText files={files} onOutput={onOutput} />
}
