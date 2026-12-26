import { replaceLines } from '../../components/text-workspace/replace-lines'
import { TextField } from '../../components/text-workspace/TextField'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { basicSetup } from 'codemirror'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { javascript } from '@codemirror/lang-javascript'
import { FORMATTER_MAX_BYTES, type FormatLanguage } from './format'
import './formatter.css'

const EMPTY_FILES: File[] = []
const TOOL_LANGUAGE: Record<string, FormatLanguage> = {
  'json-formatter': 'json', 'html-formatter': 'html', 'css-formatter': 'css', 'javascript-formatter': 'javascript',
}
const CONFIG = {
  json: { name: 'JSON', accept: '.json', ext: 'json', type: 'application/json', syntax: json },
  html: { name: 'HTML', accept: '.html,.htm', ext: 'html', type: 'text/html', syntax: html },
  css: { name: 'CSS', accept: '.css', ext: 'css', type: 'text/css', syntax: css },
  javascript: { name: 'JavaScript', accept: '.js,.mjs,.cjs,.jsx', ext: 'js', type: 'text/javascript', syntax: () => javascript({ jsx: true }) },
}
type FormatResponse = { output: string } | { error: string }

function Formatter({ language, files }: { language: FormatLanguage; files: File[] }) {
  const cfg = CONFIG[language]
  const input = useRef<HTMLInputElement>(null)
  const outputRef = useRef<HTMLTextAreaElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const jobTimer = useRef<number | undefined>(undefined)
  const importSequence = useRef(0)
  const [sourceLength, setSourceLength] = useState(0)
  const [tabWidth, setTabWidth] = useState<2 | 4>(2)
  const [result, setResult] = useState('')
  const [ready, setReady] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function stopFormatting() {
    workerRef.current?.terminate()
    workerRef.current = null
    if (jobTimer.current !== undefined) {
      window.clearTimeout(jobTimer.current)
      jobTimer.current = undefined
    }
  }

  useEffect(() => {
    if (!container.current) return
    const instance = new EditorView({
      parent: container.current,
      state: EditorState.create({
        doc: '', extensions: [basicSetup, replaceLines, cfg.syntax(), EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': cfg.name + ' source', spellcheck: 'false' }),
          EditorView.updateListener.of(update => {
            if (!update.docChanged) return
            stopFormatting()
            setWorking(false)
            setSourceLength(update.state.doc.length)
            setResult('')
            setError('')
            setNotice('')
          }),
        ],
      }),
    })
    editor.current = instance
    setReady(true)
    return () => {
      importSequence.current += 1
      stopFormatting()
      instance.destroy()
      editor.current = null
    }
  }, [cfg])

  async function openFile(file: File) {
    const request = ++importSequence.current
    if (file.size > FORMATTER_MAX_BYTES) {
      setError('Choose a document no larger than 512 KB.')
      return
    }
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    if (![...cfg.accept.split(','), '.txt'].includes(ext)) {
      setError('Choose a ' + cfg.name + ' or plain text file.')
      return
    }
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '')
      const instance = editor.current
      if (!instance || request !== importSequence.current) return
      instance.dispatch({ changes: { from: 0, to: instance.state.doc.length, insert: text } })
      setNotice('Opened ' + file.name)
    } catch {
      if (request === importSequence.current) setError('This file could not be read.')
    }
  }

  const file = files[0]
  useEffect(() => {
    if (file) void openFile(file)
    // A new parent drop supplies a new File object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (selected) void openFile(selected)
  }

  function format() {
    const state = editor.current?.state
    if (!state) return
    setError('')
    setNotice('')
    setResult('')
    if (state.doc.length > FORMATTER_MAX_BYTES) { setError('Choose a document no larger than 512 KB.'); return }
    stopFormatting()
    let worker: Worker
    try {
      worker = new Worker(new URL('./formatter.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      setError('This browser could not start the formatter.')
      return
    }
    workerRef.current = worker
    setWorking(true)
    const finish = (response: FormatResponse) => {
      if (workerRef.current !== worker) return
      stopFormatting()
      setWorking(false)
      if ('error' in response) setError(response.error)
      else {
        setResult(response.output)
        setNotice('Formatting complete.')
      }
    }
    worker.onmessage = (event: MessageEvent<FormatResponse>) => finish(event.data)
    worker.onerror = () => finish({ error: 'The formatter could not load. Try again.' })
    jobTimer.current = window.setTimeout(() => finish({ error: 'Formatting took too long. Try a smaller document.' }), 15_000)
    worker.postMessage({ source: state.doc.toString(), language, tabWidth })
  }

  function changeIndent(event: ChangeEvent<HTMLSelectElement>) {
    stopFormatting()
    setTabWidth(event.currentTarget.value === '4' ? 4 : 2)
    setWorking(false)
    setResult('')
    setError('')
    setNotice('')
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(result)
      setNotice('Formatted text copied.')
    } catch {
      outputRef.current?.select()
      setNotice('Clipboard unavailable. The output is selected so you can copy it.')
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([result], { type: cfg.type + ';charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'paperclip-formatted.' + cfg.ext
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }

  return <div className="pc-formatter">
    <header className="pc-formatter-controls">
      <input ref={input} type="file" accept={cfg.accept + ',.txt'} onChange={choose} hidden />
      <button type="button" onClick={() => input.current?.click()}>Open file</button>
      <label>Indent <select value={tabWidth} onChange={changeIndent}><option value={2}>2 spaces</option><option value={4}>4 spaces</option></select></label>
      <button type="button" className="pc-formatter-primary" disabled={!ready || !sourceLength || working} onClick={format}>{working ? 'Formatting…' : 'Format ' + cfg.name}</button>
    </header>
    {error && <pre className="pc-formatter-error" role="alert">{error}</pre>}
    <div className="pc-formatter-panes">
      <section aria-label={cfg.name + ' input'}><h3>Source</h3><div ref={container} /></section>
      <section aria-label="Formatted output"><h3>Output</h3>
        <TextField format={language} ref={outputRef} readOnly value={result} spellCheck={false} aria-label="Formatted code" placeholder="Formatted text appears here." />
      </section>
    </div>
    <footer className="pc-formatter-controls">
      <button type="button" disabled={!result} onClick={() => void copy()}>Copy output</button>
      <button type="button" disabled={!result} onClick={download}>Download .{cfg.ext}</button>
      <span role="status">{notice || 'Processed on this device. Source is never executed.'}</span>
    </footer>
  </div>
}

export default function FormatterTool({ toolId, files = EMPTY_FILES }: { toolId: string; files?: File[] }) {
  const language = TOOL_LANGUAGE[toolId]
  return language ? <Formatter key={language} language={language} files={files} /> : <p role="alert">This formatter is unavailable.</p>
}
