import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react'
import DocumentPreview from '../../components/text-workspace/DocumentPreview'
import { DOCUMENT_LIMIT, documentFormat, type DocumentFormat } from '../../components/text-workspace/documents'
import { readText, suffix } from '../../files'

const SourceEditor = lazy(() => import('../../components/text-workspace/SourceEditor'))
const fileFormats: Record<string, DocumentFormat> = {
  'text/plain': 'prose',
  'text/markdown': 'markdown',
  'text/html': 'html',
}

export default function DocumentViewer({ files }: { files: File[] }) {
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const [value, setValue] = useState('')
  const [format, setFormat] = useState<DocumentFormat>('prose')
  const [mode, setMode] = useState<'preview' | 'source'>('preview')
  const [sourceOpened, setSourceOpened] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  async function openFile(file: File) {
    const sequence = ++request.current
    setStatus('')
    setError('')
    const extension = suffix(file.name)
    const kind = extension ? documentFormat(extension) : fileFormats[file.type.toLowerCase().split(';')[0].trim()]
    if (!kind) {
      setError('Choose an HTML, Markdown, or plain text file.')
      return
    }
    if (file.size > DOCUMENT_LIMIT) {
      setError('Choose a document no larger than 1 MiB.')
      return
    }
    try {
      const contents = await readText(file)
      if (request.current !== sequence) return
      setValue(contents)
      setFormat(kind)
      setStatus(file.name)
      setMode('preview')
    } catch {
      if (request.current === sequence) setError('This file could not be read as UTF-8 text.')
    }
  }

  const first = files[0]
  const openStaged = useEffectEvent((file: File) => void openFile(file))
  useEffect(() => {
    if (first) openStaged(first)
    return () => { request.current += 1 }
  }, [first])

  return (
    <div className="pc-editor">
      <header className="pc-editor-files">
        <div className="pc-editor-actions">
          <input ref={input} type="file" hidden accept=".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html" onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void openFile(file)
          }} />
          <button type="button" onClick={() => input.current?.click()}>Open file</button>
          <label>Format
            <select value={format} onChange={event => {
              request.current += 1
              setFormat(event.currentTarget.value as DocumentFormat)
              setError('')
            }}>
              <option value="prose">Plain text</option>
              <option value="markdown">Markdown</option>
              <option value="html">HTML</option>
            </select>
          </label>
        </div>
        <span role="status">{status}</span>
      </header>
      {error && <p className="pc-document-file-error" role="alert">{error}</p>}
      <div className="pc-editor-format" role="group" aria-label="Document view">
        <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
        <button type="button" aria-pressed={mode === 'source'} onClick={() => { setSourceOpened(true); setMode('source') }}>Source</button>
      </div>
      {sourceOpened && (
        <div className="pc-editor-content" hidden={mode !== 'source'}>
          <Suspense fallback={<p className="pc-document-empty" role="status">Opening source…</p>}>
            <SourceEditor label="Document source" format={format} value={value} onChange={next => {
              request.current += 1
              setValue(next)
              setStatus('')
              setError('')
            }} />
          </Suspense>
        </div>
      )}
      {mode === 'preview' && (
        <div className="pc-editor-content">
          <DocumentPreview value={value} format={format} empty="Open a file or paste text in Source." />
        </div>
      )}
    </div>
  )
}
